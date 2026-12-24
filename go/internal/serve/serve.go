// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package serve is gasho-web's `start`: it listens on GASHO_WEB_PORT and serves, to the networks GASHO_ALLOW_NETS
// allows,
//
//	/web/config.json        where the screen connects (the Gasho server, gasho-hub), the version of gasho-web, and
//	                        whether it runs on the staging of a pull request (GASHO_STAGING)
//	/.well-known/gasho-hub  where the Gasho server is, for gasho-daemon, Mobile and GPUI that knew gasho-hub on this
//	                        port (4rtofl/Gasho.Epic#4)
//	/api/, /ws, /plugins/,  404 with where the Gasho server is: they are gasho-hub's, and the screen asks gasho-hub
//	/plugin-assets/,        for them itself
//	/media/
//	/web/update             the update of gasho-web from the screen (update.go)
//	/web/...                gasho-web's own; 404 for one it does not have
//	anything else           the files of the screen; index.html for a path that is no file (package files)
package serve

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/files"
	"github.com/4rtofl/Gasho.Web/go/internal/netallow"
	"github.com/4rtofl/Gasho.Web/go/internal/port"
	"github.com/4rtofl/Gasho.Web/go/internal/selfupdate"
	"github.com/4rtofl/Gasho.Web/go/internal/version"
	"github.com/4rtofl/Gasho.Web/go/internal/weblog"
)

const (
	// ConfigPath is what the screen reads first: where it connects.
	ConfigPath = "/web/config.json"
	// WellKnownPath tells gasho-daemon, Mobile and GPUI where the Gasho server moved.
	WellKnownPath = "/.well-known/gasho-hub"
	// NotHub is the error of a path of gasho-hub's asked of gasho-web.
	NotHub = "this is gasho-web"
	// shutdownTimeout is how long a stop waits for the requests under way.
	shutdownTimeout = 10 * time.Second
)

// ErrPortInUse is the error of a port another program listens on (the version being replaced, still running; or
// gasho-hub before it moved off the port).
var ErrPortInUse = port.ErrInUse

// Handler is everything gasho-web answers, but for who may connect (Allow).
func Handler(cfg config.Config, u Updater, h Hub) http.Handler {
	screen := &files.Files{Dir: cfg.WebDist}
	updates := update(cfg, u, h)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hub := config.HubURLFor(cfg.HubURL, r.Host)
		path := r.URL.Path
		switch {
		case path == ConfigPath:
			if !readOnly(w, r) {
				return
			}
			JSON(w, http.StatusOK, WebConfig{Hub: hub, Version: version.Version, Staging: StagingOf(cfg)})
		case path == WellKnownPath:
			if !readOnly(w, r) {
				return
			}
			JSON(w, http.StatusOK, struct {
				Hub string `json:"hub"`
			}{hub})
		case HubPath(path):
			JSON(w, http.StatusNotFound, struct {
				Error string `json:"error"`
				Hub   string `json:"hub"`
			}{NotHub, hub})
		case path == UpdatePath:
			updates(w, r)
		case path == "/web" || strings.HasPrefix(path, "/web/"):
			JSON(w, http.StatusNotFound, struct {
				Error string `json:"error"`
			}{"not found"})
		default:
			if !readOnly(w, r) {
				return
			}
			screen.ServeHTTP(w, r)
		}
	})
}

// WebConfig is what /web/config.json holds (apps/web/src/lib/hub-url.ts reads it).
type WebConfig struct {
	Hub     string `json:"hub"`
	Version string `json:"version"`
	// Staging is there only on the staging of a pull request (GASHO_STAGING=1).
	Staging *Staging `json:"staging,omitempty"`
}

// Staging tells the screen it runs on the staging of a pull request: it does not connect again by itself, and shows the
// number of the pull request.
type Staging struct {
	// PR is GASHO_STAGING_PR; absent when it is not set.
	PR string `json:"pr,omitempty"`
}

// StagingOf is what /web/config.json says of the staging: nil when it is none.
func StagingOf(cfg config.Config) *Staging {
	if !cfg.Staging {
		return nil
	}
	return &Staging{PR: cfg.StagingPR}
}

// HubPath says whether path is one of gasho-hub's: /api/, the WebSocket relay (/ws), the installed plugins' files, the
// pictures of their views and the media of sessions.
func HubPath(path string) bool {
	for _, p := range []string{"/api", "/ws", "/plugins", "/plugin-assets", "/media"} {
		if path == p || strings.HasPrefix(path, p+"/") {
			return true
		}
	}
	return false
}

// readOnly answers 405 to a request that is neither GET nor HEAD, and says whether it may go on.
func readOnly(w http.ResponseWriter, r *http.Request) bool {
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		return true
	}
	w.Header().Set("Allow", "GET, HEAD")
	files.Text(w, http.StatusMethodNotAllowed, "method not allowed")
	return false
}

