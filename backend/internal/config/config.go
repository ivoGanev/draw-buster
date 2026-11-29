package config

import (
	"errors"
	"os"
	"strconv"
)

type Config struct {
	Port         string
	DatabaseURL  string
	JWTSecret    []byte
	CookieSecure bool
	StaticDir    string
}

func Load() (Config, error) {
	cfg := Config{
		Port:        getenv("PORT", "8090"),
		DatabaseURL: getenv("DATABASE_URL", "postgres://drawbuster:drawbuster@localhost:5432/drawbuster?sslmode=disable"),
		JWTSecret:   []byte(os.Getenv("JWT_SECRET")),
		StaticDir:   os.Getenv("STATIC_DIR"),
	}
	cfg.CookieSecure, _ = strconv.ParseBool(getenv("COOKIE_SECURE", "false"))
	if len(cfg.JWTSecret) < 32 {
		return cfg, errors.New("JWT_SECRET must be set and at least 32 characters")
	}
	return cfg, nil
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
