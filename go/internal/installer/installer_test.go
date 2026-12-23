// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package installer

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/install"
	"github.com/4rtofl/Gasho.Web/go/internal/selfupdate"
	"github.com/4rtofl/Gasho.Web/go/internal/version"
)

// putRelease lays out a release in dir: a gasho-web that says version, and web/.
func putRelease(t *testing.T, dir, version string, files ...string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Join(dir, install.Web, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(install.BinaryIn(dir), []byte("#!/bin/sh\necho "+version+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, f := range files {
		if err := os.WriteFile(filepath.Join(dir, install.Web, f), []byte(f), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestAReleaseIsPutInPlaceWholeAndChecked(t *testing.T) {
	l := install.LayoutIn(t.TempDir())
	from := t.TempDir()
	if _, err := PlaceRelease(l, "0.2.0", from); err == nil || !strings.Contains(err.Error(), "no whole release") {
		t.Errorf("empty: %v", err)
	}
	putRelease(t, from, "0.2.0", "index.html", "build.json", "assets/a.js")
	dir, err := PlaceRelease(l, "0.2.0", from)
	if err != nil {
		t.Fatal(err)
	}
	if !install.IsFile(filepath.Join(dir, "web/assets/a.js")) || !install.Executable(install.BinaryIn(dir)) {
		t.Error("not copied whole")
	}
	if entries, _ := os.ReadDir(l.Versions); len(entries) != 1 {
		t.Errorf("left behind: %v", entries)
	}
	if err := selfupdate.CheckVersion(context.Background(), dir, "0.2.0"); err != nil {
		t.Error(err)
	}
	if err := selfupdate.CheckVersion(context.Background(), dir, "0.3.0"); err == nil || !strings.Contains(err.Error(), "0.3.0 ではなく 0.2.0") {
		t.Errorf("another version: %v", err)
	}
	_ = os.Remove(filepath.Join(dir, "web/build.json"))
	if err := selfupdate.CheckVersion(context.Background(), dir, "0.2.0"); err == nil || !strings.Contains(err.Error(), "web/build.json") {
		t.Errorf("no build.json: %v", err)
	}
	broken := t.TempDir()
	putRelease(t, broken, "0.2.0", "index.html", "build.json")
	_ = os.WriteFile(install.BinaryIn(broken), []byte("#!/bin/sh\necho broken >&2\nexit 3\n"), 0o755)
	if err := selfupdate.CheckVersion(context.Background(), broken, "0.2.0"); err == nil || !strings.Contains(err.Error(), "broken") {
		t.Errorf("does not start: %v", err)
	}
}

func TestTheCommandIsLinkedAndPutOnPath(t *testing.T) {
	home := t.TempDir()
	l := install.LayoutIn(filepath.Join(home, "w"))
	link, taken, err := LinkBin(l, home)
	if err != nil || taken {
		t.Fatal(err, taken)
	}
	if target, _ := os.Readlink(link); target != install.BinaryIn(l.Current) {
		t.Errorf("%s", target)
	}
	if !OnPath(filepath.Join(home, ".local/bin"), "/usr/bin:"+home+"/.local/bin/") || OnPath("/a", "/b:/c") {
		t.Error("OnPath")
	}
	rc, line := RCFor(home, "/bin/zsh", "", false)
	if rc != filepath.Join(home, ".zshrc") || !strings.Contains(line, ".local/bin") {
		t.Error(rc, line)
	}
	if rc, _ := RCFor(home, "/bin/bash", "", true); rc != filepath.Join(home, ".bash_profile") {
		t.Error(rc)
	}
	if added, err := AddLine(rc, line); !added || err != nil {
		t.Fatal(added, err)
	}
	if added, _ := AddLine(rc, line); added {
		t.Error("added twice")
	}
	hub := filepath.Join(home, ".profile")
	_ = os.WriteFile(hub, []byte("# added by gasho-hub install\nexport PATH=x"), 0o644)
	if added, _ := AddLine(hub, line); added {
		t.Error("added beside gasho-hub's line")
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// serviceManager stands in for launchctl and systemctl: it writes down what it is told, with the first line of the
// service's file then, and cannot start the service while the file `broken` is there.
const serviceManager = `#!/bin/sh
line=
[ ! -e "$TEST_SERVICE" ] || read -r line <"$TEST_SERVICE"
echo "$* ($line)" >>"$TEST_TOLD"
case "$1 $2" in
  print*) exit 1 ;;
  bootstrap* | "--user restart") [ ! -e "$TEST_BROKEN" ] ;;
esac
`

// machine is a home for Install to run in, with this version's release in its folder already (Install keeps it).
type machine struct {
	l                     install.Layout
	service, told, broken string
	port                  int
}

// newMachine makes one. PATH has nothing but the stand-ins, so that the service of whoever runs the tests is out of
// reach.
func newMachine(t *testing.T) machine {
	t.Helper()
	tmp := t.TempDir()
	home, bin := filepath.Join(tmp, "home"), filepath.Join(tmp, "bin")
	free, err := net.Listen("tcp", "127.0.0.1:0")
	must(t, err)
	port := free.Addr().(*net.TCPAddr).Port
	must(t, free.Close())
	m := machine{l: install.LayoutIn(filepath.Join(tmp, "web")), told: filepath.Join(tmp, "told"), broken: filepath.Join(tmp, "broken"), port: port}
	must(t, os.MkdirAll(bin, 0o755))
	for name, script := range map[string]string{"launchctl": serviceManager, "systemctl": serviceManager, "sleep": "#!/bin/sh\n"} {
		must(t, os.WriteFile(filepath.Join(bin, name), []byte(script), 0o755))
	}
	for k, v := range map[string]string{
		"HOME": home, "PATH": bin, "SHELL": "/bin/sh", "XDG_CONFIG_HOME": "",
		"GASHO_WEB_HOST": "127.0.0.1", "GASHO_WEB_PORT": strconv.Itoa(port), "GASHO_HUB_URL": "",
	} {
		t.Setenv(k, v)
	}
	m.service, err = serviceFile()
	must(t, err)
	t.Setenv("TEST_SERVICE", m.service)
	t.Setenv("TEST_TOLD", m.told)
	t.Setenv("TEST_BROKEN", m.broken)
	must(t, os.MkdirAll(filepath.Dir(m.service), 0o755))
	putRelease(t, install.VersionDir(m.l, version.Version), version.Version, "index.html", "build.json")
	return m
}

// starts is what the service manager was told to start the service with, by the first line of the service's file.
func (m machine) starts() []string {
	told, _ := os.ReadFile(m.told)
	var with []string
	for _, line := range strings.Split(string(told), "\n") {
		if strings.HasPrefix(line, "bootstrap ") || strings.HasPrefix(line, "--user restart ") {
			with = append(with, line[strings.Index(line, "(")+1:len(line)-1])
		}
	}
	return with
}

// stands is what `current` links to and what the service's file says ("none" for one that is not there).
func (m machine) stands(t *testing.T) [2]string {
	t.Helper()
	current, err := os.Readlink(m.l.Current)
	if os.IsNotExist(err) {
		current, err = "none", nil
	}
	must(t, err)
	text, err := os.ReadFile(m.service)
	if os.IsNotExist(err) {
		text, err = []byte("none"), nil
	}
	must(t, err)
	return [2]string{current, string(text)}
}

// answerOnceStarted answers on the port once the service is started, as gasho-web would: Install waits for it.
func (m machine) answerOnceStarted(t *testing.T) {
	server := &http.Server{
		Addr: net.JoinHostPort("127.0.0.1", strconv.Itoa(m.port)),
		Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			fmt.Fprintf(w, `{"version":%q}`, version.Version)
		}),
	}
	done := make(chan struct{})
	t.Cleanup(func() {
		close(done)
		server.Close()
	})
	go func() {
		for len(m.starts()) == 0 {
			select {
			case <-done:
				return
			case <-time.After(10 * time.Millisecond):
			}
		}
		_ = server.ListenAndServe()
	}()
}

// An install that could not start the service leaves `current` and the service's file as they were, and the next one,
// with the release in its folder already, starts it (4rtofl/Gasho.Epic#1604).
func TestAnInstallThatCouldNotStartTheServiceIsUndoneAndTheNextOneStartsIt(t *testing.T) {
	for name, before := range map[string]func(t *testing.T, m machine){
		"nothing there before": func(*testing.T, machine) {},
		"a service's file, and a current that links to no version": func(t *testing.T, m machine) {
			must(t, os.WriteFile(m.service, []byte("old\n"), 0o644))
			must(t, os.Symlink("versions/none", m.l.Current))
		},
	} {
		t.Run(name, func(t *testing.T) {
			m := newMachine(t)
			before(t, m)
			was := m.stands(t)
			must(t, os.WriteFile(m.broken, nil, 0o644))
			if code, err := Install(nil, m.l); err == nil {
				t.Fatalf("ended with %d and no error", code)
			}
			if len(m.starts()) == 0 {
				t.Fatal("the service manager was not told to start the service")
			}
			if got := m.stands(t); got != was {
				t.Errorf("left %q, not %q as before", got, was)
			}
			if !install.WholeRelease(install.VersionDir(m.l, version.Version)) {
				t.Error("the release is gone from its folder")
			}

			must(t, os.Remove(m.broken))
			must(t, os.Remove(m.told))
			m.answerOnceStarted(t)
			if code, err := Install(nil, m.l); err != nil || code != 0 {
				t.Fatal(code, err)
			}
			if len(m.starts()) != 1 {
				t.Errorf("started %d times", len(m.starts()))
			}
			text, err := ServiceText(m.l)
			must(t, err)
			if got := m.stands(t); got != [2]string{"versions/" + version.Version, text} {
				t.Errorf("installed: %q", got)
			}
		})
	}
}

func TestAnInstallOfTheVersionInstalledAlreadyRestartsItOnlyForAnotherServicesFile(t *testing.T) {
	m := newMachine(t)
	must(t, install.SwitchTo(m.l, version.Version))
	text, err := ServiceText(m.l)
	must(t, err)
	must(t, os.WriteFile(m.service, []byte(text), 0o644))
	if code, err := Install(nil, m.l); err != nil || code != 0 {
		t.Fatal(code, err)
	}
	if told, err := os.ReadFile(m.told); err == nil {
		t.Errorf("the same file, and the service manager was told: %s", told)
	}

	// Another file, and it cannot be restarted with the new one: the old one is back, and tried.
	must(t, os.WriteFile(m.service, []byte("old\n"), 0o644))
	was := m.stands(t)
	must(t, os.WriteFile(m.broken, nil, 0o644))
	if code, err := Install(nil, m.l); err == nil {
		t.Fatalf("ended with %d and no error", code)
	}
	if got := m.stands(t); got != was {
		t.Errorf("left %q, not %q as before", got, was)
	}
	if with := m.starts(); len(with) == 0 || with[len(with)-1] != "old" {
		t.Errorf("not started again with the old file: %q", with)
	}

	// Again, once it can be: restarted.
	must(t, os.Remove(m.broken))
	must(t, os.Remove(m.told))
	if code, err := Install(nil, m.l); err != nil || code != 0 {
		t.Fatal(code, err)
	}
	if len(m.starts()) != 1 {
		t.Errorf("started %d times", len(m.starts()))
	}
	if got := m.stands(t); got != [2]string{"versions/" + version.Version, text} {
		t.Errorf("installed: %q", got)
	}
}
