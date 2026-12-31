-- One row per player. The id is a hash of a secret kept in the player's browser.
CREATE TABLE players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Each player's best run on each yard. rec is the replay: 20 poses a second.
CREATE TABLE runs (
  yard INTEGER NOT NULL,
  player_id TEXT NOT NULL REFERENCES players (id),
  time_ms INTEGER NOT NULL,
  sub INTEGER NOT NULL,
  rec TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (yard, player_id)
);
CREATE INDEX runs_by_time ON runs (yard, time_ms);

-- The final top 10 of each day, copied once the day is over so later runs can't change it.
CREATE TABLE daily_top10 (
  yard INTEGER NOT NULL,
  place INTEGER NOT NULL,
  name TEXT NOT NULL,
  time_ms INTEGER NOT NULL,
  sub INTEGER NOT NULL,
  rec TEXT NOT NULL,
  saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (yard, place)
);
