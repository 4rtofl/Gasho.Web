// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package serve

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/hub"
	"github.com/4rtofl/Gasho.Web/go/internal/release"
)

type fakeUpdater struct {
	info      map[string]any
	latest    release.Manifest
	latestOK  bool
	latestErr string
	started   []string
	protocols []int
	// channels are the channels Latest was asked on.
	channels []string
}

func (f *fakeUpdater) Info() map[string]any {
	out := map[string]any{"version": "0.1.0", "canUpdate": true}
	for k, v := range f.info {
		out[k] = v
	}
	return out
}

func (f *fakeUpdater) Latest(_ context.Context, channel string) (release.Manifest, bool, string) {
	f.channels = append(f.channels, channel)
	return f.latest, f.latestOK, f.latestErr
}

func (f *fakeUpdater) Start(_ context.Context, version string, hubProtocol int) map[string]any {
	f.started = append(f.started, version)
	f.protocols = append(f.protocols, hubProtocol)
	return map[string]any{"ok": true}
}

// fakeHub is gasho-hub that knows the browser with the cookie gasho_device=good (or answers err), and speaks protocol
// on Beta.
func fakeHub(err error, protocol int) Hub {
	return channelHub(err, protocol, hub.Beta)
}

// channelHub is fakeHub on the release channel.
func channelHub(err error, protocol int, channel string) Hub {
	return Hub{
		Registered: func(_ context.Context, base, cookie string) error {
			if err != nil {
				return err
			}
			if cookie != "gasho_device=good" {
				return hub.ErrNotRegistered
			}
			return nil
		},
		Health: func(context.Context, string) (hub.Health, error) {
			return hub.Health{Protocol: protocol, Channel: channel}, nil
		},
	}
}

func ask(h http.Handler, method, body string, header ...string) (*httptest.ResponseRecorder, map[string]any) {
	r := httptest.NewRequest(method, UpdatePath, strings.NewReader(body))
	r.Host = "gasho.local:7740"
	for i := 0; i+1 < len(header); i += 2 {
		r.Header.Set(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	var v map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &v)
	return w, v
}

func TestTheUpdateIsForRegisteredBrowsersOnly(t *testing.T) {
	u := &fakeUpdater{}
	h := Handler(config.Config{WebDist: t.TempDir()}, u, fakeHub(nil, 1))
	if w, v := ask(h, "GET", ""); w.Code != http.StatusUnauthorized || v["error"] != "this browser is not registered" {
		t.Errorf("no cookie: %d %v", w.Code, v)
	}
	if w, _ := ask(h, "POST", `{"version":"0.2.0"}`, "Cookie", "gasho_device=bad", "Content-Type", "application/json"); w.Code != http.StatusUnauthorized || len(u.started) != 0 {
		t.Errorf("bad cookie: %d %v", w.Code, u.started)
	}
	down := Handler(config.Config{WebDist: t.TempDir()}, u, fakeHub(&hub.Unreachable{Err: context.DeadlineExceeded}, 1))
	if w, v := ask(down, "GET", "", "Cookie", "gasho_device=good"); w.Code != http.StatusBadGateway || !strings.Contains(v["error"].(string), "Gasho サーバーに届きませんでした") {
		t.Errorf("gasho-hub down: %d %v", w.Code, v)
	}
	if w, _ := ask(h, "DELETE", "", "Cookie", "gasho_device=good"); w.Code != http.StatusMethodNotAllowed {
		t.Errorf("DELETE: %d", w.Code)
	}
}

func TestTheUpdateSaysTheLatestVersionAndWhetherTheGashoServerIsNewEnough(t *testing.T) {
	u := &fakeUpdater{latest: release.Manifest{Version: "0.2.0", HubProtocol: 2}, latestOK: true}
	h := Handler(config.Config{WebDist: t.TempDir()}, u, fakeHub(nil, 1))
	w, v := ask(h, "GET", "", "Cookie", "gasho_device=good")
	if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %v", w.Code, v)
	}
	latest, _ := v["latest"].(map[string]any)
	if v["hubProtocol"] != float64(1) || latest["version"] != "0.2.0" || latest["hubProtocol"] != float64(2) || !strings.HasPrefix(v["blocked"].(string), "Gasho サーバーを先に上げてください。") {
		t.Errorf("%v", v)
	}
	newer := Handler(config.Config{WebDist: t.TempDir()}, u, fakeHub(nil, 2))
	if _, v := ask(newer, "GET", "", "Cookie", "gasho_device=good"); v["blocked"] != nil {
		t.Errorf("blocked with a new enough Gasho server: %v", v)
	}
	none := Handler(config.Config{WebDist: t.TempDir()}, &fakeUpdater{latestErr: "x"}, fakeHub(nil, 1))
	if _, v := ask(none, "GET", "", "Cookie", "gasho_device=good"); v["latest"] != nil || v["latestError"] != "x" {
		t.Errorf("no latest: %v", v)
	}
	cannot := Handler(config.Config{WebDist: t.TempDir()}, &fakeUpdater{info: map[string]any{"canUpdate": false, "reason": "r"}, latestOK: true}, fakeHub(nil, 1))
	if _, v := ask(cannot, "GET", "", "Cookie", "gasho_device=good"); v["latest"] != nil || v["reason"] != "r" {
		t.Errorf("cannot update: %v", v)
	}
}

