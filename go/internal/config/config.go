// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package config is gasho-web's settings: environment variables, which web.env (~/.config/gasho/web.env) may set, read
// as gasho-hub reads hub.env (4rtofl/Gasho.Hub go/internal/config).
//
//	GASHO_WEB_PORT  the port it listens on (7740: the port gasho-hub served the screen on before)
//	GASHO_WEB_HOST  the address it listens on (0.0.0.0: the LAN, as gasho-hub listens)
//	GASHO_WEB_DIST  the built screen (web/ beside the program, as a release has it; apps/web/dist while developing)
//	GASHO_ALLOW_NETS who may connect, by source address (the LAN by default), as for gasho-hub (package netallow)
//	GASHO_HUB_URL   the Gasho server (gasho-hub) the screen connects to; by default, the host name the screen was
//	                opened with and the port 7742
//	GASHO_WEB_ENV   another file to read in place of web.env; "off" reads none
//	GASHO_STAGING   1: it runs on the staging of a pull request (4rtofl/Gasho.Epic#614), and the screen behaves so:
//	                it does not connect again by itself once the connection drops (the staging is put to rest)
//	GASHO_STAGING_PR the number of the pull request of the staging, which the screen shows (with GASHO_STAGING=1)
package config

import (
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"unicode"
)

const (
	// DefaultPort is where gasho-web listens: the port gasho-hub served the screen on before it moved to HubPort
	// (4rtofl/Gasho.Epic#4).
	DefaultPort = 7740
	// HubPort is where gasho-hub listens by default; the default GASHO_HUB_URL is on it.
	HubPort = 7742
	// Web is the folder of the screen in a release, beside the program (versions/<version>/web beside
	// versions/<version>/gasho-web, as the tarball of a release has them).
	Web = "web"
)

// Config is what `start` serves with.
type Config struct {
	Host string
	Port int
	// WebDist is the built screen.
	WebDist string
	// AllowNets is GASHO_ALLOW_NETS as it is written (package netallow reads it).
	AllowNets string
	// HubURL is GASHO_HUB_URL without a trailing slash; "" when it is not set (HubURLFor makes it from the request).
	HubURL string
	// Staging is GASHO_STAGING=1: gasho-web runs on the staging of a pull request.
	Staging bool
	// StagingPR is GASHO_STAGING_PR when Staging and it is a number; "" otherwise.
	StagingPR string
}

// FromEnv reads the settings from the environment. It fails when GASHO_WEB_PORT is not a port, or GASHO_HUB_URL not an
// http(s) URL.
func FromEnv() (Config, error) {
	port := DefaultPort
	if p, ok := os.LookupEnv("GASHO_WEB_PORT"); ok {
		n, err := strconv.ParseUint(strings.TrimSpace(p), 10, 16)
		if err != nil {
			return Config{}, fmt.Errorf("GASHO_WEB_PORT is not a port: %s", p)
		}
		port = int(n)
	}
	host, ok := os.LookupEnv("GASHO_WEB_HOST")
	if !ok {
		host = "0.0.0.0"
	}
	hub, err := HubURL(os.Getenv("GASHO_HUB_URL"))
	if err != nil {
		return Config{}, err
	}
	staging, pr := Staging(os.Getenv("GASHO_STAGING"), os.Getenv("GASHO_STAGING_PR"))
	return Config{Host: host, Port: port, AllowNets: os.Getenv("GASHO_ALLOW_NETS"), WebDist: WebDist(), HubURL: hub, Staging: staging, StagingPR: pr}, nil
}

// Staging reads GASHO_STAGING and GASHO_STAGING_PR: whether it runs on a staging ("1" only), and the number of its pull
// request ("" when it is none, or not a number).
func Staging(staging, pr string) (bool, string) {
	if strings.TrimSpace(staging) != "1" {
		return false, ""
	}
	pr = strings.TrimSpace(pr)
	if pr == "" || len(pr) > 10 || strings.TrimLeft(pr, "0123456789") != "" {
		return true, ""
	}
	return true, pr
}

// HubURL checks GASHO_HUB_URL: "" (not set), or an http(s) URL with a host and no more than a path, given back
// without a trailing slash.
func HubURL(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	u, err := url.Parse(value)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("GASHO_HUB_URL is not an http(s) URL of the Gasho server: %s", value)
	}
	return strings.TrimRight(value, "/"), nil
}

