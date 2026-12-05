package hub

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestTheCookieOfTheBrowserIsCheckedByGashoHub(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Header.Get("Cookie") {
		case "gasho_device=good":
			_, _ = w.Write([]byte(`{"id":"d","current":true}`))
		case "gasho_device=odd":
			w.WriteHeader(http.StatusInternalServerError)
		default:
			w.WriteHeader(http.StatusUnauthorized)
		}
	}))
	defer srv.Close()
	ctx := context.Background()
	if err := Registered(ctx, srv.URL+"/", "gasho_device=good"); err != nil {
		t.Error(err)
	}
	for _, c := range []string{"", "gasho_device=bad"} {
		if err := Registered(ctx, srv.URL, c); !errors.Is(err, ErrNotRegistered) {
			t.Errorf("%q: %v", c, err)
		}
	}
	var unreachable *Unreachable
	if err := Registered(ctx, srv.URL, "gasho_device=odd"); !errors.As(err, &unreachable) {
		t.Errorf("500: %v", err)
	}
	srv.Close()
	if err := Registered(ctx, srv.URL, "gasho_device=good"); !errors.As(err, &unreachable) {
		t.Errorf("closed: %v", err)
	}
}

func TestTheProtocolOfGashoHubAndOneThatSaysNone(t *testing.T) {
	answer := `{"ok":true,"version":"1.1.0","protocol":2}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/health" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(answer))
	}))
	defer srv.Close()
	ctx := context.Background()
	if p, err := Protocol(ctx, srv.URL); p != 2 || err != nil {
		t.Error(p, err)
	}
	answer = `{"ok":true,"version":"1.0.2"}`
	if p, err := Protocol(ctx, srv.URL); p != NoProtocol || err != nil {
		t.Error(p, err)
	}
	for _, bad := range []string{`<html>`, `{"protocol":1.5}`, `{"protocol":-1}`} {
		answer = bad
		if _, err := Protocol(ctx, srv.URL); err == nil {
			t.Errorf("%s", bad)
		}
	}
}
