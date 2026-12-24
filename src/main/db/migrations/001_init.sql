-- Schéma initial. Dates réelles en epoch ms (INTEGER) ou 'YYYY-MM-DD' (TEXT) ; moments de partie en ms (t_ms).

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  game_name TEXT, tag_line TEXT, puuid TEXT, region TEXT NOT NULL DEFAULT 'EUW',
  role_main TEXT, role_secondary TEXT,
  start_rank TEXT, peak_rank TEXT, context TEXT,
  created_at INTEGER NOT NULL
);

-- Champion pool -------------------------------------------------------------
CREATE TABLE champion (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,              -- nom Riot (championName), ex. « Rengar », « Belveth »
  status TEXT NOT NULL DEFAULT 'apprentissage' CHECK (status IN ('main','secondaire','pocket','apprentissage','abandonne')),
  power_spikes TEXT, build TEXT, runes TEXT, notes TEXT,
  sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE champion_combo (
  id INTEGER PRIMARY KEY,
  champion_id INTEGER NOT NULL REFERENCES champion(id) ON DELETE CASCADE,
  name TEXT NOT NULL, description TEXT, mastered INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE pool_change (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, champion TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('ajout','retrait','statut')), from_status TEXT, to_status TEXT, reason TEXT
);

-- Axes ----------------------------------------------------------------------
CREATE TABLE axis (id INTEGER PRIMARY KEY, name TEXT NOT NULL, notes TEXT, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE subskill (
  id INTEGER PRIMARY KEY,
  axis_id INTEGER NOT NULL REFERENCES axis(id) ON DELETE CASCADE,
  name TEXT NOT NULL, mastery_def TEXT,
  level TEXT NOT NULL DEFAULT 'non_acquis' CHECK (level IN ('non_acquis','en_cours','acquis','automatique')),
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE subskill_level_log (id INTEGER PRIMARY KEY, subskill_id INTEGER NOT NULL REFERENCES subskill(id) ON DELETE CASCADE, at INTEGER NOT NULL, level TEXT NOT NULL);
CREATE TABLE resource (
  id INTEGER PRIMARY KEY,
  axis_id INTEGER REFERENCES axis(id) ON DELETE SET NULL,
  subskill_id INTEGER REFERENCES subskill(id) ON DELETE SET NULL,
  champion_id INTEGER REFERENCES champion(id) ON DELETE SET NULL,
  title TEXT NOT NULL, url TEXT, kind TEXT NOT NULL DEFAULT 'video' CHECK (kind IN ('video','article')),
  status TEXT NOT NULL DEFAULT 'a_regarder' CHECK (status IN ('a_regarder','vu','applique')),
  notes TEXT, tags TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE resource_timestamp (id INTEGER PRIMARY KEY, resource_id INTEGER NOT NULL REFERENCES resource(id) ON DELETE CASCADE, t_s INTEGER NOT NULL, label TEXT);
CREATE TABLE exercise (
  id INTEGER PRIMARY KEY,
  axis_id INTEGER NOT NULL REFERENCES axis(id) ON DELETE CASCADE,
  subskill_id INTEGER REFERENCES subskill(id) ON DELETE SET NULL,
  name TEXT NOT NULL, description TEXT, target REAL, unit TEXT,
  higher_is_better INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE exercise_score (id INTEGER PRIMARY KEY, exercise_id INTEGER NOT NULL REFERENCES exercise(id) ON DELETE CASCADE, at INTEGER NOT NULL, value REAL NOT NULL, notes TEXT);

-- Emploi du temps -----------------------------------------------------------
CREATE TABLE schedule_template (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE schedule_slot (
  id INTEGER PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES schedule_template(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),        -- 0 = lundi
  start_min INTEGER NOT NULL, duration_min INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('ranked','entrainement','review','theorie','scrim','repos','sport','autre')),
  axis_id INTEGER REFERENCES axis(id) ON DELETE SET NULL,
  subskill_id INTEGER REFERENCES subskill(id) ON DELETE SET NULL,
  target_games INTEGER, label TEXT
);
CREATE TABLE slot_log (
  id INTEGER PRIMARY KEY,
  slot_id INTEGER NOT NULL REFERENCES schedule_slot(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('fait','partiel','saute')),
  reason TEXT, actual_min INTEGER,
  UNIQUE (slot_id, week_start)
);
CREATE TABLE team_event (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, duration_min INTEGER NOT NULL DEFAULT 60,
  type TEXT NOT NULL CHECK (type IN ('scrim','match','review')), title TEXT NOT NULL, notes TEXT
);
CREATE TABLE play_session (
  id INTEGER PRIMARY KEY, slot_id INTEGER REFERENCES schedule_slot(id) ON DELETE SET NULL,
  started_at INTEGER NOT NULL, ended_at INTEGER
);

-- Roadmap -------------------------------------------------------------------
CREATE TABLE phase (
  id INTEGER PRIMARY KEY, sort INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL, objective TEXT,
  start_date TEXT, target_date TEXT, end_date TEXT,
  status TEXT NOT NULL DEFAULT 'a_venir' CHECK (status IN ('a_venir','en_cours','terminee')),
  template_id INTEGER REFERENCES schedule_template(id) ON DELETE SET NULL,
  review_worked TEXT, review_change TEXT, review_json TEXT
);
CREATE UNIQUE INDEX one_active_phase ON phase(status) WHERE status = 'en_cours';
CREATE TABLE phase_criterion (
  id INTEGER PRIMARY KEY,
  phase_id INTEGER NOT NULL REFERENCES phase(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('manuel','rang','parties','niveau_axe','niveau_sous_comp','frequence_erreur','stat')),
  params TEXT NOT NULL DEFAULT '{}', done INTEGER NOT NULL DEFAULT 0, achieved_at INTEGER,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE phase_focus (
  id INTEGER PRIMARY KEY,
  phase_id INTEGER NOT NULL REFERENCES phase(id) ON DELETE CASCADE,
  axis_id INTEGER REFERENCES axis(id) ON DELETE CASCADE,
  subskill_id INTEGER REFERENCES subskill(id) ON DELETE CASCADE
);

-- Données Riot (JSON brut, jamais redemandé) --------------------------------
CREATE TABLE riot_match (
  match_id TEXT PRIMARY KEY, game_start_ms INTEGER, queue_id INTEGER,
  json TEXT, fetched_at INTEGER NOT NULL, not_found INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE riot_timeline (match_id TEXT PRIMARY KEY REFERENCES riot_match(match_id) ON DELETE CASCADE, json TEXT NOT NULL, fetched_at INTEGER NOT NULL);
CREATE TABLE rank_snapshot (
  id INTEGER PRIMARY KEY, taken_at INTEGER NOT NULL, queue TEXT NOT NULL,
  tier TEXT, division TEXT, lp INTEGER, wins INTEGER, losses INTEGER
);
CREATE INDEX rank_snapshot_q ON rank_snapshot(queue, taken_at);

-- Partie du journal : stats dérivées (recalculables) + saisie de l'utilisateur.
CREATE TABLE game (
  match_id TEXT PRIMARY KEY REFERENCES riot_match(match_id) ON DELETE CASCADE,
  game_start_ms INTEGER NOT NULL, duration_s INTEGER NOT NULL, queue_id INTEGER, game_version TEXT,
  champion TEXT, opp_champion TEXT, win INTEGER NOT NULL, remake INTEGER NOT NULL DEFAULT 0,
  stats_json TEXT NOT NULL,
  session_id INTEGER REFERENCES play_session(id) ON DELETE SET NULL,
  slot_id INTEGER REFERENCES schedule_slot(id) ON DELETE SET NULL,
  comment TEXT, tags TEXT,
  journal_done INTEGER NOT NULL DEFAULT 0,
  video_path TEXT, video_offset_ms INTEGER,
  replay_state TEXT
);
CREATE INDEX game_start ON game(game_start_ms);

-- Erreurs -------------------------------------------------------------------
CREATE TABLE error_type (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL UNIQUE, code TEXT NOT NULL UNIQUE,
  axis_id INTEGER NOT NULL REFERENCES axis(id),
  subskill_id INTEGER REFERENCES subskill(id) ON DELETE SET NULL,
  description TEXT, team INTEGER NOT NULL DEFAULT 0,  -- 1 = erreur d'équipe (scrims)
  archived INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE scrim (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, opponent TEXT NOT NULL,
  draft TEXT, result TEXT CHECK (result IN ('V','D')), notes TEXT,
  match_id TEXT REFERENCES riot_match(match_id) ON DELETE SET NULL
);
CREATE TABLE game_error (
  id INTEGER PRIMARY KEY,
  match_id TEXT REFERENCES game(match_id) ON DELETE CASCADE,
  scrim_id INTEGER REFERENCES scrim(id) ON DELETE CASCADE,
  t_ms INTEGER NOT NULL,
  error_type_id INTEGER NOT NULL REFERENCES error_type(id),
  axis_id INTEGER NOT NULL REFERENCES axis(id),
  subskill_id INTEGER REFERENCES subskill(id) ON DELETE SET NULL,
  severity TEXT NOT NULL CHECK (severity IN ('mineure','couteuse','a_perdu')),
  comment TEXT, tags TEXT,
  to_review INTEGER NOT NULL DEFAULT 0, reviewed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  CHECK ((match_id IS NULL) <> (scrim_id IS NULL))
);
CREATE INDEX game_error_match ON game_error(match_id);
CREATE TABLE review_note (
  id INTEGER PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES game(match_id) ON DELETE CASCADE,
  part TEXT NOT NULL DEFAULT 'early' CHECK (part IN ('early','mid','late')),
  t_ms INTEGER, text TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'review' CHECK (source IN ('review','video')),
  error_id INTEGER REFERENCES game_error(id) ON DELETE SET NULL, tags TEXT, created_at INTEGER NOT NULL
);

-- Analyse -------------------------------------------------------------------
CREATE TABLE matchup (
  id INTEGER PRIMARY KEY, my_champion TEXT NOT NULL, opp_champion TEXT NOT NULL,
  early_plan TEXT, avoid TEXT, opp_spikes TEXT, build TEXT, notes TEXT,
  UNIQUE (my_champion, opp_champion)
);
CREATE TABLE vod_study (
  id INTEGER PRIMARY KEY, player TEXT NOT NULL, champion TEXT, url TEXT, at INTEGER NOT NULL,
  differences TEXT, subskill_ids TEXT    -- liste JSON d'ids de sous-compétences
);

-- Structures et équipe ------------------------------------------------------
CREATE TABLE structure (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, level TEXT, roles_wanted TEXT, contact TEXT, link TEXT,
  status TEXT NOT NULL DEFAULT 'reperee' CHECK (status IN ('reperee','contactee','tryout_prevu','refus','acceptee')),
  follow_up_date TEXT, notes TEXT
);
CREATE TABLE tryout (
  id INTEGER PRIMARY KEY, structure_id INTEGER NOT NULL REFERENCES structure(id) ON DELETE CASCADE,
  date TEXT NOT NULL, summary TEXT, feedback TEXT, result TEXT
);
CREATE TABLE opponent_team (id INTEGER PRIMARY KEY, name TEXT NOT NULL, tendencies TEXT, notes TEXT);
CREATE TABLE tracked_player (
  id INTEGER PRIMARY KEY,
  structure_id INTEGER REFERENCES structure(id) ON DELETE CASCADE,
  opponent_team_id INTEGER REFERENCES opponent_team(id) ON DELETE CASCADE,
  riot_id TEXT NOT NULL, puuid TEXT, role TEXT,
  rank_text TEXT, top_champions TEXT, updated_at INTEGER
);
CREATE TABLE team_note (id INTEGER PRIMARY KEY, title TEXT NOT NULL, text TEXT, kind TEXT NOT NULL DEFAULT 'communication' CHECK (kind IN ('communication','shotcall')), created_at INTEGER NOT NULL);