// HubURLFor is the Gasho server for a request whose Host is host: GASHO_HUB_URL (configured) when it is set, else the
// same host name on HubPort, over http. A Host that is no host name (empty, or not one) gives 127.0.0.1.
func HubURLFor(configured, host string) string {
	if configured != "" {
		return configured
	}
	name := host
	if h, _, err := net.SplitHostPort(host); err == nil {
		name = h
	} else {
		name = strings.TrimSuffix(strings.TrimPrefix(name, "["), "]")
	}
	if !plainHostName(name) {
		name = "127.0.0.1"
	}
	return "http://" + net.JoinHostPort(name, strconv.Itoa(HubPort))
}

// plainHostName says whether s may stand as the host of a URL as it is: an IP address, or letters, digits, '-', '.'
// and '_' (a name, as a browser sends it in Host).
func plainHostName(s string) bool {
	if s == "" {
		return false
	}
	if net.ParseIP(s) != nil {
		return true
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '.' || c == '_') {
			return false
		}
	}
	return true
}

// WebDist is GASHO_WEB_DIST, or the screen beside the program.
func WebDist() string {
	if d, ok := os.LookupEnv("GASHO_WEB_DIST"); ok && d != "" {
		return d
	}
	program, err := os.Executable()
	if err != nil {
		return Web
	}
	if real, err := filepath.EvalSymlinks(program); err == nil {
		program = real
	}
	return filepath.Join(filepath.Dir(program), Web)
}

// EnvFile is web.env, gasho-web's own settings: GASHO_WEB_ENV, or $XDG_CONFIG_HOME/gasho/web.env
// (~/.config/gasho/web.env); "" for GASHO_WEB_ENV=off.
func EnvFile(getenv func(string) string) string {
	switch v := getenv("GASHO_WEB_ENV"); v {
	case "off":
		return ""
	case "":
	default:
		return v
	}
	config := getenv("XDG_CONFIG_HOME")
	if config == "" {
		config = filepath.Join(getenv("HOME"), ".config")
	}
	return filepath.Join(config, "gasho", "web.env")
}

// LoadEnvFile reads web.env into the environment; a value set already (in the shell) wins. One that is there but cannot
// be read is said on standard error. Called first, before anything reads the environment.
func LoadEnvFile() {
	file := EnvFile(os.Getenv)
	if file == "" {
		return
	}
	ReadEnvFile(file, func(name, value string) {
		if _, set := os.LookupEnv(name); !set {
			_ = os.Setenv(name, value)
		}
	}, func(said string) { fmt.Fprintln(os.Stderr, said) })
}

// ReadEnvFile reads the env file `file`, giving each name and value to set; what cannot be read is given to say, but
// for a file that is not there (or may not be read).
func ReadEnvFile(file string, set func(name, value string), say func(string)) {
	data, err := os.ReadFile(file)
	switch {
	case err == nil:
	case errors.Is(err, fs.ErrNotExist), errors.Is(err, fs.ErrPermission):
		return
	case errors.Is(err, syscall.EISDIR):
		say(fmt.Sprintf("could not read %s: it is a folder", file))
		return
	default:
		say(fmt.Sprintf("could not read %s: %v", file, err))
		return
	}
	for _, kv := range ParseEnv(strings.ToValidUTF8(string(data), "�")) {
		set(kv[0], kv[1])
	}
}

// ParseEnv reads the names and values of an env file as gasho-hub reads hub.env (and Node.js's process.loadEnvFile):
// NAME=value per line, `export` before it, # comments, and values in single, double or back quotes; a double-quoted
// value may span lines and take \n.
func ParseEnv(text string) [][2]string {
	var out [][2]string
	rest := text
	for rest != "" {
		line, after, _ := strings.Cut(rest, "\n")
		rest = after
		line = strings.TrimSpace(line)
		line = strings.TrimPrefix(line, "export ")
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		if key == "" {
			continue
		}
		value = strings.TrimLeftFunc(value, unicode.IsSpace)
		if value != "" && strings.ContainsRune("\"'`", rune(value[0])) {
			q := value[:1]
			body := value[1:]
			unquote := func(v string) string {
				if q == `"` {
					return strings.ReplaceAll(v, `\n`, "\n")
				}
				return v
			}
			if end := strings.Index(body, q); end >= 0 {
				out = append(out, [2]string{key, unquote(body[:end])})
				continue
			}
			// Its end is on a later line.
			joined := body + "\n" + rest
			if end := strings.Index(joined, q); end >= 0 {
				out = append(out, [2]string{key, unquote(joined[:end])})
				_, rest, _ = strings.Cut(joined[end+1:], "\n")
				continue
			}
		}
		value, _, _ = strings.Cut(value, "#")
		out = append(out, [2]string{key, strings.TrimSpace(value)})
	}
	return out
}
