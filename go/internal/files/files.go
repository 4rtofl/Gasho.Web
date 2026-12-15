// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package files serves the files of the built screen (GASHO_WEB_DIST), as gasho-hub served them before
// (4rtofl/Gasho.Hub go/internal/files): a path that is no file of the screen gets index.html, for the screen routes it
// itself. A request with Range gets the part it asks for (http.ServeContent). A file the build compressed beside itself
// (<file>.br, <file>.gz: the JS and CSS of assets/) is sent compressed to a browser that accepts it.
package files

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/4rtofl/Gasho.Web/go/internal/weblog"
)

// Files serves the screen in Dir.
type Files struct {
	Dir string
	// tags holds the ETag of each file sent (a tag), so that a file is read for it only once.
	tags sync.Map
}

// tag is the ETag of a file of a size and time.
type tag struct {
	size int64
	mod  time.Time
	etag string
}

// encodings are the compressed files the build writes beside a file (the file's name and ext), by the Content-Encoding
// they are sent with, in the order gasho-web takes them when a browser accepts both alike.
var encodings = []struct{ coding, ext string }{{"br", ".br"}, {"gzip", ".gz"}}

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
	headers := map[string]string{"Content-Type": MimeOf(file), "Cache-Control": cache}
	send, coding, vary := encoded(r, file)
	if vary {
		headers["Vary"] = "Accept-Encoding"
	}
	if coding != "" {
		headers["Content-Encoding"] = coding
	}
	f.send(w, r, send, headers)
}

// encoded is what to send for file: a compressed file beside it the request accepts, with its Content-Encoding, or file
// itself (""); and whether file has one beside it, so that the answer varies with Accept-Encoding. A request with Range
// gets file itself, of which it asks for a part.
func encoded(r *http.Request, file string) (string, string, bool) {
	send, coding, vary := file, "", false
	best := 0.0
	for _, e := range encodings {
		info, err := os.Stat(file + e.ext)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		vary = true
		if q := accepted(r.Header.Values("Accept-Encoding"), e.coding); q > best && r.Header.Get("Range") == "" {
			send, coding, best = file+e.ext, e.coding, q
		}
	}
	return send, coding, vary
}

// accepted is the weight (q) that Accept-Encoding gives coding: 0 where it does not accept it, as when there is no
// Accept-Encoding. "*" gives its weight to the codings it does not name.
func accepted(values []string, coding string) float64 {
	named, others := -1.0, -1.0
	for _, value := range values {
		for _, part := range strings.Split(value, ",") {
			name, params, _ := strings.Cut(part, ";")
			q := 1.0
			for _, param := range strings.Split(params, ";") {
				if k, v, ok := strings.Cut(param, "="); ok && strings.EqualFold(strings.TrimSpace(k), "q") {
					var err error
					if q, err = strconv.ParseFloat(strings.TrimSpace(v), 64); err != nil {
						q = 0
					}
				}
			}
			switch strings.ToLower(strings.TrimSpace(name)) {
			case coding:
				named = q
			case "*":
				others = q
			}
		}
	}
	if named >= 0 {
		return named
	}
	return max(others, 0)
}

// send sends a file with headers and its ETag, the part a Range asks for if it asks for one. One that cannot be read
// (removed since it was found, as by an update) is answered with 500.
func (f *Files) send(w http.ResponseWriter, r *http.Request, file string, headers map[string]string) {
	opened, err := os.Open(file)
	if err != nil {
		weblog.Logf("cannot read %s: %v", file, err)
		Text(w, http.StatusInternalServerError, "internal error")
		return
	}
	defer opened.Close()
	etag, size, err := f.etag(file, opened)
	if err != nil {
		weblog.Logf("cannot read %s: %v", file, err)
		Text(w, http.StatusInternalServerError, "internal error")
		return
	}
	for k, v := range headers {
		w.Header().Set(k, v)
	}
	w.Header().Set("ETag", etag)
	if headers["Content-Encoding"] != "" {
		// http.ServeContent leaves Content-Length out once Content-Encoding is set, for writers that compress what they
		// are given; the file here is compressed already, and is its length.
		w = whole{w, strconv.FormatInt(size, 10)}
	}
	http.ServeContent(w, r, "", time.Time{}, opened)
}

// whole sets Content-Length as the 200 of a whole file is written, and on no other answer: the 412 that
// http.ServeContent writes for an If-Match has no body.
type whole struct {
	http.ResponseWriter
	length string
}

func (w whole) WriteHeader(code int) {
	if code == http.StatusOK {
		w.Header().Set("Content-Length", w.length)
	}
	w.ResponseWriter.WriteHeader(code)
}

// etag is the ETag of the opened file, and its size. It is a hash of what the file holds, so that a file an update does
// not change keeps its ETag in the new version's folder; it is read again only once the file's size or time changes.
func (f *Files) etag(file string, opened *os.File) (string, int64, error) {
	info, err := opened.Stat()
	if err != nil {
		return "", 0, err
	}
	if t, ok := f.tags.Load(file); ok {
		if t := t.(tag); t.size == info.Size() && t.mod.Equal(info.ModTime()) {
			return t.etag, t.size, nil
		}
	}
	h := sha256.New()
	if _, err := io.Copy(h, opened); err != nil {
		return "", 0, err
	}
	if _, err := opened.Seek(0, io.SeekStart); err != nil {
		return "", 0, err
	}
	etag := `"` + hex.EncodeToString(h.Sum(nil)[:16]) + `"`
	f.tags.Store(file, tag{info.Size(), info.ModTime(), etag})
	return etag, info.Size(), nil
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
