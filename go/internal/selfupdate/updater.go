// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package selfupdate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/install"
	"github.com/4rtofl/Gasho.Web/go/internal/release"
	"github.com/4rtofl/Gasho.Web/go/internal/weblog"
)

const (
	checkTimeout = 60 * time.Second
	// manifestTimeout is how long a POST /web/update waits for the manifest of a version to download (to refuse one the
	// Gasho server is too old for at once), and a GET for the latest release's.
	manifestTimeout = 20 * time.Second
	// exitDelay: after the switch, time for the answer to reach the browser before the process ends.
	exitDelay = 500 * time.Millisecond
	// latestFor is how long the latest release, as looked up, is said again without looking it up again.
	latestFor = 5 * time.Minute
	// latestFailedFor is latestFor when it could not be looked up: a machine just woken has no network for a moment.
	latestFailedFor = 30 * time.Second
)

// ---- the protocol of gasho-hub a version needs ----

// NeedsIn is the protocol of gasho-hub the screen of the version in dir needs: the min of its web/build.json's
// hubProtocol, 0 when it says none (any gasho-hub).
func NeedsIn(dir string) int {
	data, err := os.ReadFile(filepath.Join(dir, install.Web, "build.json"))
	if err != nil {
		return 0
	}
	var b struct {
		HubProtocol *struct {
			Min *float64 `json:"min"`
		} `json:"hubProtocol"`
	}
	if json.Unmarshal(data, &b) != nil || b.HubProtocol == nil || b.HubProtocol.Min == nil || *b.HubProtocol.Min < 0 {
		return 0
	}
	return int(*b.HubProtocol.Min)
}

// TooOld is why version, which needs protocol need of gasho-hub, is not for a gasho-hub of protocol has; "" when it
// is.
func TooOld(version string, need, has int) string {
	if need <= has {
		return ""
	}
	return fmt.Sprintf("Gasho サーバーを先に上げてください。gasho-web %s は、今の Gasho サーバー（protocol %d）より新しい Gasho サーバー（protocol %d 以上）が要ります。", version, has, need)
}

// ---- installing and checking a version ----

// InstallVersion installs version in its folder of `versions` from the releases at releases, as manifest says, unless
// it is there (then it is used as it is). It returns its folder and whether it was installed now. The tarball is
// downloaded and unpacked beside the versions in hidden places (removed whatever happens), checked, and renamed into
// place, so that a folder of `versions` is always a whole release.
func InstallVersion(ctx context.Context, l install.Layout, version, releases string, manifest release.Manifest) (string, bool, error) {
	dir := install.VersionDir(l, version)
	if install.Executable(install.BinaryIn(dir)) {
		return dir, false, nil
	}
	machine := install.Machine()
	asset, ok := manifest.Platforms[machine]
	if !ok {
		return "", false, fmt.Errorf("gasho-web %s には、このマシン（%s）のものがありません。", version, machine)
	}
	if err := os.MkdirAll(l.Versions, 0o755); err != nil {
		return "", false, fmt.Errorf("%s: %v", l.Versions, install.ErrText(err))
	}
	staged := install.StagingDir(l, version)
	tarball := staged + ".tar.gz"
	defer os.Remove(tarball)
	defer os.RemoveAll(staged)
	if err := release.Download(ctx, release.AssetURL(releases, version, asset), asset, tarball); err != nil {
		return "", false, err
	}
	if err := os.Mkdir(staged, 0o755); err != nil {
		return "", false, fmt.Errorf("%s: %v", staged, install.ErrText(err))
	}
	if err := release.Unpack(tarball, staged); err != nil {
		return "", false, err
	}
	dir, err := install.FinishVersion(l, version, staged)
	if err != nil {
		return "", false, err
	}
	return dir, true, nil
}

