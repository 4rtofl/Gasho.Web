// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package service keeps gasho-web running beside gasho-hub, in the same way and with files of its own: a systemd user
// service on Linux (~/.config/systemd/user/gasho-web.service), a launchd agent on macOS
// (~/Library/LaunchAgents/local.gasho.web.plist), as gasho-hub's (4rtofl/Gasho.Hub go/internal/service). They run
// `current`'s gasho-web, so switching `current` changes the version without touching them; systemd starts it again when
// it ends with a failure (an update ends with 75), without giving up. Settings go in web.env, never in the service's
// file.
package service

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"

	"github.com/4rtofl/Gasho.Web/go/internal/install"
	"github.com/4rtofl/Gasho.Web/go/internal/port"
)

const (
	SystemdUnit  = "gasho-web.service"
	LaunchdLabel = "local.gasho.web"
	// LogFile is launchd's log, under ~/Library/Logs.
	LogFile = "gasho-web.log"
	// LaunchdGonePolls is how long launchd's agent may take to go after `launchctl bootout`, in steps of 0.2 s (10 s).
	LaunchdGonePolls = 50
	// LaunchdBootstrapRetries is how many quiet tries of `launchctl bootstrap`, a second apart, come before its last one
	// (whose error is shown).
	LaunchdBootstrapRetries = 5
)

// goos is the system the files are written for (a variable for the tests of both).
var goos = runtime.GOOS

// Input is what a service's file says.
type Input struct {
	// Argv is what runs gasho-web, before "start".
	Argv []string
	// Env is set for it, in this order.
	Env [][2]string
	// Cwd is the folder it runs in.
	Cwd  string
	Home string
}

// ManagedInput is the service of the layout l: `current`'s gasho-web, told where its layout is (GASHO_WEB_HOME) and
// that it runs as the service (GASHO_WEB_LAUNCHER).
func ManagedInput(l install.Layout, home string) Input {
	return Input{
		Argv: []string{install.BinaryIn(l.Current)},
		Env:  [][2]string{{install.HomeEnv, l.Root}, {install.LauncherEnv, "1"}},
		Cwd:  home,
		Home: home,
	}
}

// systemdQuote is a word of ExecStart or Environment: quoted, with \, " and % escaped, and $ written $$ (systemd
// expands $NAME there).
func systemdQuote(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `"`, `\"`, "%", "%%", "$", "$$")
	return `"` + r.Replace(s) + `"`
}

// SystemdUnitText is the systemd user service. StartLimitIntervalSec=0: systemd never gives up starting it; a version
// that cannot bind its port yet (gasho-hub still on it) keeps being tried.
func SystemdUnitText(o Input) string {
	exec := make([]string, len(o.Argv))
	for i, a := range o.Argv {
		exec[i] = systemdQuote(a)
	}
	env := make([]string, len(o.Env))
	for i, kv := range o.Env {
		env[i] = "Environment=" + systemdQuote(kv[0]+"="+kv[1]) + "\n"
	}
	return fmt.Sprintf(`[Unit]
Description=Gasho の画面（gasho-web）
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
WorkingDirectory=%s
ExecStart=%s start
%s# GASHO_WEB_PORT などは、ここではなく ~/.config/gasho/web.env に書く（gasho-web が起動するときに読む）
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
`, strings.ReplaceAll(o.Cwd, "%", "%%"), strings.Join(exec, " "), strings.Join(env, ""))
}

func xml(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;").Replace(s)
}

