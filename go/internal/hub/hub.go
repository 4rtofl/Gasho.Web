// Package hub is what gasho-web asks of gasho-hub, the Gasho server: whether a browser is registered (its cookie, as
// the browser sent it to gasho-web, passed to gasho-hub's /api/me), and the protocol gasho-hub speaks (/api/health),
// which a version of gasho-web's screen needs at least (4rtofl/Gasho.Epic#4).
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

// Protocol is the protocol gasho-hub at base speaks: its /api/health's protocol, or NoProtocol when it says none.
func Protocol(ctx context.Context, base string) (int, error) {
	status, body, err := get(ctx, strings.TrimRight(base, "/")+"/api/health", "")
	if err != nil {
		return 0, err
	}
	if status != http.StatusOK {
		return 0, &Unreachable{fmt.Errorf("/api/health が HTTP %d でした", status)}
	}
	var health struct {
		Protocol *float64 `json:"protocol"`
	}
	if err := json.Unmarshal(body, &health); err != nil {
		return 0, &Unreachable{fmt.Errorf("/api/health が JSON ではありません：%v", err)}
	}
	if health.Protocol == nil {
		return NoProtocol, nil
	}
	p := *health.Protocol
	if p != float64(int(p)) || p < 0 {
		return 0, &Unreachable{fmt.Errorf("/api/health の protocol が整数ではありません：%v", p)}
	}
	return int(p), nil
}
