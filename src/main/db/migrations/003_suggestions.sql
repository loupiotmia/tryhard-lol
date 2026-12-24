-- Décisions sur les erreurs proposées automatiquement (la proposition elle-même est recalculée depuis la timeline).
CREATE TABLE suggestion_decision (
  match_id TEXT NOT NULL REFERENCES game(match_id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('accepte','rejete')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, key)
);
