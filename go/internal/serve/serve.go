// Package serve is gasho-web's `start`: it listens on GASHO_WEB_PORT and serves, to the networks GASHO_ALLOW_NETS
// allows,
//
//	/web/config.json        where the screen connects (the Gasho server, gasho-hub) and the version of gasho-web
//	/.well-known/gasho-hub  where the Gasho server is, for gasho-daemon, Mobile and GPUI that knew gasho-hub on this
//	                        port (4rtofl/Gasho.Epic#4)
//	/api/, /ws, /plugins/,  404 with where the Gasho server is: they are gasho-hub's, and the screen asks gasho-hub
//	/media/                 for them itself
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
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/files"
	"github.com/4rtofl/Gasho.Web/go/internal/netallow"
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
var ErrPortInUse = errors.New("port in use")

// Handler is everything gasho-web answers, but for who may connect (Allow).
func Handler(cfg config.Config) http.Handler {
	screen := &files.Files{Dir: cfg.WebDist}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hub := config.HubURLFor(cfg.HubURL, r.Host)
		path := r.URL.Path
		switch {
		case path == ConfigPath:
			if !readOnly(w, r) {
				return
			}
			JSON(w, http.StatusOK, struct {
				Hub     string `json:"hub"`
				Version string `json:"version"`
			}{hub, version.Version})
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

// HubPath says whether path is one of gasho-hub's: /api/, the WebSocket relay (/ws), the installed plugins' files and
// the media of sessions.
func HubPath(path string) bool {
	for _, p := range []string{"/api", "/ws", "/plugins", "/media"} {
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

// Bind listens on host:port; ErrPortInUse when another program does.
func Bind(host string, port int) (net.Listener, error) {
	l, err := net.Listen("tcp", net.JoinHostPort(host, strconv.Itoa(port)))
	if err != nil {
		if errors.Is(err, syscall.EADDRINUSE) {
			return nil, fmt.Errorf("%w: %s:%d (another gasho-web, or gasho-hub that has not moved to %d yet?)", ErrPortInUse, host, port, config.HubPort)
		}
		return nil, err
	}
	return l, nil
}

// Start serves until ctx ends, then waits a while for the requests under way.
func Start(ctx context.Context, cfg config.Config) error {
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
		Handler:           Allow(allow, Handler(cfg)),
		ReadHeaderTimeout: 10 * time.Second,
	}
	hub := cfg.HubURL
	if hub == "" {
		hub = fmt.Sprintf("the host name the screen is opened with, port %d", config.HubPort)
	}
	weblog.Logf("gasho-web %s listening on %s (screen: %s; Gasho server: %s)", version.Version, listener.Addr(), cfg.WebDist, hub)
	weblog.Logf("allowed networks: %s", strings.Join(allowNets, ", "))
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