// LaunchdPlist is the launchd agent: KeepAlive starts it again whenever it ends.
func LaunchdPlist(o Input) string {
	log := xml(filepath.Join(o.Home, "Library", "Logs", LogFile))
	args := make([]string, 0, len(o.Argv)+1)
	for _, a := range append(append([]string{}, o.Argv...), "start") {
		args = append(args, "    <string>"+xml(a)+"</string>")
	}
	env := make([]string, 0, 2*len(o.Env))
	for _, kv := range o.Env {
		env = append(env, "    <key>"+xml(kv[0])+"</key>", "    <string>"+xml(kv[1])+"</string>")
	}
	return fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>%s</string>
  <key>ProgramArguments</key>
  <array>
%s
  </array>
  <key>WorkingDirectory</key>
  <string>%s</string>
  <key>EnvironmentVariables</key>
  <dict>
%s
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>%s</string>
  <key>StandardErrorPath</key>
  <string>%s</string>
</dict>
</plist>
`, LaunchdLabel, strings.Join(args, "\n"), xml(o.Cwd), strings.Join(env, "\n"), log, log)
}

// Text is the service's file for this system; false on a system without systemd or launchd.
func Text(o Input) (string, bool) {
	switch goos {
	case "linux":
		return SystemdUnitText(o), true
	case "darwin":
		return LaunchdPlist(o), true
	}
	return "", false
}

// File is where the service's file goes; false on a system without systemd or launchd.
func File(home string) (string, bool) {
	switch goos {
	case "linux":
		config := os.Getenv("XDG_CONFIG_HOME")
		if config == "" {
			config = filepath.Join(home, ".config")
		}
		return filepath.Join(config, "systemd", "user", SystemdUnit), true
	case "darwin":
		return filepath.Join(home, "Library", "LaunchAgents", LaunchdLabel+".plist"), true
	}
	return "", false
}

// Step is a command run to (re)load the service; one that MayFail is run quietly and its failure ignored.
type Step struct {
	Argv    []string
	MayFail bool
}

// LaunchdReplaceCommands are launchd's commands that replace a loaded agent with the one in file: bootout (it may
// fail: the agent was not loaded yet), then wait until launchd has let the agent go, then bootstrap, tried again a
// second later when it fails anyway, quietly but for the last try. Before that it is enabled, as systemd's is: launchd
// refuses to bootstrap an agent disabled, as gasho-hub leaves this one when it goes back to a version that serves the
// screen itself.
func LaunchdReplaceCommands(label, file string, uid int) []Step {
	domain := fmt.Sprintf("gui/%d", uid)
	target := domain + "/" + label
	wait := fmt.Sprintf(`i=0; while launchctl print "$1" >/dev/null 2>&1; do i=$((i+1)); [ "$i" -ge %d ] && exit 0; sleep 0.2; done`, LaunchdGonePolls)
	bootstrap := fmt.Sprintf(`n=0; until launchctl bootstrap "$1" "$2" 2>/dev/null; do n=$((n+1)); sleep 1; if [ "$n" -ge %d ]; then exec launchctl bootstrap "$1" "$2"; fi; done`, LaunchdBootstrapRetries)
	return []Step{
		{Argv: []string{"launchctl", "bootout", target}, MayFail: true},
		{Argv: []string{"/bin/sh", "-c", wait, "sh", target}, MayFail: true},
		{Argv: []string{"launchctl", "enable", target}, MayFail: true},
		{Argv: []string{"/bin/sh", "-c", bootstrap, "sh", domain, file}},
	}
}

func unitName() string { return strings.TrimSuffix(SystemdUnit, ".service") }

// ActivateCommands are the commands that make the service manager read the service's file again, enable it, and (with
// start) start gasho-web with it, stopping the one it runs now. Without start, launchd's bootstrap is left for later:
// it starts the agent at once.
func ActivateCommands(file string, uid int, start bool) []Step {
	if goos == "darwin" {
		if start {
			return LaunchdReplaceCommands(LaunchdLabel, file, uid)
		}
		return nil
	}
	steps := []Step{
		{Argv: []string{"systemctl", "--user", "daemon-reload"}},
		{Argv: []string{"systemctl", "--user", "enable", unitName()}},
	}
	if start {
		steps = append(steps, Step{Argv: []string{"systemctl", "--user", "restart", unitName()}})
	}
	return steps
}

// StartLater is the command that starts the service later, for a message.
func StartLater(file string, uid int) string {
	if goos == "darwin" {
		return fmt.Sprintf("launchctl bootstrap gui/%d %s", uid, file)
	}
	return "systemctl --user start " + unitName()
}

// RestartCommand is the command that restarts the running service.
func RestartCommand(uid int) []string {
	if goos == "darwin" {
		return []string{"launchctl", "kickstart", "-k", fmt.Sprintf("gui/%d/%s", uid, LaunchdLabel)}
	}
	return []string{"systemctl", "--user", "restart", unitName()}
}

// Active says whether the service runs now. On macOS, whether launchd has the agent: KeepAlive has it run then.
func Active() bool {
	if goos == "darwin" {
		return exec.Command("launchctl", "print", fmt.Sprintf("gui/%d/%s", UID(), LaunchdLabel)).Run() == nil
	}
	return exec.Command("systemctl", "--user", "is-active", "--quiet", unitName()).Run() == nil
}

// UID is this user's id.
func UID() int { return os.Getuid() }

// RunSteps runs the steps; the first that fails (and may not) ends them with why.
func RunSteps(steps []Step) error {
	for _, s := range steps {
		c := exec.Command(s.Argv[0], s.Argv[1:]...)
		if !s.MayFail {
			c.Stdout, c.Stderr = os.Stdout, os.Stderr
		}
		err := c.Run()
		if err != nil && !s.MayFail {
			return fmt.Errorf("%s failed: %s", strings.Join(s.Argv, " "), why(err))
		}
	}
	return nil
}

// why is how a command ended.
func why(err error) string {
	if exit, ok := errors.AsType[*exec.ExitError](err); ok {
		if status, ok := exit.Sys().(syscall.WaitStatus); ok && status.Signaled() {
			return "signal: " + strconv.Itoa(int(status.Signal()))
		}
		return "exit status: " + strconv.Itoa(exit.ExitCode())
	}
	return err.Error()
}

// RunAsService says whether gasho-web runs as a service that starts it again when it ends: started by the service's
// file (GASHO_WEB_LAUNCHER=1) under systemd (INVOCATION_ID) or launchd (XPC_SERVICE_NAME).
func RunAsService() bool { return RunAsServiceIn(os.LookupEnv) }

// RunAsServiceIn is RunAsService with the environment given.
func RunAsServiceIn(env func(string) (string, bool)) bool {
	if v, _ := env(install.LauncherEnv); v != "1" {
		return false
	}
	set := func(k string) bool { v, ok := env(k); return ok && v != "" }
	switch goos {
	case "linux":
		return set("INVOCATION_ID")
	case "darwin":
		return set("XPC_SERVICE_NAME")
	}
	return false
}

// LogHint is where the service's log is, for a message.
func LogHint(home string) string {
	if goos == "darwin" {
		return "tail -n 100 " + filepath.Join(home, "Library", "Logs", LogFile)
	}
	return "journalctl --user -u " + unitName() + " -n 100"
}

// UserName is the name of the user running this.
func UserName() string {
	if u, err := user.Current(); err == nil && u.Username != "" {
		return u.Username
	}
	return os.Getenv("USER")
}

// LingerHint says how to keep a user service running while its user is logged out (Linux, when lingering is off).
func LingerHint() {
	if goos != "linux" {
		return
	}
	u := UserName()
	out, err := exec.Command("loginctl", "show-user", u, "-p", "Linger", "--value").Output()
	if err == nil && strings.TrimSpace(string(out)) == "no" {
		fmt.Printf("to keep it running while you are logged out: loginctl enable-linger %s\n", u)
	}
}

// WriteFile writes the service's file, keeping a different one before it as <file>.bak. It says whether it changed.
func WriteFile(file, text string) (bool, error) {
	old, err := os.ReadFile(file)
	hadOld := err == nil
	if hadOld && string(old) == text {
		return false, nil
	}
	dir := filepath.Dir(file)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return false, fmt.Errorf("%s: %v", dir, install.ErrText(err))
	}
	if hadOld {
		if err := os.WriteFile(file+".bak", old, 0o644); err != nil {
			return false, fmt.Errorf("%s.bak: %v", file, install.ErrText(err))
		}
		fmt.Printf("kept the old file as %s.bak\n", file)
	}
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		return false, fmt.Errorf("%s: %v", file, install.ErrText(err))
	}
	fmt.Printf("wrote %s\n", file)
	return true, nil
}

// PortInUse says whether another program has host:p already (gasho-hub before it moved, or another gasho-web): it
// answers there, or the port cannot be listened on (package port).
func PortInUse(host string, p int) bool { return port.InUse(host, p) }
