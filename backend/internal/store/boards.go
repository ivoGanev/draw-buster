package store

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

type Board struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type Element struct {
	ID       string          `json:"id"`
	Type     string          `json:"type"`
	X        float64         `json:"x"`
	Y        float64         `json:"y"`
	Width    float64         `json:"width"`
	Height   float64         `json:"height"`
	Angle    float64         `json:"angle"`
	ZIndex   int             `json:"zIndex"`
	Points   json.RawMessage `json:"points"`
	Style    json.RawMessage `json:"style"`
	Bindings json.RawMessage `json:"bindings"`
	Seed     int32           `json:"seed"`
	Version  int             `json:"version"`
}

func (s *Store) ListBoards(ctx context.Context, ownerID string) ([]Board, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT id, title, created_at, updated_at FROM boards WHERE owner_id = $1 ORDER BY updated_at DESC`, ownerID)
	if err != nil {
		return nil, err
	}
	boards, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Board, error) {
		var b Board
		err := row.Scan(&b.ID, &b.Title, &b.CreatedAt, &b.UpdatedAt)
		return b, err
	})
	if boards == nil {
		boards = []Board{}
	}
	return boards, err
}

func (s *Store) CreateBoard(ctx context.Context, ownerID, title string) (Board, error) {
	var b Board
	err := s.pool.QueryRow(ctx,
		`INSERT INTO boards (owner_id, title) VALUES ($1, $2) RETURNING id, title, created_at, updated_at`,
		ownerID, title).Scan(&b.ID, &b.Title, &b.CreatedAt, &b.UpdatedAt)
	return b, err
}

func (s *Store) GetBoard(ctx context.Context, ownerID, id string) (Board, error) {
	var b Board
	err := s.pool.QueryRow(ctx,
		`SELECT id, title, created_at, updated_at FROM boards WHERE id = $1 AND owner_id = $2`,
		id, ownerID).Scan(&b.ID, &b.Title, &b.CreatedAt, &b.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return b, ErrNotFound
	}
	return b, err
}

func (s *Store) RenameBoard(ctx context.Context, ownerID, id, title string) (Board, error) {
	var b Board
	err := s.pool.QueryRow(ctx,
		`UPDATE boards SET title = $3, updated_at = now() WHERE id = $1 AND owner_id = $2
		 RETURNING id, title, created_at, updated_at`,
		id, ownerID, title).Scan(&b.ID, &b.Title, &b.CreatedAt, &b.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return b, ErrNotFound
	}
	return b, err
}

func (s *Store) DeleteBoard(ctx context.Context, ownerID, id string) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM boards WHERE id = $1 AND owner_id = $2`, id, ownerID)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

func (s *Store) ListElements(ctx context.Context, boardID string) ([]Element, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT id, type, x, y, width, height, angle, z_index, points, style, bindings, seed, version
		 FROM elements WHERE board_id = $1 ORDER BY z_index, id`, boardID)
	if err != nil {
		return nil, err
	}
	els, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Element, error) {
		var e Element
		err := row.Scan(&e.ID, &e.Type, &e.X, &e.Y, &e.Width, &e.Height, &e.Angle, &e.ZIndex,
			&e.Points, &e.Style, &e.Bindings, &e.Seed, &e.Version)
		return e, err
	})
	if els == nil {
		els = []Element{}
	}
	return els, err
}

// An upsert whose id already belongs to another board is skipped, so ids cannot be used to move shapes between boards.
func (s *Store) ApplyChanges(ctx context.Context, ownerID, boardID string, upserts []Element, deletes []string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`UPDATE boards SET updated_at = now() WHERE id = $1 AND owner_id = $2`, boardID, ownerID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		batch := &pgx.Batch{}
		for _, e := range upserts {
			batch.Queue(
				`INSERT INTO elements (id, board_id, type, x, y, width, height, angle, z_index, points, style, bindings, seed, version, updated_at)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now())
				 ON CONFLICT (id) DO UPDATE SET
				   type = EXCLUDED.type, x = EXCLUDED.x, y = EXCLUDED.y, width = EXCLUDED.width,
				   height = EXCLUDED.height, angle = EXCLUDED.angle, z_index = EXCLUDED.z_index,
				   points = EXCLUDED.points, style = EXCLUDED.style, bindings = EXCLUDED.bindings, seed = EXCLUDED.seed,
				   version = EXCLUDED.version, updated_at = now()
				 WHERE elements.board_id = EXCLUDED.board_id`,
				e.ID, boardID, e.Type, e.X, e.Y, e.Width, e.Height, e.Angle, e.ZIndex,
				e.Points, e.Style, e.Bindings, e.Seed, e.Version)
		}
		if len(deletes) > 0 {
			batch.Queue(`DELETE FROM elements WHERE board_id = $1 AND id = ANY($2::uuid[])`, boardID, deletes)
		}
		return tx.SendBatch(ctx, batch).Close()
	})
}
