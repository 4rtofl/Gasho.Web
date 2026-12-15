// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package hub is what gasho-web asks of gasho-hub, the Gasho server: whether a browser is registered (its cookie, as
// the browser sent it to gasho-web, passed to gasho-hub's /api/me), the protocol gasho-hub speaks (/api/health), which
// a version of gasho-web's screen needs at least (4rtofl/Gasho.Epic#4), and its release channel (/api/health too,
// 4rtofl/Gasho.Epic#261), which says where gasho-web's latest version is looked up.
package hub

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/4rtofl/Gasho.Web/go/internal/version"
)

const (
	timeout = 10 * time.Second
	// bodyLimit: what gasho-hub answers here is a few hundred bytes.
	bodyLimit = 64 * 1024
	// NoProtocol is the protocol of a gasho-hub whose /api/health does not say one (1.0.2 and the TypeScript one): 1, as
	// the screen takes it (4rtofl/Gasho.Web#9).
	NoProtocol = 1
	// Beta and Stable are the release channels (4rtofl/Gasho.Hub docs/release-channel.md). A gasho-hub whose /api/health
	// says none, or one gasho-web does not know, is on Beta.
	Beta   = "beta"
	Stable = "stable"
)

// ErrNotRegistered is the answer for a browser gasho-hub does not know (401).
var ErrNotRegistered = errors.New("this browser is not registered")

// Unreachable is the error of a gasho-hub that did not answer as it should.
type Unreachable struct{ Err error }

func (e *Unreachable) Error() string {
	return "Gasho サーバーに届きませんでした：" + e.Err.Error()
}
func (e *Unreachable) Unwrap() error { return e.Err }

var client = &http.Client{
	Timeout: timeout,
	// An answer is gasho-hub's own: a redirect is no answer.
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func get(ctx context.Context, url, cookie string) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return 0, nil, &Unreachable{err}
	}
	req.Header.Set("User-Agent", "gasho-web/"+version.Version)
	req.Header.Set("Accept", "application/json")
	if cookie != "" {
		req.Header.Set("Cookie", cookie)
	}
	res, err := client.Do(req)
	if err != nil {
		return 0, nil, &Unreachable{err}
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, bodyLimit))
	if err != nil {
		return 0, nil, &Unreachable{err}
	}
	return res.StatusCode, body, nil
}

// Registered checks that the browser whose Cookie header is cookie is registered with gasho-hub at base: nil, or
// ErrNotRegistered, or why gasho-hub could not tell (Unreachable).
func Registered(ctx context.Context, base, cookie string) error {
	if strings.TrimSpace(cookie) == "" {
		return ErrNotRegistered
	}
	status, _, err := get(ctx, strings.TrimRight(base, "/")+"/api/me", cookie)
	switch {
	case err != nil:
		return err
	case status == http.StatusOK:
		return nil
	case status == http.StatusUnauthorized:
		return ErrNotRegistered
	}
	return &Unreachable{fmt.Errorf("/api/me が HTTP %d でした", status)}
}

// Health is what gasho-hub's /api/health says to gasho-web.
type Health struct {
	// Protocol is the protocol it speaks, NoProtocol when it says none.
	Protocol int
	// Channel is its release channel: Beta or Stable (Beta when it says none, or one not known).
	Channel string
}

// HealthOf is what gasho-hub at base says of itself (/api/health, which needs no login).
func HealthOf(ctx context.Context, base string) (Health, error) {
	status, body, err := get(ctx, strings.TrimRight(base, "/")+"/api/health", "")
	if err != nil {
		return Health{}, err
	}
	if status != http.StatusOK {
		return Health{}, &Unreachable{fmt.Errorf("/api/health が HTTP %d でした", status)}
	}
	var health struct {
		Protocol *float64 `json:"protocol"`
		Channel  any      `json:"channel"`
	}
	if err := json.Unmarshal(body, &health); err != nil {
		return Health{}, &Unreachable{fmt.Errorf("/api/health が JSON ではありません：%v", err)}
	}
	h := Health{Protocol: NoProtocol, Channel: Beta}
	if health.Channel == Stable {
		h.Channel = Stable
	}
	if health.Protocol != nil {
		p := *health.Protocol
		if p != float64(int(p)) || p < 0 {
			return Health{}, &Unreachable{fmt.Errorf("/api/health の protocol が整数ではありません：%v", p)}
		}
		h.Protocol = int(p)
	}
	return h, nil
}

// Protocol is the protocol gasho-hub at base speaks: its /api/health's protocol, or NoProtocol when it says none.
func Protocol(ctx context.Context, base string) (int, error) {
	h, err := HealthOf(ctx, base)
	return h.Protocol, err
}
