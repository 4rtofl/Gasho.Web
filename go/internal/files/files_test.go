// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

package files

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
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
	return do(h, "GET", target, header...)
}

func do(h http.Handler, method, target string, header ...string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, target, nil)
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

// compressed writes, as the build does, assets/app-1.js.gz (the gzip of app-1.js) and assets/app-1.js.br (bytes that
// stand for its Brotli), and assets/app-1.css.gz only.
func compressed(t *testing.T, dir string) (gz, br []byte) {
	t.Helper()
	var b bytes.Buffer
	z := gzip.NewWriter(&b)
	_, _ = z.Write([]byte("app"))
	_ = z.Close()
	gz, br = b.Bytes(), []byte("brotli of app")
	for name, body := range map[string][]byte{"assets/app-1.js.gz": gz, "assets/app-1.js.br": br, "assets/app-1.css.gz": gz} {
		if err := os.WriteFile(filepath.Join(dir, name), body, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return gz, br
}

func TestJSAndCSSAreSentCompressedToABrowserThatAcceptsIt(t *testing.T) {
	dir := screen(t)
	gz, br := compressed(t, dir)
	f := &Files{Dir: dir}
	bodies := map[string][]byte{"": []byte("app"), "gzip": gz, "br": br}
	for accept, want := range map[string]string{
		"":                   "",
		"gzip":               "gzip",
		"gzip, deflate":      "gzip",
		"gzip, deflate, br":  "br",
		"GZIP":               "gzip",
		"br;q=0, gzip":       "gzip",
		"gzip;q=1, br;q=0.5": "gzip",
		"*":                  "br",
		"*;q=0, gzip":        "gzip",
		"identity":           "",
		"gzip;q=0":           "",
		"deflate":            "",
	} {
		w := get(f, "/assets/app-1.js", "Accept-Encoding", accept)
		h := w.Header()
		if w.Code != 200 || h.Get("Content-Encoding") != want || !bytes.Equal(w.Body.Bytes(), bodies[want]) || h.Get("Content-Length") != strconv.Itoa(len(bodies[want])) {
			t.Errorf("%q: %d %q %q (%s bytes)", accept, w.Code, h.Get("Content-Encoding"), w.Body.Bytes(), h.Get("Content-Length"))
		}
		if h.Get("Vary") != "Accept-Encoding" || h.Get("Content-Type") != "text/javascript; charset=utf-8" || h.Get("Cache-Control") != "public, max-age=31536000, immutable" {
			t.Errorf("%q: Vary %q, Content-Type %q, Cache-Control %q", accept, h.Get("Vary"), h.Get("Content-Type"), h.Get("Cache-Control"))
		}
	}
	if z, err := gzip.NewReader(bytes.NewReader(get(f, "/assets/app-1.js", "Accept-Encoding", "gzip").Body.Bytes())); err != nil {
		t.Error(err)
	} else if b, _ := io.ReadAll(z); string(b) != "app" {
		t.Errorf("gunzipped: %q", b)
	}
	if w := get(f, "/assets/app-1.css", "Accept-Encoding", "gzip, deflate, br"); w.Header().Get("Content-Encoding") != "gzip" || w.Header().Get("Content-Type") != "text/css; charset=utf-8" {
		t.Errorf("css without its Brotli: %q %q", w.Header().Get("Content-Encoding"), w.Header().Get("Content-Type"))
	}
	if w := get(f, "/", "Accept-Encoding", "gzip, br"); w.Body.String() != "<html>index</html>" || w.Header().Get("Content-Encoding") != "" || w.Header().Get("Vary") != "" {
		t.Errorf("index.html: %q %q %q", w.Body.String(), w.Header().Get("Content-Encoding"), w.Header().Get("Vary"))
	}
	if w := do(f, "HEAD", "/assets/app-1.js", "Accept-Encoding", "gzip"); w.Code != 200 || w.Body.Len() != 0 || w.Header().Get("Content-Length") != strconv.Itoa(len(gz)) {
		t.Errorf("HEAD: %d %q %s", w.Code, w.Body.String(), w.Header().Get("Content-Length"))
	}
}

func TestARangeOrAnETagOfACompressedFile(t *testing.T) {
	dir := screen(t)
	compressed(t, dir)
	f := &Files{Dir: dir}
	plain := get(f, "/assets/app-1.js").Header().Get("ETag")
	gzipped := get(f, "/assets/app-1.js", "Accept-Encoding", "gzip").Header().Get("ETag")
	brotli := get(f, "/assets/app-1.js", "Accept-Encoding", "br").Header().Get("ETag")
	if plain == "" || gzipped == "" || brotli == "" || plain == gzipped || plain == brotli || gzipped == brotli {
		t.Fatalf("ETags: %q %q %q", plain, gzipped, brotli)
	}
	if w := get(f, "/assets/app-1.js", "Accept-Encoding", "gzip", "If-None-Match", gzipped); w.Code != http.StatusNotModified || w.Body.Len() != 0 || w.Header().Get("ETag") != gzipped || w.Header().Get("Vary") != "Accept-Encoding" {
		t.Errorf("gzip, its ETag: %d %q %q", w.Code, w.Header().Get("ETag"), w.Header().Get("Vary"))
	}
	if w := get(f, "/assets/app-1.js", "If-None-Match", gzipped); w.Code != 200 || w.Body.String() != "app" || w.Header().Get("ETag") != plain {
		t.Errorf("no gzip, the ETag of the gzip: %d %q %q", w.Code, w.Body.String(), w.Header().Get("ETag"))
	}
	if w := get(f, "/assets/app-1.js", "Accept-Encoding", "gzip", "If-Match", plain); w.Code != http.StatusPreconditionFailed || w.Body.Len() != 0 || w.Header().Get("Content-Length") != "" {
		t.Errorf("gzip, If-Match of another ETag: %d, Content-Length %q", w.Code, w.Header().Get("Content-Length"))
	}
	// A part of the file itself, never of a compressed one.
	if w := get(f, "/assets/app-1.js", "Accept-Encoding", "gzip, br", "Range", "bytes=0-1"); w.Code != http.StatusPartialContent || w.Body.String() != "ap" || w.Header().Get("Content-Encoding") != "" || w.Header().Get("ETag") != plain || w.Header().Get("Vary") != "Accept-Encoding" {
		t.Errorf("range: %d %q %q %q", w.Code, w.Body.String(), w.Header().Get("Content-Encoding"), w.Header().Get("ETag"))
	}
	if w := get(f, "/assets/app-1.js", "Accept-Encoding", "gzip", "Range", "bytes=0-1", "If-Range", gzipped); w.Code != 200 || w.Body.String() != "app" {
		t.Errorf("range of the gzip's ETag: %d %q", w.Code, w.Body.String())
	}
}

func TestTheETagOfAFileIsOfWhatItHolds(t *testing.T) {
	dir := screen(t)
	f := &Files{Dir: dir}
	etag := get(f, "/").Header().Get("ETag")
	if w := get(f, "/", "If-None-Match", etag); w.Code != http.StatusNotModified {
		t.Errorf("not modified: %d", w.Code)
	}
	// The same file in another version's folder.
	if other := get(&Files{Dir: screen(t)}, "/").Header().Get("ETag"); other != etag {
		t.Errorf("the same index.html elsewhere: %q, not %q", other, etag)
	}
	index := filepath.Join(dir, "index.html")
	if err := os.WriteFile(index, []byte("<html>INDEX</html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	later := time.Now().Add(time.Minute)
	if err := os.Chtimes(index, later, later); err != nil {
		t.Fatal(err)
	}
	if w := get(f, "/", "If-None-Match", etag); w.Code != 200 || w.Body.String() != "<html>INDEX</html>" || w.Header().Get("ETag") == etag {
		t.Errorf("changed: %d %q %q", w.Code, w.Body.String(), w.Header().Get("ETag"))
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
