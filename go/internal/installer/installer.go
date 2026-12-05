// Package installer is `gasho-web install`: what install.sh runs once it has downloaded a release, checked it and
// unpacked it, as gasho-hub's (4rtofl/Gasho.Hub go/internal/installer). It puts the release in its folder of the layout
// (versions/<version>/, flat, as the tarball has it), checks it, links ~/.local/bin/gasho-web to `current`'s, writes the
// service's file (systemd, launchd) and, by what it finds installed:
//
//   - another version: switches `current` to this one and restarts the service
//   - this version: sets the service's file and the links right
//   - nothing: switches `current` to it and starts the service, unless the port is in use (gasho-hub serves the screen
//     on 7740 until it moves to 7742: the service is set up, and starts once the port is free)
//
// Also here: `service install` and `service print`.
package installer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/install"
	"github.com/4rtofl/Gasho.Web/go/internal/service"
	"github.com/4rtofl/Gasho.Web/go/internal/version"
)

const checkTimeout = 60 * time.Second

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

// CheckVersion checks an installed version before anything is switched to it: it runs and says it is version, and its
// screen is there (index.html and build.json). The error says why it does not pass, in words for the screen.
func CheckVersion(ctx context.Context, dir, v string) error {
	ctx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()
	c := exec.CommandContext(ctx, install.BinaryIn(dir), "version")
	c.Dir = dir
	c.Env = append(os.Environ(), "GASHO_WEB_ENV=off")
	out, err := c.Output()
	if ctx.Err() == context.DeadlineExceeded {
		return fmt.Errorf("入れた gasho-web %s が、時間内に版を答えませんでした。", v)
	}
	if err != nil {
		said := ""
		if exit, ok := errors.AsType[*exec.ExitError](err); ok {
			said = strings.TrimSpace(string(exit.Stderr))
		}
		if said == "" {
			said = err.Error()
		}
		return fmt.Errorf("入れた gasho-web %s が起動しませんでした：%s", v, said)
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	if said := strings.TrimSpace(lines[len(lines)-1]); said != v {
		if said == "" {
			said = "不明な版"
		}
		return fmt.Errorf("入れた gasho-web が %s ではなく %s でした。", v, said)
	}
	for _, f := range []string{"index.html", "build.json"} {
		if !install.IsFile(filepath.Join(dir, install.Web, f)) {
			return fmt.Errorf("入れた gasho-web %s に %s/%s がありません。", v, install.Web, f)
		}
	}
	return nil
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
		// Terminal on macOS starts a login shell, which reads .bash_profile but not .bashrc.
		if macos {
			return filepath.Join(home, ".bash_profile"), export
		}
		return filepath.Join(home, ".bashrc"), export
	case "fish":
		return filepath.Join(home, ".config/fish/conf.d/gasho-web.fish"), `fish_add_path "$HOME/.local/bin"`
	}
	return filepath.Join(home, ".profile"), export
}

// RCMarks mark the line that `gasho-web install` (or gasho-hub's) adds, so that it is added once.
var RCMarks = []string{"# added by gasho-web install", "# added by gasho-hub install"}

// AddLine adds line (with the first of RCMarks) at the end of file, unless it has one of them, and says whether it
// added it.
func AddLine(file, line string) (bool, error) {
	data, _ := os.ReadFile(file)
	text := string(data)
	for _, m := range RCMarks {
		if strings.Contains(text, m) {
			return false, nil
		}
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

// Install is `install` (see the package's doc): run from what install.sh unpacked. It returns how it ends; an error
// when the release cannot be put in place or checked, or the service cannot be set up.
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
	if err := CheckVersion(context.Background(), dir, v); err != nil {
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
	switch {
	case before == v:
		changed, err := service.WriteFile(file, text)
		if err != nil {
			return 0, err
		}
		if changed {
			if err := service.RunSteps(service.ActivateCommands(file, uid, true)); err != nil {
				return 0, err
			}
			fmt.Printf("gasho-web %s was installed already; restarted it with the service's file written again\n", v)
		} else {
			fmt.Printf("gasho-web %s is installed already\n", v)
		}
	case before != "":
		if _, err := service.WriteFile(file, text); err != nil {
			return 0, err
		}
		if err := install.SwitchTo(l, v); err != nil {
			return 0, fmt.Errorf("%s: %v", l.Current, install.ErrText(err))
		}
		fmt.Printf("switching from gasho-web %s to %s\n", before, v)
		if err := service.RunSteps(service.ActivateCommands(file, uid, true)); err != nil {
			_ = install.SwitchTo(l, before)
			_ = service.RunSteps(service.ActivateCommands(file, uid, true))
			return 0, fmt.Errorf("could not restart the service, so gasho-web %s stays: %v", before, err)
		}
		if Answers(cfg, v, 30*time.Second) {
			fmt.Printf("gasho-web %s runs as a service, on port %d\n", v, cfg.Port)
		} else {
			fmt.Printf("gasho-web %s does not answer on port %d yet; see the log: %s\n", v, cfg.Port, service.LogHint(home))
		}
	default:
		if _, err := service.WriteFile(file, text); err != nil {
			return 0, err
		}
		if err := install.SwitchTo(l, v); err != nil {
			return 0, fmt.Errorf("%s: %v", l.Current, install.ErrText(err))
		}
		start := !service.PortInUse(cfg.Host, cfg.Port)
		if err := service.RunSteps(service.ActivateCommands(file, uid, start)); err != nil {
			return 0, err
		}
		if start {
			fmt.Printf("gasho-web %s runs as a service\n", v)
			if Answers(cfg, v, 15*time.Second) {
				fmt.Printf("it answers on port %d\n", cfg.Port)
			}
		} else {
			fmt.Printf("port %d is in use (the Gasho server that serves the screen now?): the service is set up but not started.\n", cfg.Port)
			fmt.Printf("once the port is free, start it with: %s\n", service.StartLater(file, uid))
		}
	}
	service.LingerHint()
	return 0, nil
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

// ServicePrint is `service print`: the service's file for the layout.
func ServicePrint(l install.Layout) (string, error) { return ServiceText(l) }
