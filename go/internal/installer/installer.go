// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package installer is `gasho-web install`: what install.sh runs once it has downloaded a release, checked it and
// unpacked it, as gasho-hub's (4rtofl/Gasho.Hub go/internal/installer). It puts the release in its folder of the layout
// (versions/<version>/, flat, as the tarball has it), checks it, links ~/.local/bin/gasho-web to `current`'s, writes the
// service's file (systemd, launchd) and, by what it finds installed:
//
//   - another version: takes over from it as an update does: writes trial.json (from that version, to this one),
//     switches `current`, has the service manager start this version, and waits until its trial ends: confirmed (0),
//     gone back to the version before by itself (1), or still not settled (2)
//   - this version: sets the service's file and the links right, and starts the service when it does not run, unless
//     the port is in use; one that runs is left alone, or restarted when its file changed. A switch to this version
//     that was cut off before this version started is done again, as above
//   - nothing: switches `current` to it and starts the service, unless the port is in use (gasho-hub serves the screen
//     on 7740 until it moves to 7742: the service is set up, and starts once the port is free); both are as they were
//     when it cannot be started
//
// Also here: `service install`, `service use` and `service print`.
package installer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/install"
	"github.com/4rtofl/Gasho.Web/go/internal/release"
	"github.com/4rtofl/Gasho.Web/go/internal/selfupdate"
	"github.com/4rtofl/Gasho.Web/go/internal/service"
	"github.com/4rtofl/Gasho.Web/go/internal/version"
)

const (
	// ExitRolledBack is how `gasho-web install` ends when the version it took over from came back.
	ExitRolledBack = 1
	// ExitUnsettled is how it ends when the trial had not ended.
	ExitUnsettled = 2
)

// ---- putting a release in place ----

// copyTree copies a file, a folder (with what is in it) or a link, keeping the mode of files.
func copyTree(from, to string) error {
	st, err := os.Lstat(from)
	if err != nil {
		return err
	}
	switch {
	case st.Mode()&os.ModeSymlink != 0:
		target, err := os.Readlink(from)
		if err != nil {
			return err
		}
		return os.Symlink(target, to)
	case st.IsDir():
		if err := os.Mkdir(to, 0o755); err != nil {
			return err
		}
		entries, err := os.ReadDir(from)
		if err != nil {
			return err
		}
		for _, e := range entries {
			if err := copyTree(filepath.Join(from, e.Name()), filepath.Join(to, e.Name())); err != nil {
				return err
			}
		}
		return nil
	}
	data, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	if err := os.WriteFile(to, data, st.Mode().Perm()); err != nil {
		return err
	}
	return os.Chmod(to, st.Mode().Perm())
}

// PlaceRelease puts the release unpacked in from in versions/<version>: copied into a hidden folder first and then
// renamed, so that a folder of `versions` is always a whole release. One there already is kept.
func PlaceRelease(l install.Layout, v, from string) (string, error) {
	dir := install.VersionDir(l, v)
	if install.WholeRelease(dir) {
		return dir, nil
	}
	if !install.WholeRelease(from) {
		return "", fmt.Errorf("%s has no whole release of gasho-web beside it (%s and %s/index.html): run gasho-web install from what install.sh unpacked", from, install.Program, install.Web)
	}
	if err := os.MkdirAll(l.Versions, 0o755); err != nil {
		return "", fmt.Errorf("%s: %v", l.Versions, install.ErrText(err))
	}
	staged := install.StagingDir(l, v)
	defer os.RemoveAll(staged)
	if err := os.Mkdir(staged, 0o755); err != nil {
		return "", fmt.Errorf("%s: %v", staged, install.ErrText(err))
	}
	for _, name := range []string{install.Program, install.Web} {
		if err := copyTree(filepath.Join(from, name), filepath.Join(staged, name)); err != nil {
			return "", fmt.Errorf("%s: %v", filepath.Join(from, name), install.ErrText(err))
		}
	}
	return install.FinishVersion(l, v, staged)
}

// ---- ~/.local/bin and PATH ----

// BinDir is ~/.local/bin.
func BinDir(home string) string { return filepath.Join(home, ".local", "bin") }

