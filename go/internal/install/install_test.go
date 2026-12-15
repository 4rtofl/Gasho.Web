// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package install

import (
	"os"
	"path/filepath"
	"testing"
)

func putVersion(t *testing.T, l Layout, v string) {
	t.Helper()
	dir := VersionDir(l, v)
	if err := os.MkdirAll(filepath.Join(dir, Web), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(BinaryIn(dir), []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, Web, "index.html"), []byte("<html>"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestTheLayoutIsUnderGashoWebHomeOrXDGDataHome(t *testing.T) {
	t.Setenv("HOME", "/h")
	t.Setenv("GASHO_WEB_HOME", "")
	t.Setenv("XDG_DATA_HOME", "")
	if l := LayoutOf(); l.Root != "/h/.local/share/gasho/web" || l.Current != "/h/.local/share/gasho/web/current" || l.TrialFile != "/h/.local/share/gasho/web/trial.json" {
		t.Errorf("%+v", l)
	}
	t.Setenv("XDG_DATA_HOME", "/d")
	if l := LayoutOf(); l.Versions != "/d/gasho/web/versions" {
		t.Errorf("%+v", l)
	}
	t.Setenv("GASHO_WEB_HOME", "/w")
	if l := LayoutOf(); l.Root != "/w" {
		t.Errorf("%+v", l)
	}
}

func TestVersionsAndHowThisWasInstalled(t *testing.T) {
	for v, ok := range map[string]bool{"0.1.0": true, "10.20.30": true, "1.0": false, "1.0.0-rc.1": false, "a.b.c": false, "1.0.1234567890": false} {
		if IsVersion(v) != ok {
			t.Errorf("%s: %v", v, !ok)
		}
	}
	if CompareVersions("0.10.0", "0.9.9") <= 0 || CompareVersions("1.0.0", "1.0.0") != 0 || CompareVersions("0.1.0", "0.1.1") >= 0 {
		t.Error("CompareVersions")
	}
	dirs := []string{"/r/versions"}
	if i := InstallOf("/r/versions/0.1.0/gasho-web", dirs); i != Managed("0.1.0") {
		t.Errorf("%+v", i)
	}
	for _, p := range []string{"/src/go/gasho-web", "/r/versions/x/gasho-web", "/r/versions/0.1.0/web/gasho-web"} {
		if i := InstallOf(p, dirs); i.Managed {
			t.Errorf("%s: %+v", p, i)
		}
	}
}

func TestCurrentIsSwitchedToWholeVersionsOnly(t *testing.T) {
	l := LayoutIn(t.TempDir())
	if err := SwitchTo(l, "0.1.0"); err == nil {
		t.Error("switched to a version that is not there")
	}
	putVersion(t, l, "0.1.0")
	putVersion(t, l, "0.2.0")
	if err := os.MkdirAll(VersionDir(l, "0.3.0"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := SwitchTo(l, "0.1.0"); err != nil || CurrentVersion(l) != "0.1.0" {
		t.Fatalf("%v %s", err, CurrentVersion(l))
	}
	if target, _ := os.Readlink(l.Current); target != "versions/0.1.0" {
		t.Errorf("relative link: %s", target)
	}
	if err := SwitchTo(l, "0.2.0"); err != nil || CurrentVersion(l) != "0.2.0" {
		t.Fatalf("%v %s", err, CurrentVersion(l))
	}
	if got := InstalledVersions(l); len(got) != 2 || got[0] != "0.1.0" || got[1] != "0.2.0" {
		t.Errorf("%v", got)
	}
	staged := StagingDir(l, "0.4.0")
	if _, err := FinishVersion(l, "0.4.0", staged); err == nil {
		t.Error("finished a release that is not whole")
	}
}

func TestReleasesAndTheCommandToInstall(t *testing.T) {
	t.Setenv("GASHO_WEB_RELEASES", "")
	if c := InstallCommand(); c != "curl -fsSL https://gasho.4rtofl.org/web/install.sh | sh" {
		t.Error(c)
	}
	t.Setenv("GASHO_WEB_RELEASES", "http://127.0.0.1:1/web/")
	if b := ReleasesBase(); b != "http://127.0.0.1:1/web" {
		t.Error(b)
	}
}
