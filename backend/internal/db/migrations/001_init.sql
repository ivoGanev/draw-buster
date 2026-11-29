CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email         TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE boards (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX boards_owner_idx ON boards (owner_id, updated_at DESC);

-- Element ids are generated client-side so shapes can be drawn and saved without a round trip.
CREATE TABLE elements (
    id         UUID PRIMARY KEY,
    board_id   UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    type       TEXT NOT NULL,
    x          DOUBLE PRECISION NOT NULL,
    y          DOUBLE PRECISION NOT NULL,
    width      DOUBLE PRECISION NOT NULL DEFAULT 0,
    height     DOUBLE PRECISION NOT NULL DEFAULT 0,
    angle      DOUBLE PRECISION NOT NULL DEFAULT 0,
    z_index    INTEGER NOT NULL DEFAULT 0,
    points     JSONB NOT NULL DEFAULT '[]',
    style      JSONB NOT NULL DEFAULT '{}',
    seed       INTEGER NOT NULL DEFAULT 0,
    version    INTEGER NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX elements_board_idx ON elements (board_id, z_index);
