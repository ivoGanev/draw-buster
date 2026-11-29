package api

import (
	"net/http"

	"drawbuster/internal/config"
	"drawbuster/internal/store"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

type Server struct {
	cfg   config.Config
	store *store.Store
}

func NewRouter(cfg config.Config, st *store.Store) http.Handler {
	s := &Server{cfg: cfg, store: st}
	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.Logger, middleware.Recoverer)

	r.Route("/api", func(r chi.Router) {
		r.Use(requireJSON)
		r.Get("/health", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNoContent)
		})
		r.Post("/auth/register", s.register)
		r.Post("/auth/login", s.login)
		r.Post("/auth/logout", s.logout)

		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/auth/me", s.me)
			r.Get("/boards", s.listBoards)
			r.Post("/boards", s.createBoard)
			r.Get("/boards/{boardID}", s.getBoard)
			r.Patch("/boards/{boardID}", s.renameBoard)
			r.Delete("/boards/{boardID}", s.deleteBoard)
			r.Put("/boards/{boardID}/elements", s.applyChanges)
		})
	})

	if cfg.StaticDir != "" {
		r.Handle("/*", spaHandler(cfg.StaticDir))
	}
	return r
}
