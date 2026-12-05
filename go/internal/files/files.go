// Package files serves the files of the built screen (GASHO_WEB_DIST), as gasho-hub served them before
// (4rtofl/Gasho.Hub go/internal/files): a path that is no file of the screen gets index.html, for the screen routes it
// itself. A request with Range gets the part it asks for (http.ServeContent).
package files

import (
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/4rtofl/Gasho.Web/go/internal/weblog"
)

// Files serves the screen in Dir.
type Files struct {
	Dir string
}

// ServeHTTP serves the file of the request's path, or index.html.
func (f *Files) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	decoded, ok := DecodePath(r.URL.EscapedPath())
	if !ok {
		Text(w, http.StatusBadRequest, "bad request")
		return
	}
	rel := strings.TrimLeft(decoded, "/")
	root := filepath.Clean(f.Dir)
	file := filepath.Join(root, rel)
	if file != root && !strings.HasPrefix(file, root+string(filepath.Separator)) {
		Text(w, http.StatusForbidden, "forbidden")
		return
	}
	if info, err := os.Stat(file); rel == "" || err != nil || info.IsDir() {
		file = filepath.Join(root, "index.html")
	}
	if _, err := os.Stat(file); err != nil {
		Text(w, http.StatusServiceUnavailable, "the screen is not built yet (npm run web:build), or GASHO_WEB_DIST does not point at it")
		return
	}
	// Vite puts a hash in the name of each file it writes to assets/; the others keep their names, so the browser asks
	// whether they changed. The Service Worker (Web Push) is never kept, so an update of the screen reaches it.
	served, _ := filepath.Rel(root, file)
	cache := "no-cache"
	switch {
	case served == "sw.js":
		cache = "no-store"
	case strings.HasPrefix(served, "assets"+string(filepath.Separator)):
		cache = "public, max-age=31536000, immutable"
	}
	SendFile(w, r, file, map[string]string{"Content-Type": MimeOf(file), "Cache-Control": cache})
}

// SendFile sends a file with headers, the part a Range asks for if it asks for one. One that cannot be opened (removed
// since it was found, as by an update) is answered with 500.
func SendFile(w http.ResponseWriter, r *http.Request, file string, headers map[string]string) {
	opened, err := os.Open(file)
	if err != nil {
		weblog.Logf("cannot read %s: %v", file, err)
		Text(w, http.StatusInternalServerError, "internal error")
		return
	}
	defer opened.Close()
	for k, v := range headers {
		w.Header().Set(k, v)
	}
	http.ServeContent(w, r, "", time.Time{}, opened)
}

// Text answers with a line of text.
func Text(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

// Mime is the Content-Type of a file's extension, as gasho-hub gives it.
func Mime(ext string) string {
	switch ext {
	case "html":
		return "text/html; charset=utf-8"
	case "js", "mjs":
		return "text/javascript; charset=utf-8"
	case "css":
		return "text/css; charset=utf-8"
	case "json", "map":
		return "application/json"
	case "svg":
		return "image/svg+xml"
	case "png":
		return "image/png"
	case "ico":
		return "image/x-icon"
	case "webmanifest":
		return "application/manifest+json"
	case "woff2":
		return "font/woff2"
	case "txt":
		return "text/plain; charset=utf-8"
	case "jpg":
		return "image/jpeg"
	case "webp":
		return "image/webp"
	case "mp3":
		return "audio/mpeg"
	}
	return "application/octet-stream"
}

// MimeOf is the Content-Type of a file.
func MimeOf(file string) string {
	return Mime(strings.TrimPrefix(filepath.Ext(file), "."))
}

// DecodePath decodes %XX in a path; false for a % not followed by two hex digits, or bytes that are not UTF-8 (where
// JavaScript's decodeURIComponent, which gasho-hub follows, would throw).
func DecodePath(s string) (string, bool) {
	d, err := url.PathUnescape(s)
	if err != nil || !utf8.ValidString(d) {
		return "", false
	}
	return d, true
}