// LinkBin links ~/.local/bin/gasho-web to `current`'s gasho-web (made aside and renamed over the link before). A file
// there that is no link is left as it is: taken is true then. It returns the link.
func LinkBin(l install.Layout, home string) (link string, taken bool, err error) {
	dir := BinDir(home)
	link = filepath.Join(dir, install.Program)
	target := install.BinaryIn(l.Current)
	if st, err := os.Lstat(link); err == nil {
		if st.Mode()&os.ModeSymlink == 0 {
			return link, true, nil
		}
		if was, err := os.Readlink(link); err == nil && was == target {
			return link, false, nil
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return link, false, err
	}
	tmp := filepath.Join(dir, fmt.Sprintf(".%s.%d", install.Program, os.Getpid()))
	_ = os.Remove(tmp)
	if err := os.Symlink(target, tmp); err != nil {
		return link, false, err
	}
	return link, false, os.Rename(tmp, link)
}

// OnPath says whether dir is one of the folders of a PATH.
func OnPath(dir, path string) bool {
	for _, d := range strings.Split(path, ":") {
		if d != "" && filepath.Clean(d) == filepath.Clean(dir) {
			return true
		}
	}
	return false
}

// bashLoginFiles are the files a login bash looks for, in its order. It reads the first one there, and none of the
// others.
var bashLoginFiles = []string{".bash_profile", ".bash_login", ".profile"}

// bashLoginFile is the one of bashLoginFiles for the line: the one that has it already, else the one bash reads.
// ~/.bash_profile is made only when none is there: beside the others, it would keep bash from reading them.
func bashLoginFile(home string) string {
	reads := ""
	for _, name := range bashLoginFiles {
		file := filepath.Join(home, name)
		if data, _ := os.ReadFile(file); hasLine(string(data)) {
			return file
		}
		if _, err := os.Stat(file); err == nil && reads == "" {
			reads = file
		}
	}
	if reads == "" {
		return filepath.Join(home, bashLoginFiles[0])
	}
	return reads
}

// RCFor is the shell's file that puts ~/.local/bin on PATH, and the line for it: by the name of the login shell
// ($SHELL).
func RCFor(home, shell, zdotdir string, macos bool) (string, string) {
	export := `export PATH="$HOME/.local/bin:$PATH"`
	switch filepath.Base(shell) {
	case "zsh":
		dir := home
		if zdotdir != "" {
			dir = zdotdir
		}
		return filepath.Join(dir, ".zshrc"), export
	case "bash":
		// Terminal on macOS starts a login shell, which does not read .bashrc.
		if macos {
			return bashLoginFile(home), export
		}
		return filepath.Join(home, ".bashrc"), export
	case "fish":
		return filepath.Join(home, ".config/fish/conf.d/gasho-web.fish"), `fish_add_path "$HOME/.local/bin"`
	}
	return filepath.Join(home, ".profile"), export
}

// RCMarks mark the line that `gasho-web install` (or gasho-hub's) adds, so that it is added once.
var RCMarks = []string{"# added by gasho-web install", "# added by gasho-hub install"}

func hasLine(text string) bool {
	return slices.ContainsFunc(RCMarks, func(m string) bool { return strings.Contains(text, m) })
}

// AddLine adds line (with the first of RCMarks) at the end of file, unless it has one of them, and says whether it
// added it.
func AddLine(file, line string) (bool, error) {
	data, _ := os.ReadFile(file)
	text := string(data)
	if hasLine(text) {
		return false, nil
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return false, err
	}
	gap := ""
	if text != "" && !strings.HasSuffix(text, "\n") {
		gap = "\n"
	}
	f, err := os.OpenFile(file, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return false, err
	}
	_, err = fmt.Fprintf(f, "%s\n%s\n%s\n", gap, RCMarks[0], line)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return err == nil, err
}

func linkAndPath(l install.Layout, home string) error {
	link, taken, err := LinkBin(l, home)
	if err != nil {
		return fmt.Errorf("%s: %v", BinDir(home), install.ErrText(err))
	}
	if taken {
		fmt.Printf("left %s as it is (it is not a link); run %s instead\n", link, install.BinaryIn(l.Current))
	} else {
		fmt.Printf("linked %s to %s\n", link, install.BinaryIn(l.Current))
	}
	bin := BinDir(home)
	if !OnPath(bin, os.Getenv("PATH")) {
		rc, line := RCFor(home, os.Getenv("SHELL"), os.Getenv("ZDOTDIR"), runtime.GOOS == "darwin")
		switch added, err := AddLine(rc, line); {
		case err != nil:
			fmt.Printf("could not add %s to PATH in %s: %v\n", bin, rc, install.ErrText(err))
		case added:
			fmt.Printf("added %s to PATH in %s\n", bin, rc)
		default:
			fmt.Printf("%s puts %s on PATH already\n", rc, bin)
		}
		fmt.Printf("open a new shell to use gasho-web (or run: %s)\n", line)
	}
	return nil
}

// ---- the service ----

func noService() error {
	return fmt.Errorf("no service for %s; run gasho-web with: gasho-web start", runtime.GOOS)
}

// ServiceText is the service's file for the layout l.
func ServiceText(l install.Layout) (string, error) {
	text, ok := service.Text(service.ManagedInput(l, install.HomeDir()))
	if !ok {
		return "", noService()
	}
	return text, nil
}

func serviceFile() (string, error) {
	file, ok := service.File(install.HomeDir())
	if !ok {
		return "", noService()
	}
	return file, nil
}

func localHost(host string) string {
	switch host {
	case "0.0.0.0", "":
		return "127.0.0.1"
	case "::":
		return "::1"
	}
	return host
}

// Answers says whether gasho-web answers on its port as version v (its /web/config.json), waiting up to wait for it.
// An address GASHO_ALLOW_NETS does not allow is answered 403: that counts as an answer of some gasho-web.
func Answers(cfg config.Config, v string, wait time.Duration) bool {
	until := time.Now().Add(wait)
	url := "http://" + net.JoinHostPort(localHost(cfg.Host), strconv.Itoa(cfg.Port)) + "/web/config.json"
	client := &http.Client{Timeout: 5 * time.Second}
	for {
		if res, err := client.Get(url); err == nil {
			body, _ := io.ReadAll(io.LimitReader(res.Body, 64*1024))
			res.Body.Close()
			var said struct {
				Version string `json:"version"`
			}
			if res.StatusCode == http.StatusForbidden || (res.StatusCode == 200 && json.Unmarshal(body, &said) == nil && said.Version == v) {
				return true
			}
		}
		if !time.Now().Before(until) {
			return false
		}
		time.Sleep(500 * time.Millisecond)
	}
}

// putBack makes the service's file what it was, as read before it was written: gone when it was not there.
func putBack(file string, old []byte, oldErr error) {
	switch {
	case oldErr == nil:
		_ = os.WriteFile(file, old, 0o644)
	case errors.Is(oldErr, fs.ErrNotExist):
		_ = os.Remove(file)
	}
}

// unfinishedSwitch is the version that v, which `current` links to, was switched to from, when that switch is to be done
// again: v is on trial, and it was not started since (an install was cut off; the version before may run still), or it
// does not run (active) any more.
func unfinishedSwitch(l install.Layout, v string, active bool) (from string, ok bool) {
	t, onTrial := selfupdate.ReadTrial(l.TrialFile)
	if !onTrial || t.To != v || (active && t.Starts > 0) || !install.Executable(install.BinaryIn(install.VersionDir(l, t.From))) {
		return "", false
	}
	return t.From, true
}

// sayPortInUse says that the service is set up but not started, and how to start it.
func sayPortInUse(cfg config.Config, file string, uid int) {
	fmt.Printf("port %d is in use (the Gasho server that serves the screen now?): the service is set up but not started.\n", cfg.Port)
	fmt.Printf("once the port is free, start it with: %s\n", service.StartLater(file, uid))
}

// Install is `install` (see the package's doc): run from what install.sh unpacked. It returns how it ends; an error
// when the release cannot be put in place or checked, or the service cannot be set up (`current` and the service's file
// are as they were then, so that the next install starts the service).
func Install(args []string, l install.Layout) (int, error) {
	if len(args) > 0 {
		return 0, fmt.Errorf("unknown argument: %s\nusage: gasho-web install", args[0])
	}
	v := version.Version
	file, err := serviceFile()
	if err != nil {
		return 0, err
	}
	home := install.HomeDir()
	cfg, err := config.FromEnv()
	if err != nil {
		return 0, err
	}
	from := filepath.Dir(install.ThisProgram())
	before := install.CurrentVersion(l)

	fmt.Printf("installing gasho-web %s in %s\n", v, l.Versions)
	dir, err := PlaceRelease(l, v, from)
	if err != nil {
		return 0, err
	}
	if err := selfupdate.CheckVersion(context.Background(), dir, v); err != nil {
		return 0, err
	}
	if err := linkAndPath(l, home); err != nil {
		return 0, err
	}
	text, err := ServiceText(l)
	if err != nil {
		return 0, err
	}
	uid := service.UID()
	code := 0
	// Of the service of this version, when it is installed already: whether it runs, and may be started.
	active, start := false, false
	if before == v {
		active = service.Active()
		start = active || !service.PortInUse(cfg.Host, cfg.Port)
		if from, ok := unfinishedSwitch(l, v, active); ok && start {
			before = from
		}
	}
	switch {
	case before == v:
		old, oldErr := os.ReadFile(file)
		changed, err := service.WriteFile(file, text)
		if err != nil {
			return 0, err
		}
		if active && !changed {
			fmt.Printf("gasho-web %s is installed already\n", v)
			break
		}
		if err := service.RunSteps(service.ActivateCommands(file, uid, start)); err != nil {
			if !changed {
				return 0, fmt.Errorf("could not start the service; run the install again once it can start: %v", err)
			}
			putBack(file, old, oldErr)
			if oldErr == nil {
				// It may have been stopped to be started again.
				_ = service.RunSteps(service.ActivateCommands(file, uid, start))
			}
			return 0, fmt.Errorf("could not restart the service, so its file is as it was; run the install again once it can start: %v", err)
		}
		switch {
		case active:
			fmt.Printf("gasho-web %s was installed already; restarted it with the service's file written again\n", v)
		case start:
			fmt.Printf("gasho-web %s was installed already, but did not run; started it\n", v)
			if Answers(cfg, v, 15*time.Second) {
				fmt.Printf("it answers on port %d\n", cfg.Port)
			}
		default:
			fmt.Printf("gasho-web %s is installed already\n", v)
			sayPortInUse(cfg, file, uid)
		}
	case before != "":
		old, oldErr := os.ReadFile(file)
		if _, err := service.WriteFile(file, text); err != nil {
			return 0, err
		}
		since := selfupdate.NowMs()
		if err := selfupdate.BeginTrial(l, before, v, since); err != nil {
			return 0, err
		}
		fmt.Printf("switching from gasho-web %s to %s\n", before, v)
		if err := service.RunSteps(service.ActivateCommands(file, uid, true)); err != nil {
			// Back as it was: the version before, and its service's file.
			_ = install.SwitchTo(l, before)
			_ = os.Remove(l.TrialFile)
			if oldErr == nil {
				_ = os.WriteFile(file, old, 0o644)
			}
			_ = service.RunSteps(service.ActivateCommands(file, uid, true))
			return 0, fmt.Errorf("could not restart the service, so gasho-web %s stays: %v", before, err)
		}
		trialMs := selfupdate.TrialMsFromEnv()
		wait := TrialWait(trialMs)
		fmt.Printf("waiting for gasho-web %s to start and be confirmed (its trial takes %d s; up to %d s)\n", v, trialMs/1000, int64(wait.Seconds()))
		end, ended := WaitForTrial(l, before, v, since, wait)
		switch {
		case ended && end.Confirmed:
			fmt.Printf("gasho-web %s runs and is confirmed\n", v)
		case ended:
			why := "no reason recorded"
			if end.Error != nil {
				why = *end.Error
			}
			fmt.Printf("gasho-web %s did not start well, so it went back to %s: %s\n", v, before, why)
			fmt.Printf("see the log: %s\n", service.LogHint(home))
			Answers(cfg, before, 30*time.Second)
			code = ExitRolledBack
		default:
			fmt.Printf("gasho-web %s is not confirmed yet; it goes back to %s by itself if it does not start well. See the log: %s\n", v, before, service.LogHint(home))
			code = ExitUnsettled
		}
	default:
		old, oldErr := os.ReadFile(file)
		target, targetErr := os.Readlink(l.Current)
		if _, err := service.WriteFile(file, text); err != nil {
			return 0, err
		}
		if err := install.SwitchTo(l, v); err != nil {
			putBack(file, old, oldErr)
			return 0, fmt.Errorf("%s: %v", l.Current, install.ErrText(err))
		}
		start := !service.PortInUse(cfg.Host, cfg.Port)
		if err := service.RunSteps(service.ActivateCommands(file, uid, start)); err != nil {
			putBack(file, old, oldErr)
			_ = os.Remove(l.Current)
			if targetErr == nil {
				_ = os.Symlink(target, l.Current)
			}
			return 0, fmt.Errorf("could not start the service, so gasho-web %s is not installed; run the install again once it can start: %v", v, err)
		}
		if start {
			fmt.Printf("gasho-web %s runs as a service\n", v)
			if Answers(cfg, v, 15*time.Second) {
				fmt.Printf("it answers on port %d\n", cfg.Port)
			}
		} else {
			sayPortInUse(cfg, file, uid)
		}
	}
	service.LingerHint()
	return code, nil
}

// ServiceInstall is `service install`: it writes the service's file again for the version installed (`current`), and
// has the service manager enable it and (re)start gasho-web with it, unless something else holds the port. It
// installs nothing: install.sh does.
func ServiceInstall(l install.Layout) error {
	current := install.CurrentVersion(l)
	if current == "" {
		return fmt.Errorf("no version is installed in %s yet: install it with %s", l.Versions, install.InstallCommand())
	}
	file, err := serviceFile()
	if err != nil {
		return err
	}
	text, err := ServiceText(l)
	if err != nil {
		return err
	}
	if _, err := service.WriteFile(file, text); err != nil {
		return err
	}
	cfg, err := config.FromEnv()
	if err != nil {
		return err
	}
	uid := service.UID()
	start := service.Active() || !service.PortInUse(cfg.Host, cfg.Port)
	if err := service.RunSteps(service.ActivateCommands(file, uid, start)); err != nil {
		return err
	}
	if start {
		fmt.Printf("gasho-web %s runs as a service\n", current)
	} else {
		fmt.Printf("port %d is in use: the service is set up but not started.\n", cfg.Port)
		fmt.Printf("once the port is free, start it with: %s\n", service.StartLater(file, uid))
	}
	service.LingerHint()
	return nil
}

// ---- the trial ----

// TrialEnd is how a trial ended.
type TrialEnd struct {
	Confirmed bool
	// Error is why it went back (not Confirmed), when it was recorded.
	Error *string
}

// TrialEndOf is how the trial of to, switched to from from at since, stands by the files of the layout: confirmed
// when `current` is to and no trial of it is on record (the version confirmed removes it), gone back when the record
// of what went back by itself says so since the switch. ok is false while it is on trial.
func TrialEndOf(l install.Layout, from, to string, since int64) (TrialEnd, bool) {
	if back, ok := selfupdate.ReadRecord(l.RollbackFile); ok && back.From == to && back.To == from && back.At >= since {
		return TrialEnd{Error: back.Error}, true
	}
	t, onTrial := selfupdate.ReadTrial(l.TrialFile)
	onTrial = onTrial && t.To == to
	if install.CurrentVersion(l) == to && !onTrial {
		return TrialEnd{Confirmed: true}, true
	}
	return TrialEnd{}, false
}

// WaitForTrial waits until the trial ends, or wait has gone by.
func WaitForTrial(l install.Layout, from, to string, since int64, wait time.Duration) (TrialEnd, bool) {
	until := time.Now().Add(wait)
	for {
		if end, ok := TrialEndOf(l, from, to, since); ok {
			return end, true
		}
		if !time.Now().Before(until) {
			return TrialEnd{}, false
		}
		time.Sleep(time.Second)
	}
}

// TrialWait is how long to wait for the trial: the trial itself, and time for the service manager to start each
// version and for the version before to start again when it goes back.
func TrialWait(trialMs int64) time.Duration {
	return time.Duration(max(trialMs, 0))*time.Millisecond + 120*time.Second
}

// ServiceUse is `service use <version>`: from a shell, it switches to another version (installing it from the
// releases when it is not there), on trial as an update is, and restarts the service. The way back when the screen
// cannot be opened; it does not ask gasho-hub which versions it is new enough for.
func ServiceUse(args []string, l install.Layout) error {
	v := ""
	if len(args) > 0 {
		v = args[0]
	}
	if !install.IsVersion(v) {
		return errors.New("usage: gasho-web service use <x.y.z>")
	}
	from := install.CurrentVersion(l)
	if from == "" {
		return fmt.Errorf("no version is installed in %s yet: install it with %s", l.Versions, install.InstallCommand())
	}
	if from == v {
		fmt.Printf("%s is in use already\n", v)
		return nil
	}
	ctx := context.Background()
	var manifest release.Manifest
	if !install.Executable(install.BinaryIn(install.VersionDir(l, v))) {
		m, err := release.FetchManifest(ctx, install.ReleasesBase(), v)
		if err != nil {
			return err
		}
		manifest = m
	}
	dir, isNew, err := selfupdate.InstallVersion(ctx, l, v, install.ReleasesBase(), manifest)
	if err != nil {
		return err
	}
	if err := selfupdate.CheckVersion(ctx, dir, v); err != nil {
		if isNew {
			_ = os.RemoveAll(dir)
		}
		return err
	}
	if err := selfupdate.BeginTrial(l, from, v, selfupdate.NowMs()); err != nil {
		return err
	}
	fmt.Printf("switched %s -> %s (on trial)\n", from, v)
	return service.RunSteps([]service.Step{{Argv: service.RestartCommand(service.UID())}})
}

// ServicePrint is `service print`: the service's file for the layout.
func ServicePrint(l install.Layout) (string, error) { return ServiceText(l) }
