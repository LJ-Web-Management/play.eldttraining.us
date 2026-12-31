/** Same tables as migrations/0001_init.sql. Creating them here means a new database needs no setup. */
export const SCHEMA = [
	`CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`,
	`CREATE TABLE IF NOT EXISTS runs (
  yard INTEGER NOT NULL,
  player_id TEXT NOT NULL REFERENCES players (id),
  time_ms INTEGER NOT NULL,
  sub INTEGER NOT NULL,
  rec TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (yard, player_id)
)`,
	`CREATE INDEX IF NOT EXISTS runs_by_time ON runs (yard, time_ms)`,
	`CREATE TABLE IF NOT EXISTS daily_top10 (
  yard INTEGER NOT NULL,
  place INTEGER NOT NULL,
  name TEXT NOT NULL,
  time_ms INTEGER NOT NULL,
  sub INTEGER NOT NULL,
  rec TEXT NOT NULL,
  saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (yard, place)
)`,
];
