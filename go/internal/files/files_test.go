package files

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func screen(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for name, body := range map[string]string{
		"index.html":       "<html>index</html>",
		"sw.js":            "sw",
		"build.json":       `{"build":"x"}`,
		"assets/app-1.js":  "app",
		"assets/app-1.css": "css",
		"docs/index.html":  "nested",
	} {
		file := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func get(h http.Handler, target string, header ...string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("GET", target, nil)
	for i := 0; i+1 < len(header); i += 2 {
		r.Header.Set(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestTheFilesOfTheScreenAndIndexHtmlForAnyOtherPath(t *testing.T) {
	f := &Files{Dir: screen(t)}
	for target, want := range map[string]struct{ body, typ, cache string }{
		"/":                  {"<html>index</html>", "text/html; charset=utf-8", "no-cache"},
		"/sessions/abc":      {"<html>index</html>", "text/html; charset=utf-8", "no-cache"},
		"/docs":              {"<html>index</html>", "text/html; charset=utf-8", "no-cache"},
		"/assets/app-1.js":   {"app", "text/javascript; charset=utf-8", "public, max-age=31536000, immutable"},
		"/assets/app-1.css":  {"css", "text/css; charset=utf-8", "public, max-age=31536000, immutable"},
		"/assets/missing.js": {"<html>index</html>", "text/html; charset=utf-8", "no-cache"},
		"/sw.js":             {"sw", "text/javascript; charset=utf-8", "no-store"},
		"/build.json":        {`{"build":"x"}`, "application/json", "no-cache"},
		"/%62uild.json":      {`{"build":"x"}`, "application/json", "no-cache"},
	} {
		w := get(f, target)
		if w.Code != 200 || w.Body.String() != want.body || w.Header().Get("Content-Type") != want.typ || w.Header().Get("Cache-Control") != want.cache {
			t.Errorf("%s: %d %q %q %q", target, w.Code, w.Body.String(), w.Header().Get("Content-Type"), w.Header().Get("Cache-Control"))
		}
	}
}

func TestPathsOutsideTheScreenAndBadEscapesAreRefused(t *testing.T) {
	f := &Files{Dir: filepath.Join(screen(t), "docs")}
	if w := get(f, "/%2e%2e/build.json"); w.Code != http.StatusForbidden {
		t.Errorf("outside: %d %q", w.Code, w.Body.String())
	}
	if w := get(f, "/%ff"); w.Code != http.StatusBadRequest {
		t.Errorf("not UTF-8: %d", w.Code)
	}
}

func TestAPartOfAFileAndAScreenNotBuilt(t *testing.T) {
	f := &Files{Dir: screen(t)}
	if w := get(f, "/build.json", "Range", "bytes=0-3"); w.Code != http.StatusPartialContent || w.Body.String() != `{"bu` {
		t.Errorf("range: %d %q", w.Code, w.Body.String())
	}
	none := &Files{Dir: t.TempDir()}
	if w := get(none, "/"); w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), "not built") {
		t.Errorf("not built: %d %q", w.Code, w.Body.String())
	}
}

func TestTypesOfTheFilesOfTheScreen(t *testing.T) {
	for file, want := range map[string]string{
		"a.html": "text/html; charset=utf-8", "a.mjs": "text/javascript; charset=utf-8", "a.map": "application/json",
		"a.svg": "image/svg+xml", "a.webmanifest": "application/manifest+json", "a.woff2": "font/woff2", "a.bin": "application/octet-stream",
	} {
		if got := MimeOf(file); got != want {
			t.Errorf("%s: %s", file, got)
		}
	}
}
