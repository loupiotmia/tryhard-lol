-- File de compression des vidéos OBS (une ligne par fichier original relié à une partie).
CREATE TABLE video_job (
  id INTEGER PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES game(match_id) ON DELETE CASCADE,
  src_path TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'attente' CHECK (status IN ('attente','en_cours','fait','echec')),
  error TEXT,
  src_bytes INTEGER, out_bytes INTEGER,
  created_at INTEGER NOT NULL, done_at INTEGER
);
