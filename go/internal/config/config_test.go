// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package config

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestEnvFilesAreReadAsHubEnvIsRead(t *testing.T) {
	got := ParseEnv("# a comment\nexport GASHO_WEB_PORT=7750\nA = ' x ' \nB=\"two\\nlines\"\nC=`b`\nD=value # comment\nE=\"spans\nlines\"\nnot a line\n=nokey\n")
	want := [][2]string{{"GASHO_WEB_PORT", "7750"}, {"A", " x "}, {"B", "two\nlines"}, {"C", "b"}, {"D", "value"}, {"E", "spans\nlines"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestWebEnvIsFoundAndAValueSetInTheShellWins(t *testing.T) {
	env := map[string]string{"HOME": "/h"}
	get := func(k string) string { return env[k] }
	if f := EnvFile(get); f != "/h/.config/gasho/web.env" {
		t.Errorf("default: %s", f)
	}
	env["XDG_CONFIG_HOME"] = "/x"
	if f := EnvFile(get); f != "/x/gasho/web.env" {
		t.Errorf("XDG_CONFIG_HOME: %s", f)
	}
	env["GASHO_WEB_ENV"] = "/other.env"
	if f := EnvFile(get); f != "/other.env" {
		t.Errorf("GASHO_WEB_ENV: %s", f)
	}
	env["GASHO_WEB_ENV"] = "off"
	if f := EnvFile(get); f != "" {
		t.Errorf("off: %s", f)
	}

	dir := t.TempDir()
	file := filepath.Join(dir, "web.env")
	if err := os.WriteFile(file, []byte("GASHO_WEB_PORT=7751\nGASHO_HUB_URL=http://hub.local:7742/\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GASHO_WEB_ENV", file)
	t.Setenv("GASHO_WEB_PORT", "7752")
	os.Unsetenv("GASHO_HUB_URL")
	t.Cleanup(func() { os.Unsetenv("GASHO_HUB_URL") })
	LoadEnvFile()
	cfg, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Port != 7752 || cfg.HubURL != "http://hub.local:7742" {
		t.Errorf("got %+v", cfg)
	}

	var said []string
	ReadEnvFile(dir, func(string, string) {}, func(s string) { said = append(said, s) })
	ReadEnvFile(filepath.Join(dir, "missing.env"), func(string, string) {}, func(s string) { said = append(said, s) })
	if len(said) != 1 {
		t.Errorf("a folder is said, a missing file is not: %q", said)
	}
}

func TestDefaultsAndBadSettings(t *testing.T) {
	for _, k := range []string{"GASHO_WEB_PORT", "GASHO_WEB_HOST", "GASHO_HUB_URL", "GASHO_ALLOW_NETS", "GASHO_STAGING", "GASHO_STAGING_PR"} {
		t.Setenv(k, "")
		os.Unsetenv(k)
	}
	t.Setenv("GASHO_WEB_DIST", "/dist")
	cfg, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	if cfg != (Config{Host: "0.0.0.0", Port: 7740, WebDist: "/dist"}) {
		t.Errorf("defaults: %+v", cfg)
	}
	t.Setenv("GASHO_WEB_PORT", "70000")
	if _, err := FromEnv(); err == nil {
		t.Error("a port that is no port")
	}
	t.Setenv("GASHO_WEB_PORT", "7740")
	for _, bad := range []string{"hub:7742", "ftp://hub", "http://", "http://u:p@hub", "http://hub/?a=1", "http://hub/#x"} {
		t.Setenv("GASHO_HUB_URL", bad)
		if _, err := FromEnv(); err == nil {
			t.Errorf("GASHO_HUB_URL %q was taken", bad)
		}
	}
}

func TestStagingIsGashoStagingOneWithTheNumberOfItsPullRequest(t *testing.T) {
	for _, c := range []struct {
		staging, pr string
		on          bool
		want        string
	}{
		{"1", "204", true, "204"},
		{" 1 ", " 204 ", true, "204"},
		{"1", "", true, ""},
		{"1", "#204", true, ""},
		{"1", "12345678901", true, ""},
		{"", "204", false, ""},
		{"0", "204", false, ""},
		{"true", "204", false, ""},
	} {
		if on, pr := Staging(c.staging, c.pr); on != c.on || pr != c.want {
			t.Errorf("Staging(%q, %q) = %v, %q", c.staging, c.pr, on, pr)
		}
	}
	t.Setenv("GASHO_WEB_DIST", "/dist")
	t.Setenv("GASHO_STAGING", "1")
	t.Setenv("GASHO_STAGING_PR", "204")
	cfg, err := FromEnv()
	if err != nil || !cfg.Staging || cfg.StagingPR != "204" {
		t.Errorf("%+v %v", cfg, err)
	}
}

func TestTheGashoServerIsOnTheHostNameOfTheScreenOnItsPort(t *testing.T) {
	for host, want := range map[string]string{
		"gasho.local:7740":      "http://gasho.local:7742",
		"192.168.1.5:7740":      "http://192.168.1.5:7742",
		"192.168.1.5":           "http://192.168.1.5:7742",
		"[fd00::1]:7740":        "http://[fd00::1]:7742",
		"[::1]":                 "http://[::1]:7742",
		"":                      "http://127.0.0.1:7742",
		"evil.example/x:7740":   "http://127.0.0.1:7742",
		"a b:7740":              "http://127.0.0.1:7742",
		"MyMac.tail1234.ts.net": "http://MyMac.tail1234.ts.net:7742",
	} {
		if got := HubURLFor("", host); got != want {
			t.Errorf("%q: %s, want %s", host, got, want)
		}
	}
	if got := HubURLFor("https://hub.example", "gasho.local:7740"); got != "https://hub.example" {
		t.Errorf("configured: %s", got)
	}
}
