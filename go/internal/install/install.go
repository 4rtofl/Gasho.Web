// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package install is how this gasho-web was installed: run from where it was built (go build, go run) or unpacked, or
// installed by install.sh (`gasho-web install`) in a folder of its own per version (Layout), which Gasho can update.
// It follows gasho-hub's (4rtofl/Gasho.Hub go/internal/install): versions/<version>/ holds a release flat (gasho-web
// and web/ side by side, as its tarball has them), and `current` links to the one the service runs.
package install

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	// Program is the program of a release (and, beside it, the screen in web/).
	Program = "gasho-web"
	// Web is the screen of a release, beside the program.
	Web = "web"
	// HomeEnv moves the layout (by default $XDG_DATA_HOME/gasho/web).
	HomeEnv = "GASHO_WEB_HOME"
	// LauncherEnv is how the service marks the process it starts: with INVOCATION_ID (systemd) or XPC_SERVICE_NAME
	// (launchd), gasho-web knows that it runs as the service, which starts it again when it ends.
	LauncherEnv = "GASHO_WEB_LAUNCHER"
	// ReleasesEnv is where the releases are downloaded from.
	ReleasesEnv = "GASHO_WEB_RELEASES"
	// DefaultReleases is gasho.4rtofl.org/web (infra/install of this repository).
	DefaultReleases = "https://gasho.4rtofl.org/web"
)

// Install is how this gasho-web was installed: Managed with its Version when it is the gasho-web of a folder of
// `versions`, else run from anywhere else with its Program.
type Install struct {
	Managed bool
	// Version is the folder of `versions` it runs from (Managed).
	Version string
	// Program is the program as it is (not Managed).
	Program string
}

// Repo is a gasho-web built from a clone (or run from where install.sh unpacked it).
func Repo(program string) Install { return Install{Program: program} }

// Managed is a gasho-web installed in versions/<version> of the layout.
func Managed(version string) Install { return Install{Managed: true, Version: version} }

// Layout is where `gasho-web install` and updates put gasho-web: each version in a folder of its own (versions/0.1.0/,
// flat), and `current`, a link to the one the service runs. Switching versions changes the link alone; the service's
// file stays as it is.
type Layout struct {
	Root     string
	Versions string
	// Current is the link to the version in use (versions/<version>).
	Current string
	// UpdateFile is the last update that went through: { from, to, at }.
	UpdateFile string
	// TrialFile is an update on trial: { from, to, at, starts }.
	TrialFile string
	// RollbackFile is the last update that went back by itself: { from, to, error, at }.
	RollbackFile string
	// LastErrorFile is why the version on trial ended: { message, at }.
	LastErrorFile string
}

// LayoutOf is the layout under GASHO_WEB_HOME, else under $XDG_DATA_HOME/gasho/web (~/.local/share/gasho/web).
func LayoutOf() Layout {
	root := os.Getenv(HomeEnv)
	if root == "" {
		data := os.Getenv("XDG_DATA_HOME")
		if data == "" {
			data = filepath.Join(HomeDir(), ".local", "share")
		}
		root = filepath.Join(data, "gasho", "web")
	}
	return LayoutIn(root)
}

// LayoutIn is the layout under root.
func LayoutIn(root string) Layout {
	at := func(name string) string { return filepath.Join(root, name) }
	return Layout{
		Root:          root,
		Versions:      at("versions"),
		Current:       at("current"),
		UpdateFile:    at("update.json"),
		TrialFile:     at("trial.json"),
		RollbackFile:  at("rollback.json"),
		LastErrorFile: at("last-error.json"),
	}
}

// HomeDir is HOME.
func HomeDir() string { return os.Getenv("HOME") }

// IsVersion is a version as a release has it, and as a folder of `versions` is named: x.y.z, each part 1 to 9 digits.
func IsVersion(v string) bool {
	parts := strings.Split(v, ".")
	if len(parts) != 3 {
		return false
	}
	for _, p := range parts {
		if len(p) < 1 || len(p) > 9 {
			return false
		}
		for i := 0; i < len(p); i++ {
			if p[i] < '0' || p[i] > '9' {
				return false
			}
		}
	}
	return true
}

// CompareVersions orders x.y.z versions by their numbers.
func CompareVersions(a, b string) int {
	parts := func(s string) []uint64 {
		var out []uint64
		for _, p := range strings.Split(s, ".") {
			n, _ := strconv.ParseUint(p, 10, 64)
			out = append(out, n)
		}
		return out
	}
	pa, pb := parts(a), parts(b)
	for i := 0; i < len(pa) && i < len(pb); i++ {
		if pa[i] != pb[i] {
			if pa[i] < pb[i] {
				return -1
			}
			return 1
		}
	}
	return len(pa) - len(pb)
}

// VersionDir is the folder of version.
func VersionDir(l Layout, version string) string { return filepath.Join(l.Versions, version) }

// BinaryIn is gasho-web in a folder of `versions` (or wherever a release is unpacked).
func BinaryIn(dir string) string { return filepath.Join(dir, Program) }

// Executable says whether a file may be run.
func Executable(file string) bool {
	st, err := os.Stat(file)
	if err != nil || !st.Mode().IsRegular() {
		return false
	}
	return syscall.Access(file, 1) == nil // X_OK
}

