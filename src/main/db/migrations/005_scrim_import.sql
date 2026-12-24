-- Scrims importés du client LoL à la fin d'une partie personnalisée : l'ID de partie évite les doublons.
ALTER TABLE scrim ADD COLUMN lcu_game_id INTEGER;
CREATE UNIQUE INDEX scrim_lcu_game ON scrim(lcu_game_id) WHERE lcu_game_id IS NOT NULL;