func TestTheLatestVersionIsOfTheChannelOfGashoHub(t *testing.T) {
	// Beta, as before: the latest release, and the channel said.
	u := &fakeUpdater{latest: release.Manifest{Version: "0.2.0"}, latestOK: true}
	beta := Handler(config.Config{WebDist: t.TempDir()}, u, fakeHub(nil, 1))
	if _, v := ask(beta, "GET", "", "Cookie", "gasho_device=good"); v["channel"] != "beta" || v["latest"].(map[string]any)["version"] != "0.2.0" || v["ahead"] != nil {
		t.Errorf("beta: %v", v)
	}
	if len(u.channels) != 1 || u.channels[0] != hub.Beta {
		t.Errorf("asked on %v", u.channels)
	}

	// Stable, newer than the running version (0.1.0): an update, as on Beta.
	u = &fakeUpdater{latest: release.Manifest{Version: "0.2.0", HubProtocol: 2}, latestOK: true}
	stable := Handler(config.Config{WebDist: t.TempDir()}, u, channelHub(nil, 1, hub.Stable))
	if _, v := ask(stable, "GET", "", "Cookie", "gasho_device=good"); v["channel"] != "stable" || v["latest"].(map[string]any)["version"] != "0.2.0" || v["ahead"] != nil || v["blocked"] == nil {
		t.Errorf("stable newer: %v", v)
	}
	if len(u.channels) != 1 || u.channels[0] != hub.Stable {
		t.Errorf("asked on %v", u.channels)
	}

	// Stable, older than the running version: said as Stable's version, the running one ahead of it, and not blocked
	// (it is no update, whatever it needs of gasho-hub).
	for _, older := range []string{"0.0.9", "0.0.10"} {
		u = &fakeUpdater{info: map[string]any{"version": "0.1.0"}, latest: release.Manifest{Version: older, HubProtocol: 9}, latestOK: true}
		stable = Handler(config.Config{WebDist: t.TempDir()}, u, channelHub(nil, 1, hub.Stable))
		if _, v := ask(stable, "GET", "", "Cookie", "gasho_device=good"); v["latest"].(map[string]any)["version"] != older || v["ahead"] != true || v["blocked"] != nil {
			t.Errorf("stable older %s: %v", older, v)
		}
	}

	// Stable, the same version: not ahead.
	u = &fakeUpdater{latest: release.Manifest{Version: "0.1.0"}, latestOK: true}
	stable = Handler(config.Config{WebDist: t.TempDir()}, u, channelHub(nil, 1, hub.Stable))
	if _, v := ask(stable, "GET", "", "Cookie", "gasho_device=good"); v["ahead"] != nil || v["blocked"] != nil {
		t.Errorf("stable same: %v", v)
	}

	// Beta, older (a version gone back to by hand): not ahead, which is Stable's only.
	u = &fakeUpdater{latest: release.Manifest{Version: "0.0.9"}, latestOK: true}
	beta = Handler(config.Config{WebDist: t.TempDir()}, u, fakeHub(nil, 1))
	if _, v := ask(beta, "GET", "", "Cookie", "gasho_device=good"); v["ahead"] != nil {
		t.Errorf("beta older: %v", v)
	}

	// /api/health not read: neither the channel nor a latest version of another channel.
	u = &fakeUpdater{latest: release.Manifest{Version: "0.2.0"}, latestOK: true}
	unknown := Handler(config.Config{WebDist: t.TempDir()}, u, Hub{
		Registered: func(context.Context, string, string) error { return nil },
		Health: func(context.Context, string) (hub.Health, error) {
			return hub.Health{}, &hub.Unreachable{Err: context.DeadlineExceeded}
		},
	})
	if _, v := ask(unknown, "GET", "", "Cookie", "gasho_device=good"); v["channel"] != nil || v["latest"] != nil || !strings.Contains(v["latestError"].(string), "Gasho サーバーに届きませんでした") {
		t.Errorf("health unknown: %v", v)
	}
	if len(u.channels) != 0 {
		t.Errorf("asked on %v", u.channels)
	}
}

func TestAStableVersionOlderThanTheRunningOneCanStillBeGoneBackToByHand(t *testing.T) {
	u := &fakeUpdater{latest: release.Manifest{Version: "0.0.9"}, latestOK: true}
	h := Handler(config.Config{WebDist: t.TempDir()}, u, channelHub(nil, 1, hub.Stable))
	w, v := ask(h, "POST", `{"version":"0.0.9"}`, "Cookie", "gasho_device=good", "Content-Type", "application/json")
	if w.Code != 200 || v["ok"] != true || len(u.started) != 1 || u.started[0] != "0.0.9" {
		t.Errorf("%d %v %v", w.Code, v, u.started)
	}
}

func TestAnUpdateIsAskedWithJSONFromTheSameOrigin(t *testing.T) {
	u := &fakeUpdater{}
	h := Handler(config.Config{WebDist: t.TempDir()}, u, fakeHub(nil, 3))
	good := []string{"Cookie", "gasho_device=good", "Content-Type", "application/json"}
	if w, _ := ask(h, "POST", `{"version":"0.2.0"}`, append(good, "Origin", "http://evil.example")...); w.Code != http.StatusForbidden {
		t.Errorf("another origin: %d", w.Code)
	}
	if w, _ := ask(h, "POST", `version=0.2.0`, "Cookie", "gasho_device=good", "Content-Type", "application/x-www-form-urlencoded"); w.Code != http.StatusUnsupportedMediaType {
		t.Errorf("a form: %d", w.Code)
	}
	if w, _ := ask(h, "POST", `{`, good...); w.Code != http.StatusBadRequest {
		t.Errorf("bad JSON: %d", w.Code)
	}
	w, v := ask(h, "POST", `{"version":"0.2.0"}`, append(good, "Origin", "http://gasho.local:7740")...)
	if w.Code != 200 || v["ok"] != true || len(u.started) != 1 || u.started[0] != "0.2.0" || u.protocols[0] != 3 {
		t.Errorf("%d %v %v %v", w.Code, v, u.started, u.protocols)
	}
}