// IsFile says whether path is a file (through links).
func IsFile(path string) bool {
	st, err := os.Stat(path)
	return err == nil && st.Mode().IsRegular()
}

// WholeRelease says whether dir holds a whole release: gasho-web that may be run, and its screen.
func WholeRelease(dir string) bool {
	return Executable(BinaryIn(dir)) && IsFile(filepath.Join(dir, Web, "index.html"))
}

// Machine is this machine as a release names its tarballs (Node.js's process.platform-process.arch).
func Machine() string {
	arch := runtime.GOARCH
	if arch == "amd64" {
		arch = "x64"
	}
	return runtime.GOOS + "-" + arch
}

// VersionsDirs is the layout's versions folder, as configured and as its real path (they differ when a folder above
// it is a link).
func VersionsDirs(l Layout) []string {
	dirs := []string{l.Versions}
	if real, err := filepath.EvalSymlinks(l.Versions); err == nil && real != l.Versions {
		dirs = append(dirs, real)
	}
	return dirs
}

// InstallOf is how the program at program (its real path) was installed: as the gasho-web of a folder of
// versionsDirs, or else from anywhere else.
func InstallOf(program string, versionsDirs []string) Install {
	for _, dir := range versionsDirs {
		rel, err := filepath.Rel(dir, program)
		if err != nil || rel == "." || strings.HasPrefix(rel, "..") {
			continue
		}
		version, _, _ := strings.Cut(rel, string(filepath.Separator))
		if IsVersion(version) && BinaryIn(filepath.Join(dir, version)) == program {
			return Managed(version)
		}
	}
	return Repo(program)
}

// ThisProgram is this program's real path (through ~/.local/bin/gasho-web and `current`).
func ThisProgram() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	if real, err := filepath.EvalSymlinks(exe); err == nil {
		return real
	}
	return exe
}

// ThisInstall is how this program was installed.
func ThisInstall(l Layout) Install { return InstallOf(ThisProgram(), VersionsDirs(l)) }

// ReleasesBase is where releases are downloaded from: GASHO_WEB_RELEASES, else gasho.4rtofl.org/web.
func ReleasesBase() string {
	if b := os.Getenv(ReleasesEnv); b != "" {
		return strings.TrimRight(b, "/")
	}
	return DefaultReleases
}

// InstallCommand is what runs on the machine to install gasho-web, or to set it up again.
func InstallCommand() string { return "curl -fsSL " + ReleasesBase() + "/install.sh | sh" }

// ---- the versions and `current` ----

// SwitchTo points `current` at version, at once: the link is made aside and renamed over the old one. Refused unless
// the version is there whole, so that `current` never links to a folder half put in place or removed.
func SwitchTo(l Layout, version string) error {
	if !Executable(BinaryIn(VersionDir(l, version))) {
		return fmt.Errorf("%s is not a whole version (no gasho-web to run)", VersionDir(l, version))
	}
	if err := os.MkdirAll(l.Root, 0o755); err != nil {
		return err
	}
	tmp := fmt.Sprintf("%s.%d", l.Current, os.Getpid())
	_ = os.Remove(tmp)
	if err := os.Symlink(filepath.Join("versions", version), tmp); err != nil {
		return err
	}
	return os.Rename(tmp, l.Current)
}

// CurrentVersion is the version `current` links to; "" when it links to none.
func CurrentVersion(l Layout) string {
	target, err := os.Readlink(l.Current)
	if err != nil {
		return ""
	}
	version := filepath.Base(target)
	if !IsVersion(version) {
		return ""
	}
	return version
}

// InstalledVersions is the versions installed in `versions` (with a gasho-web that may be run), oldest first.
func InstalledVersions(l Layout) []string {
	entries, _ := os.ReadDir(l.Versions)
	names := []string{}
	for _, e := range entries {
		n := e.Name()
		if IsVersion(n) && Executable(BinaryIn(VersionDir(l, n))) {
			names = append(names, n)
		}
	}
	sort.SliceStable(names, func(i, j int) bool { return CompareVersions(names[i], names[j]) < 0 })
	return names
}

// StagingDir is a hidden folder of `versions` to put version together in, before it is renamed into place.
func StagingDir(l Layout, version string) string {
	return filepath.Join(l.Versions, fmt.Sprintf(".%s-%d-%s", version, os.Getpid(), strconv.FormatInt(nowNano(), 36)))
}

// FinishVersion renames a release put together in staged (a hidden folder of `versions`) into versions/<version>,
// replacing a folder there that is not a whole release.
func FinishVersion(l Layout, version, staged string) (string, error) {
	dir := VersionDir(l, version)
	if !WholeRelease(staged) {
		return "", fmt.Errorf("gasho-web %s の tarball に、gasho-web と web/index.html がそろっていません。", version)
	}
	_ = os.RemoveAll(dir)
	if err := os.Rename(staged, dir); err != nil {
		return "", fmt.Errorf("%s: %v", dir, ErrText(err))
	}
	return dir, nil
}

// ErrText is an error of the file system without the path it repeats.
func ErrText(err error) string {
	switch e := err.(type) {
	case *os.PathError:
		return e.Err.Error()
	case *os.LinkError:
		return e.Err.Error()
	}
	return err.Error()
}

// nowNano is the time, for the names of staging folders.
func nowNano() int64 { return time.Now().UnixNano() }
