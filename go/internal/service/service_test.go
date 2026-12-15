// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package service

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/4rtofl/Gasho.Web/go/internal/install"
)

func TestTheSystemdUnitRunsCurrentsGashoWebAsTheService(t *testing.T) {
	l := install.LayoutIn("/h/.local/share/gasho/web")
	text := SystemdUnitText(ManagedInput(l, "/h"))
	for _, want := range []string{
		`ExecStart="/h/.local/share/gasho/web/current/gasho-web" start`,
		`Environment="GASHO_WEB_HOME=/h/.local/share/gasho/web"`,
		`Environment="GASHO_WEB_LAUNCHER=1"`,
		"WorkingDirectory=/h\n",
		"Restart=on-failure",
		"StartLimitIntervalSec=0",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("no %q in\n%s", want, text)
		}
	}
	odd := SystemdUnitText(Input{Argv: []string{`/a b/$x"%`}, Cwd: "/100%"})
	if !strings.Contains(odd, `ExecStart="/a b/$$x\"%%" start`) || !strings.Contains(odd, "WorkingDirectory=/100%%") {
		t.Errorf("quoting:\n%s", odd)
	}
}

func TestTheLaunchdAgentRunsCurrentsGashoWebAsTheService(t *testing.T) {
	l := install.LayoutIn("/Users/u/.local/share/gasho/web")
	text := LaunchdPlist(ManagedInput(l, "/Users/u"))
	for _, want := range []string{
		"<string>local.gasho.web</string>",
		"<string>/Users/u/.local/share/gasho/web/current/gasho-web</string>\n    <string>start</string>",
		"<key>GASHO_WEB_HOME</key>\n    <string>/Users/u/.local/share/gasho/web</string>",
		"<key>GASHO_WEB_LAUNCHER</key>\n    <string>1</string>",
		"<string>/Users/u/Library/Logs/gasho-web.log</string>",
		"<key>KeepAlive</key>\n  <true/>",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("no %q in\n%s", want, text)
		}
	}
	if x := LaunchdPlist(Input{Argv: []string{"a&<b>"}}); !strings.Contains(x, "<string>a&amp;&lt;b&gt;</string>") {
		t.Errorf("escaping:\n%s", x)
	}
}

func TestFilesAndCommandsOfEachSystem(t *testing.T) {
	defer func(g string) { goos = g }(goos)
	t.Setenv("XDG_CONFIG_HOME", "")
	goos = "linux"
	if f, _ := File("/h"); f != "/h/.config/systemd/user/gasho-web.service" {
		t.Error(f)
	}
	steps := ActivateCommands("/f", 501, true)
	if len(steps) != 3 || strings.Join(steps[2].Argv, " ") != "systemctl --user restart gasho-web" {
		t.Errorf("%v", steps)
	}
	if len(ActivateCommands("/f", 501, false)) != 2 || StartLater("/f", 501) != "systemctl --user start gasho-web" {
		t.Error("linux, later")
	}
	if LogHint("/h") != "journalctl --user -u gasho-web -n 100" {
		t.Error(LogHint("/h"))
	}
	goos = "darwin"
	if f, _ := File("/Users/u"); f != "/Users/u/Library/LaunchAgents/local.gasho.web.plist" {
		t.Error(f)
	}
	steps = ActivateCommands("/f.plist", 501, true)
	if len(steps) != 3 || steps[0].Argv[2] != "gui/501/local.gasho.web" || steps[2].Argv[len(steps[2].Argv)-1] != "/f.plist" {
		t.Errorf("%v", steps)
	}
	if ActivateCommands("/f", 501, false) != nil || strings.Join(RestartCommand(501), " ") != "launchctl kickstart -k gui/501/local.gasho.web" {
		t.Error("darwin")
	}
	goos = "windows"
	if _, ok := File("/h"); ok {
		t.Error("windows has a file")
	}
}

func TestItRunsAsTheServiceOnlyWhenTheServiceStartedIt(t *testing.T) {
	defer func(g string) { goos = g }(goos)
	env := func(m map[string]string) func(string) (string, bool) {
		return func(k string) (string, bool) { v, ok := m[k]; return v, ok }
	}
	goos = "linux"
	if !RunAsServiceIn(env(map[string]string{"GASHO_WEB_LAUNCHER": "1", "INVOCATION_ID": "x"})) {
		t.Error("systemd")
	}
	if RunAsServiceIn(env(map[string]string{"INVOCATION_ID": "x"})) || RunAsServiceIn(env(map[string]string{"GASHO_WEB_LAUNCHER": "1"})) {
		t.Error("not the service")
	}
	goos = "darwin"
	if !RunAsServiceIn(env(map[string]string{"GASHO_WEB_LAUNCHER": "1", "XPC_SERVICE_NAME": "local.gasho.web"})) {
		t.Error("launchd")
	}
}

func TestTheServicesFileIsWrittenKeepingTheOldOne(t *testing.T) {
	file := filepath.Join(t.TempDir(), "u", "gasho-web.service")
	if changed, err := WriteFile(file, "a"); err != nil || !changed {
		t.Fatal(changed, err)
	}
	if changed, _ := WriteFile(file, "a"); changed {
		t.Error("the same text changed it")
	}
	if changed, _ := WriteFile(file, "b"); !changed {
		t.Error("b")
	}
	if old, _ := os.ReadFile(file + ".bak"); string(old) != "a" {
		t.Errorf("bak: %q", old)
	}
}
