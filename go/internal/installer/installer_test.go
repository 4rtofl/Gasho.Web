// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package installer

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/4rtofl/Gasho.Web/go/internal/install"
	"github.com/4rtofl/Gasho.Web/go/internal/selfupdate"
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