// JSON answers with value as JSON, never kept by the browser: what it says changes with the settings and the version.
func JSON(w http.ResponseWriter, status int, value any) {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(value); err != nil {
		weblog.Logf("cannot write JSON: %v", err)
		files.Text(w, http.StatusInternalServerError, "internal error")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_, _ = w.Write(b.Bytes())
}

// Allow answers 403 "forbidden" to an address that GASHO_ALLOW_NETS does not allow, before anything else sees the
// request, as gasho-hub does.
func Allow(list *netallow.AllowList, next http.Handler) http.Handler {
	var logged sync.Map
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		peer, ok := peerAddr(r.RemoteAddr)
		if !ok || !list.Allows(peer) {
			address := "unknown"
			if ok {
				address = netallow.Normalize(peer).String()
			}
			if _, seen := logged.LoadOrStore(address, true); !seen {
				weblog.Logf("refused a connection from %s (not in GASHO_ALLOW_NETS)", address)
			}
			files.Text(w, http.StatusForbidden, "forbidden")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func peerAddr(remote string) (netip.Addr, bool) {
	host, _, err := net.SplitHostPort(remote)
	if err != nil {
		return netip.Addr{}, false
	}
	addr, err := netip.ParseAddr(host)
	return addr, err == nil
}

// Bind listens on host:p; ErrPortInUse when another program has it (package port).
func Bind(host string, p int) (net.Listener, error) {
	l, err := port.Listen(host, p)
	if errors.Is(err, ErrPortInUse) {
		return nil, fmt.Errorf("%w (another gasho-web, or gasho-hub that has not moved to %d yet?)", err, config.HubPort)
	}
	return l, err
}

// Start serves until ctx ends, then waits a while for the requests under way. A version on trial (started by an
// update) is confirmed once it has been up for a while and answers; when it fails to start, why is kept for the
// version before (package selfupdate).
func Start(ctx context.Context, cfg config.Config, u *selfupdate.Updater) error {
	u.Load()
	err := serve(ctx, cfg, u)
	switch {
	// Another program on the port (the version being replaced, still running) is not a failure of this version: the
	// service tries again.
	case err == nil, errors.Is(err, ErrPortInUse):
		u.StoppedOnTrial()
	default:
		u.RecordFailure(err.Error())
	}
	return err
}

// failOnStart: for the checks of the trial (scripts/check-update.sh), the version named in GASHO_WEB_FAIL_ON_START fails
// as it starts, so that it goes back to the one before.
func failOnStart() error {
	if os.Getenv("GASHO_WEB_FAIL_ON_START") == version.Version {
		return fmt.Errorf("GASHO_WEB_FAIL_ON_START=%s: stopped as told", version.Version)
	}
	return nil
}

// selfCheck is how a version on trial checks itself before it is confirmed: it answers on its port (any HTTP answer
// counts: GASHO_ALLOW_NETS may refuse the loopback), and its screen is there.
func selfCheck(cfg config.Config) error {
	host := cfg.Host
	switch host {
	case "0.0.0.0", "":
		host = "127.0.0.1"
	case "::":
		host = "::1"
	}
	client := &http.Client{Timeout: 10 * time.Second}
	res, err := client.Get("http://" + net.JoinHostPort(host, strconv.Itoa(cfg.Port)) + ConfigPath)
	if err != nil {
		return fmt.Errorf("%s に答えませんでした：%v", ConfigPath, err)
	}
	res.Body.Close()
	index := filepath.Join(cfg.WebDist, "index.html")
	if st, err := os.Stat(index); err != nil || !st.Mode().IsRegular() {
		return fmt.Errorf("画面（%s）がありません。", index)
	}
	return nil
}

func serve(ctx context.Context, cfg config.Config, u *selfupdate.Updater) error {
	if err := failOnStart(); err != nil {
		return err
	}
	allowNets := netallow.ParseNets(cfg.AllowNets)
	allow, err := netallow.New(allowNets)
	if err != nil {
		return err
	}
	listener, err := Bind(cfg.Host, cfg.Port)
	if err != nil {
		return err
	}
	defer listener.Close()
	server := &http.Server{
		Handler:           Allow(allow, Handler(cfg, u, TheHub)),
		ReadHeaderTimeout: 10 * time.Second,
	}
	hubURL := cfg.HubURL
	if hubURL == "" {
		hubURL = fmt.Sprintf("the host name the screen is opened with, port %d", config.HubPort)
	}
	weblog.Logf("gasho-web %s listening on %s (screen: %s; Gasho server: %s)", version.Version, listener.Addr(), cfg.WebDist, hubURL)
	weblog.Logf("allowed networks: %s", strings.Join(allowNets, ", "))
	if u.OnTrial() {
		// Confirmed once up for a while and answering; else it ends, and its next start goes back.
		trialMs := selfupdate.TrialMsFromEnv()
		weblog.Logf("on trial: confirmed in %d s if all is well", trialMs/1000)
		trial := time.AfterFunc(time.Duration(trialMs)*time.Millisecond, func() {
			if err := selfCheck(cfg); err != nil {
				weblog.Logf("stopped: %v", err)
				u.RecordFailure(err.Error())
				os.Exit(1)
			}
			u.Confirm()
		})
		defer trial.Stop()
	} else {
		u.Prune()
	}
	served := make(chan error, 1)
	go func() { served <- server.Serve(listener) }()
	select {
	case err := <-served:
		return err
	case <-ctx.Done():
	}
	stopCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := server.Shutdown(stopCtx); err != nil && !errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	return nil
}
