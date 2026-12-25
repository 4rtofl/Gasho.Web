// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package selfupdate

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/install"
)

// put installs a version in l: a gasho-web that says it, and its screen, which needs hub protocol need (-1: says none).
func put(t *testing.T, l install.Layout, v string, need int) {
	t.Helper()
	dir := install.VersionDir(l, v)
	if err := os.MkdirAll(filepath.Join(dir, install.Web), 0o755); err != nil {
		t.Fatal(err)
	}
	files := releaseFiles(v, need)
	for name, body := range files {
		mode := os.FileMode(0o644)
		if name == install.Program {
			mode = 0o755
		}
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), mode); err != nil {
			t.Fatal(err)
		}
	}
}

func releaseFiles(v string, need int) map[string]string {
	build := `{"build":"web-` + v + `"}`
	if need >= 0 {
		build = fmt.Sprintf(`{"build":"web-%s","hubProtocol":{"min":%d,"max":%d}}`, v, need, need+1)
	}
	return map[string]string{
		install.Program:  "#!/bin/sh\necho " + v + "\n",
		"web/index.html": "<html>",
		"web/build.json": build,
	}
}

func tarball(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	gz := gzip.NewWriter(&b)
	w := tar.NewWriter(gz)
	_ = w.WriteHeader(&tar.Header{Name: "web/", Typeflag: tar.TypeDir, Mode: 0o755})
	for name, body := range files {
		mode := int64(0o644)
		if name == install.Program {
			mode = 0o755
		}
		_ = w.WriteHeader(&tar.Header{Name: name, Typeflag: tar.TypeReg, Mode: mode, Size: int64(len(body))})
		_, _ = w.Write([]byte(body))
	}
	_ = w.Close()
	_ = gz.Close()
	return b.Bytes()
}