// CheckVersion checks an installed version before anything is switched to it: it runs and says it is version, and its
// screen is there (index.html and build.json). The error says why it does not pass, in words for the screen.
func CheckVersion(ctx context.Context, dir, version string) error {
	ctx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()
	c := exec.CommandContext(ctx, install.BinaryIn(dir), "version")
	c.Dir = dir
	c.Env = append(os.Environ(), "GASHO_WEB_ENV=off")
	out, err := c.Output()
	if ctx.Err() == context.DeadlineExceeded {
		return fmt.Errorf("入れた gasho-web %s が、時間内に版を答えませんでした。", version)
	}
	if err != nil {
		said := ""
		if exit, ok := errors.AsType[*exec.ExitError](err); ok {
			said = strings.TrimSpace(string(exit.Stderr))
		}
		if said == "" {
			said = err.Error()
		}
		return fmt.Errorf("入れた gasho-web %s が起動しませんでした：%s", version, said)
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	if said := strings.TrimSpace(lines[len(lines)-1]); said != version {
		if said == "" {
			said = "不明な版"
		}
		return fmt.Errorf("入れた gasho-web が %s ではなく %s でした。", version, said)
	}
	for _, f := range []string{"index.html", "build.json"} {
		if !install.IsFile(filepath.Join(dir, install.Web, f)) {
			return fmt.Errorf("入れた gasho-web %s に %s/%s がありません。", version, install.Web, f)
		}
	}
	return nil
}

// ---- the update from the screen ----

// Setup is how this gasho-web was installed and runs.
type Setup struct {
	Install install.Install
	Layout  install.Layout
	// Service: run as the service (service.RunAsService).
	Service bool
}

// Options are what the Updater works with.
type Options struct {
	Setup Setup
	// Version is the running version.
	Version string
	// Releases is where the versions are downloaded from (install.ReleasesBase).
	Releases string
	// TrialMs is how long a version started by an update is on trial (TrialMsFromEnv).
	TrialMs int64
	// Exit ends the process, for the service to start the new version (os.Exit).
	Exit func(code int)
	Now  func() int64
	// Log writes a line of the log (weblog.Log by default).
	Log func(string)
}

type state struct {
	progress   map[string]any
	failed     map[string]any
	installed  []string
	previous   string
	rolledBack map[string]any
	// trial is this version's trial, when it was started by an update as the service and is not confirmed yet.
	trial    Trial
	hasTrial bool
	// latest is the latest release as last found (latestOK: there is one); latestErr is why the last look-up failed (""
	// when it did not), and latestAt when it was.
	latest    release.Manifest
	latestOK  bool
	latestErr string
	latestAt  time.Time
}

// Updater is the update of this gasho-web from the screen: whether it can be, the one under way, and this version's
// trial.
type Updater struct {
	o  Options
	mu sync.Mutex
	s  state
}

// New makes the Updater.
func New(o Options) *Updater {
	if o.Log == nil {
		o.Log = weblog.Log
	}
	if o.Now == nil {
		o.Now = NowMs
	}
	if o.Exit == nil {
		o.Exit = os.Exit
	}
	if o.TrialMs <= 0 {
		o.TrialMs = TrialMs
	}
	return &Updater{o: o}
}

// Layout is where the versions are.
func (u *Updater) Layout() install.Layout { return u.o.Setup.Layout }

func (u *Updater) managed() bool { return u.o.Setup.Install.Managed }

func progress(version, step string, at int64) map[string]any {
	return map[string]any{"version": version, "step": step, "at": at}
}

func failure(err string) map[string]any { return map[string]any{"ok": false, "error": err} }

// Load reads the versions installed beside this one, the one it replaced, its trial and what went back by itself.
func (u *Updater) Load() {
	if !u.managed() {
		return
	}
	l, version := u.Layout(), u.o.Version
	installed := install.InstalledVersions(l)
	trial, hasTrial := ReadTrial(l.TrialFile)
	record, hasRecord := ReadRecord(l.UpdateFile)
	back, hasBack := ReadRecord(l.RollbackFile)
	now := u.o.Now()
	u.mu.Lock()
	defer u.mu.Unlock()
	// Only the service's process counts its starts (StartOnTrial); one started by hand is not on trial.
	u.s.hasTrial = hasTrial && u.o.Setup.Service && trial.To == version
	u.s.trial = trial
	// On trial, the version to go back to is the one the trial came from; after it, the one the record names.
	from := ""
	if u.s.hasTrial {
		from = trial.From
	} else if hasRecord && record.To == version {
		from = record.From
	}
	u.s.previous = ""
	if contains(installed, from) {
		u.s.previous = from
	}
	u.s.installed = installed
	u.s.rolledBack = nil
	if hasBack && back.To == version && now-back.At < rollbackShownMs {
		rb := map[string]any{"from": back.From, "to": back.To, "at": back.At}
		if back.Error != nil {
			rb["error"] = *back.Error
		}
		u.s.rolledBack = rb
	}
	if u.s.hasTrial && u.s.progress == nil {
		u.s.progress = progress(version, "trial", trial.At)
	}
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// OnTrial says whether this version is on trial (just started by an update).
func (u *Updater) OnTrial() bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.s.hasTrial
}

// Info is what GET /web/update says of the update (the form of gasho-hub's HubUpdateInfo, with this version and how
// long a trial is).
func (u *Updater) Info() map[string]any {
	info := map[string]any{"version": u.o.Version}
	if !u.managed() {
		info["canUpdate"] = false
		info["reason"] = "gasho-web をリポジトリからビルドして（または install.sh で入れずに）動かしているので、画面からは更新できません。このマシンでこのコマンドを実行すると、常駐させて画面から更新できるようになります。"
		info["command"] = install.InstallCommand()
		return info
	}
	if !u.o.Setup.Service {
		info["canUpdate"] = false
		info["reason"] = "gasho-web を常駐させずに動かしているので、画面からは更新できません。このマシンでこのコマンドを実行すると、常駐させて画面から更新できるようになります。"
		info["command"] = install.InstallCommand()
		return info
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	info["canUpdate"] = true
	info["trialMs"] = u.o.TrialMs
	installed := []any{}
	for _, v := range u.s.installed {
		if v != u.o.Version {
			installed = append(installed, v)
		}
	}
	if len(installed) > 0 {
		info["installed"] = installed
	}
	if u.s.previous != "" {
		info["previous"] = u.s.previous
	}
	if u.s.progress != nil {
		info["progress"] = u.s.progress
	}
	if u.s.failed != nil {
		info["failed"] = u.s.failed
	}
	if u.s.rolledBack != nil {
		info["rolledBack"] = u.s.rolledBack
	}
	return info
}

// Latest is the latest release (<releases>/latest.json), whatever the release channel gasho-hub may still say
// (4rtofl/Gasho.Epic#1016): false when there is none yet, and why it could not be looked up (with the one found before,
// if any). It is looked up again once latestFor has gone by, or latestFailedFor when it could not be.
func (u *Updater) Latest(ctx context.Context) (release.Manifest, bool, string) {
	u.mu.Lock()
	saidFor := latestFor
	if u.s.latestErr != "" {
		saidFor = latestFailedFor
	}
	if !u.s.latestAt.IsZero() && time.Since(u.s.latestAt) < saidFor {
		defer u.mu.Unlock()
		return u.s.latest, u.s.latestOK, u.s.latestErr
	}
	u.mu.Unlock()
	// Not ended with the request: what is found is said to the other screens too.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), manifestTimeout)
	defer cancel()
	m, ok, err := release.Latest(ctx, u.o.Releases)
	u.mu.Lock()
	defer u.mu.Unlock()
	u.s.latestAt = time.Now()
	if err != nil {
		u.s.latestErr = "gasho-web の最新の版を調べられませんでした：" + err.Error()
	} else {
		u.s.latest, u.s.latestOK, u.s.latestErr = m, ok, ""
	}
	return u.s.latest, u.s.latestOK, u.s.latestErr
}

// Start begins an update to version (or back to it), for a gasho-hub of protocol hubProtocol; the result (a
// CommandResult) says whether it has begun. A version the Gasho server is too old for is refused at once.
func (u *Updater) Start(ctx context.Context, version string, hubProtocol int) map[string]any {
	info := u.Info()
	if info["canUpdate"] != true {
		reason, _ := info["reason"].(string)
		return failure(reason)
	}
	if !install.IsVersion(version) {
		return failure("版の指定が正しくありません。")
	}
	if version == u.o.Version {
		return failure(fmt.Sprintf("すでに %s で動いています。", version))
	}
	u.mu.Lock()
	if p := u.s.progress; p != nil && p["step"] != "trial" {
		u.mu.Unlock()
		return failure(fmt.Sprintf("%v に更新している途中です。", p["version"]))
	}
	u.mu.Unlock()
	l := u.Layout()
	dir := install.VersionDir(l, version)
	var manifest release.Manifest
	need := 0
	if install.Executable(install.BinaryIn(dir)) {
		need = NeedsIn(dir)
	} else {
		mctx, cancel := context.WithTimeout(ctx, manifestTimeout)
		m, err := release.FetchManifest(mctx, u.o.Releases, version)
		cancel()
		if err != nil {
			return failure(err.Error())
		}
		manifest, need = m, m.HubProtocol
	}
	if why := TooOld(version, need, hubProtocol); why != "" {
		return failure(why)
	}
	u.mu.Lock()
	// Again: another start may have begun meanwhile.
	if p := u.s.progress; p != nil && p["step"] != "trial" {
		u.mu.Unlock()
		return failure(fmt.Sprintf("%v に更新している途中です。", p["version"]))
	}
	u.s.failed = nil
	u.s.progress = progress(version, "install", u.o.Now())
	u.mu.Unlock()
	u.o.Log(fmt.Sprintf("update to %s: installing", version))
	go u.run(version, manifest, hubProtocol)
	return map[string]any{"ok": true}
}

func (u *Updater) step(version, step string) {
	u.mu.Lock()
	u.s.progress = progress(version, step, u.o.Now())
	u.mu.Unlock()
	u.o.Log(fmt.Sprintf("update to %s: %s", version, step))
}

func (u *Updater) run(version string, manifest release.Manifest, hubProtocol int) {
	unchecked := ""
	err := u.tryUpdate(context.Background(), version, manifest, hubProtocol, &unchecked)
	if err == nil {
		return
	}
	u.o.Log(fmt.Sprintf("update to %s failed: %v", version, err))
	// A version installed now that did not pass its checks is not kept, nor offered as installed.
	if unchecked != "" {
		_ = os.RemoveAll(unchecked)
	}
	installed := install.InstalledVersions(u.Layout())
	now := u.o.Now()
	u.mu.Lock()
	u.s.installed = installed
	u.s.progress = nil
	if u.s.hasTrial {
		u.s.progress = progress(u.o.Version, "trial", u.s.trial.At)
	}
	u.s.failed = map[string]any{"version": version, "error": err.Error(), "at": now}
	u.mu.Unlock()
}

func (u *Updater) tryUpdate(ctx context.Context, version string, manifest release.Manifest, hubProtocol int, unchecked *string) error {
	l := u.Layout()
	dir, isNew, err := InstallVersion(ctx, l, version, u.o.Releases, manifest)
	if err != nil {
		return err
	}
	if isNew {
		*unchecked = dir
	}
	u.step(version, "check")
	if err := CheckVersion(ctx, dir, version); err != nil {
		return err
	}
	// The screen it has says what it needs, too.
	if why := TooOld(version, NeedsIn(dir), hubProtocol); why != "" {
		return errors.New(why)
	}
	*unchecked = ""
	// A version still on trial is replaced as if it had been confirmed: it is the one the new version came from.
	if err := BeginTrial(l, u.o.Version, version, u.o.Now()); err != nil {
		return err
	}
	u.mu.Lock()
	u.s.hasTrial = false
	u.mu.Unlock()
	u.step(version, "restart")
	time.Sleep(exitDelay)
	u.o.Exit(UpdateExitCode)
	return nil
}

// Confirm ends this version's trial once it has been up for a while and answers: the record for going back, and the
// versions no longer needed. When the record cannot be written, the trial, which names the version before, stays with
// that version, and the next start confirms this one.
func (u *Updater) Confirm() {
	u.mu.Lock()
	trial, has := u.s.trial, u.s.hasTrial
	u.mu.Unlock()
	if !has {
		return
	}
	l := u.Layout()
	record := object{{"from", trial.From}, {"to", u.o.Version}, {"at", u.o.Now()}}
	if err := WriteJSON(l.UpdateFile, record); err != nil {
		u.o.Log(fmt.Sprintf("could not write %s, so %s stays on trial until a later start: %v", l.UpdateFile, u.o.Version, err))
		// Not a failure of this version: its next start does not go back, however this one ends.
		StoppedOnTrial(l, u.o.Version)
		return
	}
	// Not the trial of a version an update under way has just switched to.
	if t, ok := ReadTrial(l.TrialFile); ok && t.To == u.o.Version {
		_ = os.Remove(l.TrialFile)
	}
	_ = os.Remove(l.RollbackFile)
	_ = os.Remove(l.LastErrorFile)
	u.mu.Lock()
	u.s.hasTrial = false
	if u.s.progress != nil && u.s.progress["step"] == "trial" {
		u.s.progress = nil
	}
	u.mu.Unlock()
	u.o.Log(fmt.Sprintf("%s started well; it is no longer on trial", u.o.Version))
	u.Load()
	u.Prune()
}

// RecordFailure writes, on trial, why this version is ending: its next start goes back to the version before, with
// it.
func (u *Updater) RecordFailure(message string) {
	if u.OnTrial() {
		RecordFailure(u.Layout(), u.o.Version, message, u.o.Now())
	}
}

// StoppedOnTrial: on trial, a stop is not a failure: the next start tries this version again.
func (u *Updater) StoppedOnTrial() {
	if u.OnTrial() {
		StoppedOnTrial(u.Layout(), u.o.Version)
	}
}

// Prune removes the folders of the versions no longer needed (all but the running one, the one to go back to and the
// one `current` links to) and what an update left half done, and returns the versions removed.
func (u *Updater) Prune() []string {
	u.mu.Lock()
	previous := u.s.previous
	busy := u.s.progress != nil && u.s.progress["step"] != "trial"
	trial, hasTrial := u.s.trial, u.s.hasTrial
	u.mu.Unlock()
	if !u.managed() || busy {
		return nil
	}
	l := u.Layout()
	keep := []string{u.o.Version}
	if previous != "" {
		keep = append(keep, previous)
	}
	if hasTrial {
		keep = append(keep, trial.From)
	}
	if r, ok := ReadRecord(l.UpdateFile); ok && r.To == u.o.Version {
		keep = append(keep, r.From)
	}
	if c := install.CurrentVersion(l); c != "" {
		keep = append(keep, c)
	}
	entries, _ := os.ReadDir(l.Versions)
	var removed []string
	for _, e := range entries {
		name := e.Name()
		leftover := strings.HasPrefix(name, ".")
		if !leftover && (!install.IsVersion(name) || contains(keep, name)) {
			continue
		}
		path := filepath.Join(l.Versions, name)
		if err := os.RemoveAll(path); err != nil {
			u.o.Log(fmt.Sprintf("could not remove %s: %v", path, err))
			continue
		}
		if !leftover {
			removed = append(removed, name)
		}
	}
	if len(removed) > 0 {
		u.o.Log("removed the versions no longer used: " + strings.Join(removed, ", "))
		u.Load()
	}
	return removed
}
