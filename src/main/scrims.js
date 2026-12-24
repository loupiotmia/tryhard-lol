// Import d'un scrim depuis l'écran de fin de partie du client (partie personnalisée).
// Limite : format de /lol-end-of-game/v1/eog-stats-block non documenté, vérifié sur la forme connue (teams[].isPlayerTeam, players[].championId) ; à revoir si l'import reste vide.

/** Ligne `scrim` à partir du bloc de fin de partie ; null si ce n'est pas exploitable. names : clé numérique → { id }. */
function scrimFromEog(eog, names = {}, now = Date.now()) {
  if (!eog?.gameId || !Array.isArray(eog.teams)) return null;
  const mine = eog.teams.find((t) => t.isPlayerTeam);
  const theirs = eog.teams.find((t) => !t.isPlayerTeam);
  if (!mine || !theirs) return null;
  const champs = (t) => (t.players ?? []).map((p) => names[p.championId]?.id ?? p.championName ?? String(p.championId)).join(', ');
  const enemy = (theirs.players ?? []).map((p) => p.riotIdGameName || p.summonerName).filter(Boolean);
  return {
    at: now - (eog.gameLength ?? 0) * 1000,
    opponent: enemy.length ? `À renseigner (${enemy.slice(0, 2).join(', ')}…)` : 'À renseigner',
    draft: `${champs(mine)} vs ${champs(theirs)}`,
    result: mine.isWinningTeam ? 'V' : 'D',
    notes: `Importé du client · ${Math.round((eog.gameLength ?? 0) / 60)} min`,
    lcu_game_id: eog.gameId,
  };
}

module.exports = { scrimFromEog };