// releases serves the releases of the versions given (with the hub protocol each needs), as gasho.4rtofl.org/web does.
func releases(t *testing.T, versions map[string]int) *httptest.Server {
	t.Helper()
	machine := install.Machine()
	files := map[string][]byte{}
	for v, need := range versions {
		tgz := tarball(t, releaseFiles(v, need))
		sum := sha256.Sum256(tgz)
		name := "gasho-web-" + machine + ".tar.gz"
		files["/"+v+"/"+name] = tgz
		files["/"+v+"/manifest.json"] = []byte(fmt.Sprintf(`{"version":%q,"hubProtocol":%d,"platforms":{%q:{"file":%q,"sha256":%q,"size":%d}}}`,
			v, max(need, 0), machine, name, hex.EncodeToString(sum[:]), len(tgz)))
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if b, ok := files[r.URL.Path]; ok {
			_, _ = w.Write(b)
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(srv.Close)
	return srv
}

type exits struct {
	mu    sync.Mutex
	codes []int
}

func (e *exits) exit(code int) { e.mu.Lock(); e.codes = append(e.codes, code); e.mu.Unlock() }
func (e *exits) got() []int    { e.mu.Lock(); defer e.mu.Unlock(); return append([]int(nil), e.codes...) }

func updater(l install.Layout, v, base string, e *exits) *Updater {
	return New(Options{
		Setup:    Setup{Install: install.Managed(v), Layout: l, Service: true},
		Version:  v,
		Releases: base,
		Exit:     e.exit,
		Log:      func(string) {},
	})
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for i := 0; i < 200; i++ {
		if ok() {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatalf("%s did not happen", what)
}

func TestTheStartOfAVersionOnTrialIsCountedAndASecondGoesBack(t *testing.T) {
	l := install.LayoutIn(t.TempDir())
	put(t, l, "0.1.0", -1)
	put(t, l, "0.2.0", -1)
	now := NowMs()
	if err := BeginTrial(l, "0.1.0", "0.2.0", now); err != nil {
		t.Fatal(err)
	}
	if install.CurrentVersion(l) != "0.2.0" {
		t.Fatal("not switched")
	}
	var log []string
	say := func(s string) { log = append(log, s) }
	if back := StartOnTrial(l, "0.2.0", say, now+1); back != "" {
		t.Fatalf("the first start went back to %s", back)
	}
	if tr, _ := ReadTrial(l.TrialFile); tr.Starts != 1 {
		t.Fatalf("%+v", tr)
	}
	// A stop is not a failure: the start after it tries again.
	StoppedOnTrial(l, "0.2.0")
	if back := StartOnTrial(l, "0.2.0", say, now+2); back != "" {
		t.Fatal("went back after a stop")
	}
	RecordFailure(l, "0.2.0", "it broke", now+3)
	if back := StartOnTrial(l, "0.2.0", say, now+4); back != "0.1.0" {
		t.Fatalf("went back to %q", back)
	}
	if install.CurrentVersion(l) != "0.1.0" {
		t.Error("current did not go back")
	}
	if r, ok := ReadRecord(l.RollbackFile); !ok || r.From != "0.2.0" || r.To != "0.1.0" || r.Error == nil || *r.Error != "it broke" {
		t.Errorf("%+v", r)
	}
	for _, f := range []string{l.TrialFile, l.LastErrorFile} {
		if _, err := os.Stat(f); err == nil {
			t.Errorf("%s is left", f)
		}
	}
	// The version it went back to is told about it.
	u := updater(l, "0.1.0", "http://unused", &exits{})
	u.Load()
	if rb, _ := u.Info()["rolledBack"].(map[string]any); rb["from"] != "0.2.0" || rb["error"] != "it broke" {
		t.Errorf("%v", u.Info())
	}
}

func TestPlansOfAStart(t *testing.T) {
	tr := Trial{From: "0.1.0", To: "0.2.0"}
	if PlanStartOf(tr, false, "0.2.0", "0.2.0") != PlanStart || PlanStartOf(tr, true, "0.1.0", "0.2.0") != PlanDropTrial ||
		PlanStartOf(tr, true, "0.2.0", "0.3.0") != PlanStart || PlanStartOf(tr, true, "0.2.0", "0.2.0") != PlanTry {
		t.Error("plans")
	}
	tr.Starts = 1
	if PlanStartOf(tr, true, "0.2.0", "0.2.0") != PlanRollback {
		t.Error("rollback")
	}
	if TrialMsOf("5000", true) != 5000 || TrialMsOf("x", true) != TrialMs || TrialMsOf("", false) != TrialMs || TrialMsOf("99999999", true) != TrialMs {
		t.Error("TrialMsOf")
	}
}

func TestAnUpdateDownloadsChecksSwitchesAndEnds(t *testing.T) {
	l := install.LayoutIn(t.TempDir())
	put(t, l, "0.1.0", 1)
	if err := install.SwitchTo(l, "0.1.0"); err != nil {
		t.Fatal(err)
	}
	srv := releases(t, map[string]int{"0.2.0": 1, "0.3.0": 2})
	e := &exits{}
	u := updater(l, "0.1.0", srv.URL, e)
	u.Load()
	ctx := context.Background()
	for v, want := range map[string]string{"x": "版の指定が正しくありません。", "0.1.0": "すでに 0.1.0 で動いています。", "0.9.0": "のリリースがありません"} {
		if r := u.Start(ctx, v, 1); r["ok"] != false || !strings.Contains(r["error"].(string), want) {
			t.Errorf("%s: %v", v, r)
		}
	}
	if r := u.Start(ctx, "0.3.0", 1); r["ok"] != false || !strings.HasPrefix(r["error"].(string), "Gasho サーバーを先に上げてください。") {
		t.Errorf("too new for the Gasho server: %v", r)
	}
	if _, err := os.Stat(install.VersionDir(l, "0.3.0")); err == nil {
		t.Error("0.3.0 was downloaded")
	}
	if r := u.Start(ctx, "0.2.0", 1); r["ok"] != true {
		t.Fatalf("%v", r)
	}
	if r := u.Start(ctx, "0.2.0", 1); r["ok"] != false {
		t.Errorf("a second start while one is under way: %v", r)
	}
	waitFor(t, "the exit", func() bool { return len(e.got()) == 1 })
	if e.got()[0] != UpdateExitCode || install.CurrentVersion(l) != "0.2.0" {
		t.Errorf("%v %s", e.got(), install.CurrentVersion(l))
	}
	if tr, ok := ReadTrial(l.TrialFile); !ok || tr.From != "0.1.0" || tr.To != "0.2.0" {
		t.Errorf("%+v", tr)
	}
	if p, _ := u.Info()["progress"].(map[string]any); p["step"] != "restart" {
		t.Errorf("%v", u.Info())
	}
	if entries, _ := os.ReadDir(l.Versions); len(entries) != 2 {
		t.Errorf("left in versions: %v", entries)
	}

	// The new version, started by the service on trial, is confirmed, and offers to go back.
	StartOnTrial(l, "0.2.0", func(string) {}, NowMs())
	put(t, l, "0.0.9", -1)
	next := updater(l, "0.2.0", srv.URL, &exits{})
	next.Load()
	if !next.OnTrial() {
		t.Fatal("not on trial")
	}
	next.Confirm()
	if _, err := os.Stat(l.TrialFile); err == nil {
		t.Error("trial.json is left")
	}
	if r, ok := ReadRecord(l.UpdateFile); !ok || r.From != "0.1.0" || r.To != "0.2.0" {
		t.Errorf("%+v", r)
	}
	info := next.Info()
	if info["previous"] != "0.1.0" || fmt.Sprint(info["installed"]) != "[0.1.0]" || info["trialMs"] != TrialMs {
		t.Errorf("%v", info)
	}
	if _, err := os.Stat(install.VersionDir(l, "0.0.9")); err == nil {
		t.Error("0.0.9, no longer needed, is kept")
	}
}

// unwritable is the ways update.json cannot be written: by itself (trial.json can), and with every new file of its
// folder, as on a full disk (a file there already can still be written over). Each returns what makes it writable.
var unwritable = map[string]func(t *testing.T, l install.Layout) func(){
	"update.json": func(t *testing.T, l install.Layout) func() {
		if err := os.MkdirAll(filepath.Join(l.UpdateFile, "x"), 0o755); err != nil {
			t.Fatal(err)
		}
		return func() { _ = os.RemoveAll(l.UpdateFile) }
	},
	"any new file": func(t *testing.T, l install.Layout) func() {
		if os.Geteuid() == 0 {
			t.Skip("root writes in any folder")
		}
		if err := os.Chmod(l.Root, 0o555); err != nil {
			t.Fatal(err)
		}
		writable := func() { _ = os.Chmod(l.Root, 0o755) }
		// The temporary folder is removed whatever happens.
		t.Cleanup(writable)
		return writable
	},
}

// trialOf020 is the update from 0.1.0 to 0.2.0, just switched.
func trialOf020(t *testing.T) install.Layout {
	t.Helper()
	l := install.LayoutIn(t.TempDir())
	put(t, l, "0.1.0", -1)
	put(t, l, "0.2.0", -1)
	if err := BeginTrial(l, "0.1.0", "0.2.0", NowMs()); err != nil {
		t.Fatal(err)
	}
	return l
}

// started is 0.2.0 as its service starts it, on trial after 0.1.0.
func started(t *testing.T, l install.Layout) *Updater {
	t.Helper()
	if back := StartOnTrial(l, "0.2.0", func(string) {}, NowMs()); back != "" {
		t.Fatalf("went back to %s", back)
	}
	u := updater(l, "0.2.0", "http://unused", &exits{})
	u.Load()
	if !u.OnTrial() {
		t.Fatal("not on trial")
	}
	return u
}

func TestAConfirmThatCannotBeWrittenKeepsTheVersionBefore(t *testing.T) {
	for name, breaks := range unwritable {
		t.Run(name, func(t *testing.T) {
			l := trialOf020(t)
			u := started(t, l)
			breaks(t, l)
			u.Confirm()
			if got := install.InstalledVersions(l); !slices.Contains(got, "0.1.0") {
				t.Errorf("installed: %v", got)
			}
			// 「前の版に戻す」, by the trial on record.
			if info := u.Info(); info["previous"] != "0.1.0" {
				t.Errorf("%v", info)
			}
			if tr, _ := ReadTrial(l.TrialFile); tr.From != "0.1.0" || tr.To != "0.2.0" {
				t.Errorf("%+v", tr)
			}
			// Nothing of the write that failed is left.
			if left, _ := filepath.Glob(filepath.Join(l.Root, "*.tmp")); left != nil {
				t.Errorf("left: %v", left)
			}
		})
	}
}

func TestAConfirmThatCouldNotBeWrittenIsDoneByALaterStart(t *testing.T) {
	for name, breaks := range unwritable {
		t.Run(name, func(t *testing.T) {
			l := trialOf020(t)
			u := started(t, l)
			writable := breaks(t, l)
			u.Confirm()
			// Killed (no StoppedOnTrial), and started again while it still cannot be written: neither goes back.
			started(t, l).Confirm()
			writable()
			u = started(t, l)
			u.Confirm()
			if u.OnTrial() || install.CurrentVersion(l) != "0.2.0" {
				t.Errorf("on trial: %v, current: %s", u.OnTrial(), install.CurrentVersion(l))
			}
			for _, f := range []string{l.TrialFile, l.RollbackFile} {
				if _, err := os.Stat(f); err == nil {
					t.Errorf("%s is there", f)
				}
			}
			if r, _ := ReadRecord(l.UpdateFile); r.From != "0.1.0" || r.To != "0.2.0" {
				t.Errorf("%+v", r)
			}
			if info := u.Info(); info["previous"] != "0.1.0" || fmt.Sprint(info["installed"]) != "[0.1.0]" {
				t.Errorf("%v", info)
			}
		})
	}
}

func TestGoingBackToAnInstalledVersionDownloadsNothing(t *testing.T) {
	l := install.LayoutIn(t.TempDir())
	put(t, l, "0.1.0", -1)
	put(t, l, "0.2.0", 2)
	if err := install.SwitchTo(l, "0.2.0"); err != nil {
		t.Fatal(err)
	}
	e := &exits{}
	u := updater(l, "0.2.0", "http://127.0.0.1:1", e)
	u.Load()
	if r := u.Start(context.Background(), "0.1.0", 1); r["ok"] != true {
		t.Fatalf("%v", r)
	}
	waitFor(t, "the exit", func() bool { return len(e.got()) == 1 })
	if install.CurrentVersion(l) != "0.1.0" {
		t.Error(install.CurrentVersion(l))
	}
	if NeedsIn(install.VersionDir(l, "0.2.0")) != 2 || NeedsIn(install.VersionDir(l, "0.1.0")) != 0 {
		t.Error("NeedsIn")
	}
}

func TestAFailedUpdateChangesNothingAndSaysWhy(t *testing.T) {
	l := install.LayoutIn(t.TempDir())
	put(t, l, "0.1.0", -1)
	if err := install.SwitchTo(l, "0.1.0"); err != nil {
		t.Fatal(err)
	}
	srv := releases(t, map[string]int{"0.2.0": 0})
	// A tarball that is not the one manifest.json names.
	broken := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, ".tar.gz") {
			files := releaseFiles("0.2.0", -1)
			files[install.Program] = "#!/bin/sh\necho 9.9.9\n"
			_, _ = w.Write(tarball(t, files))
			return
		}
		res, err := http.Get(srv.URL + r.URL.Path)
		if err != nil {
			t.Error(err)
			return
		}
		defer res.Body.Close()
		var b bytes.Buffer
		_, _ = b.ReadFrom(res.Body)
		_, _ = w.Write(b.Bytes())
	}))
	defer broken.Close()
	e := &exits{}
	u := updater(l, "0.1.0", broken.URL, e)
	u.Load()
	if r := u.Start(context.Background(), "0.2.0", 1); r["ok"] != true {
		t.Fatalf("%v", r)
	}
	waitFor(t, "the failure", func() bool { return u.Info()["failed"] != nil })
	failed := u.Info()["failed"].(map[string]any)
	if failed["version"] != "0.2.0" || !strings.Contains(failed["error"].(string), "manifest.json") {
		t.Errorf("%v", failed)
	}
	if install.CurrentVersion(l) != "0.1.0" || len(e.got()) != 0 || u.Info()["progress"] != nil {
		t.Errorf("changed: %s %v %v", install.CurrentVersion(l), e.got(), u.Info())
	}
	if entries, _ := os.ReadDir(l.Versions); len(entries) != 1 {
		t.Errorf("left in versions: %v", entries)
	}
}

