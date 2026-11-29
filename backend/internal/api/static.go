package api

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// Unknown paths fall back to index.html so Angular's router can handle deep links.
func spaHandler(dir string) http.Handler {
	files := http.FileServer(http.Dir(dir))
	index := filepath.Join(dir, "index.html")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clean := path.Clean("/" + r.URL.Path)
		info, err := os.Stat(filepath.Join(dir, filepath.FromSlash(clean)))
		if err != nil || info.IsDir() {
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFile(w, r, index)
			return
		}
		if strings.HasPrefix(clean, "/fonts/") || isHashedAsset(clean) {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		files.ServeHTTP(w, r)
	})
}

func isHashedAsset(p string) bool {
	base := path.Base(p)
	ext := path.Ext(base)
	if ext != ".js" && ext != ".css" {
		return false
	}
	name := strings.TrimSuffix(base, ext)
	i := strings.LastIndex(name, "-")
	return i > 0 && len(name)-i-1 == 8 && strings.ToUpper(name[i+1:]) == name[i+1:]
}
