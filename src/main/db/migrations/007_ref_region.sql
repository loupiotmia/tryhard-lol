-- Région de routage Riot du joueur de référence (europe, americas, asia, sea) : Account-V1 et Match-V5.
ALTER TABLE ref_player ADD COLUMN region TEXT NOT NULL DEFAULT 'europe' CHECK (region IN ('europe', 'americas', 'asia', 'sea'));