func TestAGashoWebNotInstalledOrNotTheServiceCannotBeUpdated(t *testing.T) {
	l := install.LayoutIn(t.TempDir())
	repo := New(Options{Setup: Setup{Install: install.Repo("/src/gasho-web"), Layout: l}, Version: "0.1.0"})
	if i := repo.Info(); i["canUpdate"] != false || i["command"] == nil || i["version"] != "0.1.0" {
		t.Errorf("%v", i)
	}
	byHand := New(Options{Setup: Setup{Install: install.Managed("0.1.0"), Layout: l}, Version: "0.1.0"})
	if r := byHand.Start(context.Background(), "0.2.0", 1); r["ok"] != false || !strings.Contains(r["error"].(string), "常駐させずに") {
		t.Errorf("%v", r)
	}
	if TooOld("0.2.0", 1, 1) != "" || TooOld("0.2.0", 0, 1) != "" || TooOld("0.2.0", 2, 1) == "" {
		t.Error("TooOld")
	}
}

func TestTheLatestVersionIsTheLatestReleaseWhateverTheChannel(t *testing.T) {
	var mu sync.Mutex
	asked := []string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		asked = append(asked, r.URL.Path)
		switch r.URL.Path {
		case "/latest.json":
			_, _ = w.Write([]byte(`{"version":"0.3.0","platforms":{}}`))
		case "/stable/latest.json":
			_, _ = w.Write([]byte(`{"version":"0.1.0","platforms":{}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	u := updater(install.LayoutIn(t.TempDir()), "0.2.0", srv.URL, &exits{})
	ctx := context.Background()
	// <releases>/latest.json, never Stable's (4rtofl/Gasho.Web#384).
	if m, ok, why := u.Latest(ctx); !ok || m.Version != "0.3.0" || why != "" {
		t.Errorf("latest: %v %v %q", m, ok, why)
	}
	// Again within latestFor: not looked up again.
	if m, ok, _ := u.Latest(ctx); !ok || m.Version != "0.3.0" {
		t.Errorf("again: %v %v", m, ok)
	}
	mu.Lock()
	defer mu.Unlock()
	if strings.Join(asked, " ") != "/latest.json" {
		t.Errorf("asked %v", asked)
	}
}

// answers is the releases without a network: in a synctest bubble, time does not go by while a connection is waited for.
type answers func(*http.Request) (*http.Response, error)

func (f answers) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func answer(code int, body string) *http.Response {
	return &http.Response{StatusCode: code, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}
}

func latestIs(v string) *http.Response {
	return answer(200, fmt.Sprintf(`{"version":%q,"platforms":{}}`, v))
}

// asking is the Updater of 0.2.0 whose releases f answers.
func asking(t *testing.T, f answers) *Updater {
	t.Helper()
	was := http.DefaultTransport
	http.DefaultTransport = f
	t.Cleanup(func() { http.DefaultTransport = was })
	return updater(install.LayoutIn(t.TempDir()), "0.2.0", "http://releases.test", &exits{})
}

func TestALookUpOfTheLatestVersionThatFailedIsDoneAgainAfter30Seconds(t *testing.T) {
	asked := 0
	u := asking(t, func(*http.Request) (*http.Response, error) {
		if asked++; asked == 1 {
			return answer(503, ""), nil
		}
		return latestIs("0.3.0"), nil
	})
	synctest.Test(t, func(t *testing.T) {
		if _, ok, why := u.Latest(t.Context()); ok || !strings.Contains(why, "HTTP 503") {
			t.Errorf("down: %v %q", ok, why)
		}
		// The screen reads it every few seconds: not looked up each time.
		time.Sleep(29 * time.Second)
		if _, ok, why := u.Latest(t.Context()); ok || why == "" || asked != 1 {
			t.Errorf("within 30 seconds: %v %q, asked %d times", ok, why, asked)
		}
		time.Sleep(time.Second)
		if m, ok, why := u.Latest(t.Context()); !ok || m.Version != "0.3.0" || why != "" {
			t.Errorf("up again: %v %v %q", m, ok, why)
		}
	})
}

func TestALookUpOfTheLatestVersionGoesOnWhenTheScreenThatAskedIsClosed(t *testing.T) {
	u := asking(t, func(r *http.Request) (*http.Response, error) {
		select {
		case <-r.Context().Done():
			return nil, r.Context().Err()
		case <-time.After(time.Second):
			return latestIs("0.3.0"), nil
		}
	})
	synctest.Test(t, func(t *testing.T) {
		ctx, closeScreen := context.WithCancel(t.Context())
		time.AfterFunc(500*time.Millisecond, closeScreen)
		u.Latest(ctx)
		if m, ok, why := u.Latest(t.Context()); !ok || m.Version != "0.3.0" || why != "" {
			t.Errorf("another screen: %v %v %q", m, ok, why)
		}
	})
}

func TestTheLatestVersionFoundIsStillSaidWhenALaterLookUpFails(t *testing.T) {
	asked := 0
	u := asking(t, func(*http.Request) (*http.Response, error) {
		switch asked++; asked {
		case 1:
			return latestIs("0.3.0"), nil
		case 2:
			return answer(503, ""), nil
		default:
			return latestIs("0.4.0"), nil
		}
	})
	synctest.Test(t, func(t *testing.T) {
		u.Latest(t.Context())
		time.Sleep(5*time.Minute - time.Second)
		if m, ok, why := u.Latest(t.Context()); !ok || m.Version != "0.3.0" || why != "" || asked != 1 {
			t.Errorf("within 5 minutes: %v %v %q, asked %d times", m, ok, why, asked)
		}
		time.Sleep(time.Second)
		if m, ok, why := u.Latest(t.Context()); !ok || m.Version != "0.3.0" || !strings.Contains(why, "HTTP 503") {
			t.Errorf("down: %v %v %q", m, ok, why)
		}
		time.Sleep(30 * time.Second)
		if m, ok, why := u.Latest(t.Context()); !ok || m.Version != "0.4.0" || why != "" {
			t.Errorf("up again: %v %v %q", m, ok, why)
		}
	})
}

func TestALookUpOfTheLatestVersionEndsWhenTheReleasesDoNotAnswer(t *testing.T) {
	u := asking(t, func(r *http.Request) (*http.Response, error) {
		<-r.Context().Done()
		return nil, r.Context().Err()
	})
	synctest.Test(t, func(t *testing.T) {
		began := time.Now()
		_, ok, why := u.Latest(t.Context())
		if took := time.Since(began); ok || why == "" || took != 20*time.Second {
			t.Errorf("%v %q after %v", ok, why, took)
		}
	})
}
