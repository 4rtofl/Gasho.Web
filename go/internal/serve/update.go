package serve

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/hub"
	"github.com/4rtofl/Gasho.Web/go/internal/release"
	"github.com/4rtofl/Gasho.Web/go/internal/selfupdate"
	"github.com/4rtofl/Gasho.Web/go/internal/weblog"
)

// UpdatePath is where the screen updates gasho-web: GET says the update (WebUpdateInfo, the form of gasho-hub's
// HubUpdateInfo), POST {"version"} begins one (or goes back to an installed version) and answers a CommandResult. Its
// form stays the same across versions (4rtofl/Gasho.Epic#4).
const UpdatePath = "/web/update"

// Updater is the update of gasho-web, as /web/update reaches it (*selfupdate.Updater).
type Updater interface {
	Info() map[string]any
	Latest(ctx context.Context) (release.Manifest, bool, string)
	Start(ctx context.Context, version string, hubProtocol int) map[string]any
}

// Hub is what /web/update asks of gasho-hub (package hub).
type Hub struct {
	Registered func(ctx context.Context, base, cookie string) error
	Protocol   func(ctx context.Context, base string) (int, error)
}

// TheHub is gasho-hub as it is.
var TheHub = Hub{Registered: hub.Registered, Protocol: hub.Protocol}

// update answers /web/update, to a browser registered with gasho-hub (its cookie, passed to gasho-hub's /api/me).
func update(cfg config.Config, u Updater, h Hub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodPost {
			w.Header().Set("Allow", "GET, POST")
			JSON(w, http.StatusMethodNotAllowed, errorBody{"method not allowed"})
			return
		}
		if r.Method == http.MethodPost {
			// From the screen gasho-web serves only: JSON (which a form of another site cannot send), of the same origin.
			if origin := r.Header.Get("Origin"); origin != "" && !sameHost(origin, r.Host) {
				JSON(w, http.StatusForbidden, errorBody{"cross-origin request"})
				return
			}
			if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
				JSON(w, http.StatusUnsupportedMediaType, errorBody{"send application/json"})
				return
			}
		}
		base := config.HubURLFor(cfg.HubURL, r.Host)
		switch err := h.Registered(r.Context(), base, r.Header.Get("Cookie")); {
		case errors.Is(err, hub.ErrNotRegistered):
			JSON(w, http.StatusUnauthorized, errorBody{hub.ErrNotRegistered.Error()})
			return
		case err != nil:
			JSON(w, http.StatusBadGateway, errorBody{err.Error()})
			return
		}
		protocol, protocolErr := h.Protocol(r.Context(), base)
		if r.Method == http.MethodPost {
			var body struct {
				Version string `json:"version"`
			}
			if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
				JSON(w, http.StatusBadRequest, errorBody{"bad request"})
				return
			}
			if protocolErr != nil {
				JSON(w, http.StatusOK, map[string]any{"ok": false, "error": protocolErr.Error()})
				return
			}
			result := u.Start(r.Context(), body.Version, protocol)
			if result["ok"] == true {
				weblog.Logf("update to %s asked from %s", body.Version, r.RemoteAddr)
			}
			JSON(w, http.StatusOK, result)
			return
		}
		info := u.Info()
		if protocolErr == nil {
			info["hubProtocol"] = protocol
		}
		if info["canUpdate"] == true {
			latest, ok, why := u.Latest(r.Context())
			if why != "" {
				info["latestError"] = why
			}
			if ok {
				info["latest"] = map[string]any{"version": latest.Version, "hubProtocol": latest.HubProtocol}
				if protocolErr == nil && latest.Version != info["version"] {
					if blocked := selfupdate.TooOld(latest.Version, latest.HubProtocol, protocol); blocked != "" {
						info["blocked"] = blocked
					}
				}
			}
		}
		JSON(w, http.StatusOK, info)
	}
}

type errorBody struct {
	Error string `json:"error"`
}

// sameHost says whether origin (scheme://host[:port]) is of host (a request's Host).
func sameHost(origin, host string) bool {
	_, rest, ok := strings.Cut(origin, "://")
	return ok && strings.EqualFold(rest, host)
}
