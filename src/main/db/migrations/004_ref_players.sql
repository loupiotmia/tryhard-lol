-- Joueurs de référence (ex. un Challenger OTP) : leurs parties de jungle, mêmes stats que les miennes.
CREATE TABLE ref_player (
  id INTEGER PRIMARY KEY,
  riot_id TEXT NOT NULL,
  puuid TEXT,
  note TEXT,
  last_sync_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE ref_game (
  ref_id INTEGER NOT NULL REFERENCES ref_player(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL,
  game_start_ms INTEGER,
  queue_id INTEGER,
  champion TEXT,
  win INTEGER NOT NULL DEFAULT 0,
  stats_json TEXT NOT NULL,
  PRIMARY KEY (ref_id, match_id)
);
