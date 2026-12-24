// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package serve

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/install"
	"github.com/4rtofl/Gasho.Web/go/internal/netallow"
	"github.com/4rtofl/Gasho.Web/go/internal/selfupdate"
	"github.com/4rtofl/Gasho.Web/go/internal/version"
)

func webDist(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>index</html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func handler(cfg config.Config) http.Handler { return Handler(cfg, &fakeUpdater{}, fakeHub(nil, 1)) }

// unmanaged is the update of a gasho-web run from a clone: it cannot be updated.
func unmanaged(t *testing.T) *selfupdate.Updater {
	return selfupdate.New(selfupdate.Options{
		Setup:   selfupdate.Setup{Install: install.Repo("/src/gasho-web"), Layout: install.LayoutIn(t.TempDir())},
		Version: version.Version,
	})
}

func do(h http.Handler, method, target, host string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, target, nil)
	r.Host = host
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func decode(t *testing.T, w *httptest.ResponseRecorder) map[string]string {
	t.Helper()
	var v map[string]string
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatalf("%q: %v", w.Body.String(), err)
	}
	return v
}

func TestTheScreenIsToldWhereTheGashoServerIsAndTheVersion(t *testing.T) {
	h := handler(config.Config{WebDist: webDist(t)})
	w := do(h, "GET", ConfigPath, "gasho.local:7740")
	if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("%d %v", w.Code, w.Header())
	}
	if v := decode(t, w); v["hub"] != "http://gasho.local:7742" || v["version"] != version.Version || len(v) != 2 {
		t.Errorf("%v", v)
	}
	set := handler(config.Config{WebDist: webDist(t), HubURL: "https://hub.example:8443"})
	if v := decode(t, do(set, "GET", ConfigPath, "gasho.local:7740")); v["hub"] != "https://hub.example:8443" {
		t.Errorf("GASHO_HUB_URL: %v", v)
	}
	if w := do(h, "POST", ConfigPath, "gasho.local:7740"); w.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST: %d", w.Code)
	}
}

func TestTheScreenIsToldItRunsOnAStagingOnlyWithGashoStaging(t *testing.T) {
	read := func(cfg config.Config) map[string]any {
		t.Helper()
		var v map[string]any
		w := do(handler(cfg), "GET", ConfigPath, "gasho.local:7740")
		if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
			t.Fatalf("%q: %v", w.Body.String(), err)
		}
		return v
	}
	if v := read(config.Config{WebDist: webDist(t)}); v["staging"] != nil {
		t.Errorf("not a staging: %v", v)
	}
	if v := read(config.Config{WebDist: webDist(t), Staging: true, StagingPR: "204"}); fmt.Sprint(v["staging"]) != "map[pr:204]" {
		t.Errorf("staging: %v", v)
	}
	if v := read(config.Config{WebDist: webDist(t), Staging: true}); fmt.Sprint(v["staging"]) != "map[]" {
		t.Errorf("staging without its number: %v", v)
	}
}

func TestWellKnownSaysWhereTheGashoServerIs(t *testing.T) {
	h := handler(config.Config{WebDist: webDist(t)})
	w := do(h, "GET", WellKnownPath, "[fd00::5]:7740")
	if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || w.Body.String() != "{\"hub\":\"http://[fd00::5]:7742\"}\n" {
		t.Errorf("%d %q", w.Code, w.Body.String())
	}
}

func TestThePathsOfTheGashoServerAreNotTheScreen(t *testing.T) {
	h := handler(config.Config{WebDist: webDist(t)})
	for _, target := range []string{"/api", "/api/health", "/api/me", "/ws", "/ws/x", "/plugins/a/b/c.js", "/media/x", "/plugin-assets/m1/kit/0a", "/web/nothing", "/web"} {
		for _, method := range []string{"GET", "POST"} {
			w := do(h, method, target, "gasho.local:7740")
			if w.Code != http.StatusNotFound || w.Header().Get("Content-Type") != "application/json" {
				t.Errorf("%s %s: %d %q", method, target, w.Code, w.Body.String())
				continue
			}
			v := decode(t, w)
			if strings.HasPrefix(target, "/web") {
				if v["error"] != "not found" {
					t.Errorf("%s: %v", target, v)
				}
			} else if v["error"] != NotHub || v["hub"] != "http://gasho.local:7742" {
				t.Errorf("%s: %v", target, v)
			}
		}
	}
	for _, target := range []string{"/", "/apix", "/websocket", "/sessions/1", "/mediax", "/plugin-assetsx"} {
		if w := do(h, "GET", target, "gasho.local:7740"); w.Code != 200 || w.Body.String() != "<html>index</html>" {
			t.Errorf("%s: %d %q", target, w.Code, w.Body.String())
		}
	}
	if w := do(h, "DELETE", "/", "gasho.local:7740"); w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET, HEAD" {
		t.Errorf("DELETE: %d", w.Code)
	}
}

func TestOnlyTheAllowedNetworksAreServed(t *testing.T) {
	list, err := netallow.New(netallow.ParseNets(""))
	if err != nil {
		t.Fatal(err)
	}
	h := Allow(list, handler(config.Config{WebDist: webDist(t)}))
	for remote, want := range map[string]int{"192.168.1.5:5000": 200, "[::1]:5000": 200, "8.8.8.8:5000": 403, "nonsense": 403} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = remote
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Errorf("%s: %d, want %d", remote, w.Code, want)
		}
	}
}

func freePort(t *testing.T) int {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

func TestStartServesUntilItsContextEndsAndAPortInUseIsSaid(t *testing.T) {
	port := freePort(t)
	cfg := config.Config{Host: "127.0.0.1", Port: port, WebDist: webDist(t)}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- Start(ctx, cfg, unmanaged(t)) }()
	url := "http://127.0.0.1:" + strconv.Itoa(port)
	var res *http.Response
	var err error
	for i := 0; i < 50; i++ {
		if res, err = http.Get(url + ConfigPath); err == nil {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if !strings.Contains(string(body), `"hub":"http://127.0.0.1:7742"`) {
		t.Errorf("%s", body)
	}
	if err := Start(context.Background(), cfg, unmanaged(t)); !errors.Is(err, ErrPortInUse) {
		t.Errorf("second on the port: %v", err)
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Errorf("stop: %v", err)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("did not stop")
	}
	bad := cfg
	bad.AllowNets = "nope"
	if err := Start(context.Background(), bad, unmanaged(t)); err == nil || !strings.Contains(err.Error(), "GASHO_ALLOW_NETS") {
		t.Errorf("bad GASHO_ALLOW_NETS: %v", err)
	}
}
