package api

import (
	"bytes"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"drawbuster/internal/store"

	"github.com/go-chi/chi/v5"
)

const (
	maxTitleLen      = 120
	maxChangesPerReq = 2000
)

var (
	uuidRe       = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
	elementTypes = map[string]bool{
		"rectangle": true, "ellipse": true, "diamond": true, "arrow": true,
		"line": true, "freehand": true, "text": true, "bubble": true, "icon": true,
	}
)

type boardWithElements struct {
	store.Board
	Elements []store.Element `json:"elements"`
}

type titleBody struct {
	Title string `json:"title"`
}

type changesBody struct {
	Upsert []store.Element `json:"upsert"`
	Delete []string        `json:"delete"`
}

func (s *Server) listBoards(w http.ResponseWriter, r *http.Request) {
	boards, err := s.store.ListBoards(r.Context(), userID(r))
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, boards)
}

func (s *Server) createBoard(w http.ResponseWriter, r *http.Request) {
	var body titleBody
	if !readJSON(w, r, &body) {
		return
	}
	title, ok := cleanTitle(body.Title, "Untitled board")
	if !ok {
		writeError(w, http.StatusBadRequest, "title too long")
		return
	}
	b, err := s.store.CreateBoard(r.Context(), userID(r), title)
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, b)
}

func (s *Server) getBoard(w http.ResponseWriter, r *http.Request) {
	id, ok := boardID(w, r)
	if !ok {
		return
	}
	b, err := s.store.GetBoard(r.Context(), userID(r), id)
	if err != nil {
		writeStoreError(w, err)
		return
	}
	els, err := s.store.ListElements(r.Context(), id)
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, boardWithElements{Board: b, Elements: els})
}

func (s *Server) renameBoard(w http.ResponseWriter, r *http.Request) {
	id, ok := boardID(w, r)
	if !ok {
		return
	}
	var body titleBody
	if !readJSON(w, r, &body) {
		return
	}
	title, ok := cleanTitle(body.Title, "")
	if !ok || title == "" {
		writeError(w, http.StatusBadRequest, "title must be 1-120 characters")
		return
	}
	b, err := s.store.RenameBoard(r.Context(), userID(r), id, title)
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

func (s *Server) deleteBoard(w http.ResponseWriter, r *http.Request) {
	id, ok := boardID(w, r)
	if !ok {
		return
	}
	if err := s.store.DeleteBoard(r.Context(), userID(r), id); err != nil {
		writeStoreError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) applyChanges(w http.ResponseWriter, r *http.Request) {
	id, ok := boardID(w, r)
	if !ok {
		return
	}
	var body changesBody
	if !readJSON(w, r, &body) {
		return
	}
	if len(body.Upsert)+len(body.Delete) > maxChangesPerReq {
		writeError(w, http.StatusRequestEntityTooLarge, "too many changes in one request")
		return
	}
	for i := range body.Upsert {
		if msg := normalizeElement(&body.Upsert[i]); msg != "" {
			writeError(w, http.StatusBadRequest, msg)
			return
		}
	}
	for _, d := range body.Delete {
		if !uuidRe.MatchString(d) {
			writeError(w, http.StatusBadRequest, "invalid element id")
			return
		}
	}
	if err := s.store.ApplyChanges(r.Context(), userID(r), id, body.Upsert, body.Delete); err != nil {
		writeStoreError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func normalizeElement(e *store.Element) string {
	if !uuidRe.MatchString(e.ID) {
		return "invalid element id"
	}
	if !elementTypes[e.Type] {
		return "invalid element type"
	}
	if len(e.Points) == 0 || string(e.Points) == "null" {
		e.Points = []byte("[]")
	} else if !bytes.HasPrefix(bytes.TrimSpace(e.Points), []byte("[")) {
		return "points must be an array"
	}
	if len(e.Style) == 0 || string(e.Style) == "null" {
		e.Style = []byte("{}")
	} else if !bytes.HasPrefix(bytes.TrimSpace(e.Style), []byte("{")) {
		return "style must be an object"
	}
	if len(e.Bindings) == 0 || string(e.Bindings) == "null" {
		e.Bindings = []byte("{}")
	} else if !bytes.HasPrefix(bytes.TrimSpace(e.Bindings), []byte("{")) {
		return "bindings must be an object"
	}
	return ""
}

func boardID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := chi.URLParam(r, "boardID")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "not found")
		return "", false
	}
	return id, true
}

func cleanTitle(title, fallback string) (string, bool) {
	title = strings.TrimSpace(title)
	if title == "" {
		title = fallback
	}
	return title, utf8.RuneCountInString(title) <= maxTitleLen
}
