// Parties personnalisées (scrims) : l'API Riot ne les donne pas, le client local si (historique des ~20 dernières parties).
// Une « vraie » partie est convertie au format Match-V5 et rangée comme une partie classée (match_id CUSTOM_<gameId>, file 0).
// Limite : format /lol-match-history non documenté (ancien format v4) ; à revoir si l'import ne trouve plus rien.
// Manque par rapport à une partie classée : achats d'objets et montées de niveau (timeline réduite aux kills, objectifs, bâtiments),
// donc pas de détection des retours à la base ni du niveau 6.

const SMITE = 11;
const MIN_DURATION_S = 15 * 60;

/** Pourquoi la partie n'est pas une vraie partie (null si elle l'est). myLcuPuuid : identifiant du joueur côté client. */
function rejectReason(g, myLcuPuuid) {
  if (g?.gameType !== 'CUSTOM_GAME') return 'pas une partie personnalisée';
  if (g.mapId !== 11 || g.gameMode !== 'CLASSIC') return 'pas la Faille en mode classique';
  const ids = g.participantIdentities ?? [];
  const ps = g.participants ?? [];
  if (ps.length !== 10 || ids.length !== 10) return 'pas 10 joueurs';
  if ([100, 200].some((t) => ps.filter((p) => p.teamId === t).length !== 5)) return 'pas 5 contre 5';
  if (ids.some((x) => !x.player?.puuid || !x.player?.gameName)) return 'bots ou joueurs inconnus';
  if ((g.gameDuration ?? 0) < MIN_DURATION_S) return 'moins de 15 min';
  if ([100, 200].some((t) => !ps.some((p) => p.teamId === t && [p.spell1Id, p.spell2Id].includes(SMITE)))) return 'une équipe sans jungler';
  if (!ids.some((x) => x.player.puuid === myLcuPuuid)) return 'je ne suis pas dans la partie';
  return null;
}

/** Partie + timeline du client → forme Match-V5. Mon puuid client est remplacé par mon puuid de l'API pour que l'analyse me retrouve. */
function toV5(g, tl, { myLcuPuuid, myPuuid, champs }) {
  const matchId = `CUSTOM_${g.gameId}`;
  const ident = new Map(g.participantIdentities.map((x) => [x.participantId, x.player]));
  const puuidOf = (id) => (ident.get(id).puuid === myLcuPuuid ? myPuuid : `lcu-${ident.get(id).puuid}`);
  const participants = g.participants.map((p) => {
    const pl = ident.get(p.participantId);
    const s = p.stats;
    return {
      ...s,
      participantId: p.participantId, teamId: p.teamId, championId: p.championId,
      championName: champs[p.championId]?.id ?? String(p.championId),
      summoner1Id: p.spell1Id, summoner2Id: p.spell2Id,
      // Le client ne donne pas les postes (il voit souvent deux junglers) : seul le porteur de Châtiment est sûr.
      teamPosition: [p.spell1Id, p.spell2Id].includes(SMITE) ? 'JUNGLE' : '',
      puuid: puuidOf(p.participantId), riotIdGameName: pl.gameName, riotIdTagline: pl.tagLine,
      perks: { styles: [
        { style: s.perkPrimaryStyle, selections: [s.perk0, s.perk1, s.perk2, s.perk3].map((perk) => ({ perk })) },
        { style: s.perkSubStyle, selections: [s.perk4, s.perk5].map((perk) => ({ perk })) },
      ] },
    };
  });
  const teamOf = (id) => (id >= 1 && id <= 5 ? 100 : id >= 6 ? 200 : 0);
  const match = {
    metadata: { matchId, participants: participants.map((p) => p.puuid), source: 'lcu' },
    info: {
      gameId: g.gameId, gameStartTimestamp: g.gameCreation, gameDuration: g.gameDuration, gameVersion: g.gameVersion,
      mapId: g.mapId, gameMode: g.gameMode, gameType: g.gameType, queueId: 0, platformId: g.platformId,
      teams: g.teams.map((t) => ({ teamId: t.teamId, win: t.win === 'Win', bans: t.bans ?? [], objectives: {
        baron: { kills: t.baronKills }, dragon: { kills: t.dragonKills }, riftHerald: { kills: t.riftHeraldKills },
        horde: { kills: t.hordeKills }, tower: { kills: t.towerKills }, inhibitor: { kills: t.inhibitorKills },
      } })),
      participants,
    },
  };
  const timeline = tl?.frames?.length ? {
    metadata: { matchId, participants: match.metadata.participants },
    info: {
      frameInterval: 60000,
      participants: participants.map((p) => ({ participantId: p.participantId, puuid: p.puuid })),
      frames: tl.frames.map((f) => ({
        timestamp: f.timestamp, participantFrames: f.participantFrames,
        // v4 : teamId 0 sur les objectifs, l'équipe se déduit du tueur.
        events: (f.events ?? []).map((e) => (e.type === 'ELITE_MONSTER_KILL' ? { ...e, killerTeamId: e.killerTeamId ?? teamOf(e.killerId) } : e)),
      })),
    },
  } : null;
  return { matchId, match, timeline };
}

/**
 * Importe les vraies parties personnalisées de l'historique du client absentes de la base.
 * derive(matchId) : calcule la ligne `game` (deriveAndStore). Retourne les match_id importés.
 */
async function importCustoms({ db, lcu, myPuuid, champs, derive }) {
  const me = await lcu.currentSummoner();
  const list = await lcu.matchHistory();
  if (!me?.puuid || !list) return [];
  const known = db.prepare('SELECT 1 FROM riot_match WHERE match_id = ?');
  const insMatch = db.prepare('INSERT OR REPLACE INTO riot_match (match_id, game_start_ms, queue_id, json, fetched_at, not_found) VALUES (?, ?, 0, ?, ?, 0)');
  const insTl = db.prepare('INSERT OR REPLACE INTO riot_timeline (match_id, json, fetched_at) VALUES (?, ?, ?)');
  const linkScrim = db.prepare('UPDATE scrim SET match_id = ? WHERE lcu_game_id = ? AND match_id IS NULL');
  const out = [];
  for (const summary of list.filter((x) => x.gameType === 'CUSTOM_GAME' && !known.get(`CUSTOM_${x.gameId}`))) {
    const g = await lcu.game(summary.gameId);
    if (rejectReason(g, me.puuid)) continue;
    const { matchId, match, timeline } = toV5(g, await lcu.gameTimeline(summary.gameId), { myLcuPuuid: me.puuid, myPuuid, champs });
    db.transaction(() => {
      insMatch.run(matchId, match.info.gameStartTimestamp, JSON.stringify(match), Date.now());
      if (timeline) insTl.run(matchId, JSON.stringify(timeline), Date.now());
      if (derive(matchId)) { out.push(matchId); linkScrim.run(matchId, g.gameId); }
    })();
  }
  return out;
}

module.exports = { rejectReason, toV5, importCustoms, MIN_DURATION_S };
