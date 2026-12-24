-- Exercices chronométrés dans l'outil d'entraînement (ex. full clear à vide) et leurs essais.
CREATE TABLE drill (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  champion TEXT,
  subskill_id INTEGER REFERENCES subskill(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE drill_run (
  id INTEGER PRIMARY KEY,
  drill_id INTEGER NOT NULL REFERENCES drill(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  ms INTEGER NOT NULL,
  note TEXT
);
