// Stats de jungle dérivées d'une partie Match-V5 + sa timeline.

const { analyzeGame } = require('./analysis');

const MIN15 = 900000;
const SMITE = 11;

function frameStat(timeline, n, pid, field) {
  const v = timeline?.info?.frames?.[n]?.participantFrames?.[String(pid)]?.[field];
  return typeof v === 'number' ? v : null;
}

const diff = (a, b) => (a == null || b == null ? null : a - b);

function findOpponentJungler(participants, me) {
  const enemies = participants.filter((p) => p.teamId !== me.teamId);
  let c = enemies.filter((p) => p.teamPosition === 'JUNGLE');
  if (c.length !== 1) c = enemies.filter((p) => p.summoner1Id === SMITE || p.summoner2Id === SMITE);
  return c.length === 1 ? c[0] : null;
}

function allEvents(timeline) {
  return (timeline?.info?.frames ?? []).flatMap((f) => f.events ?? []);
}

/** Premier moment où le CS de jungle atteint `cs`, interpolé en ligne droite entre deux frames. Estimation. */
function fullClearTime(timeline, pid, cs) {
  const frames = timeline?.info?.frames ?? [];
  for (let n = 1; n < frames.length && n <= 8; n++) {
    const a = frameStat(timeline, n - 1, pid, 'jungleMinionsKilled');
    const b = frameStat(timeline, n, pid, 'jungleMinionsKilled');
    if (a == null || b == null || b < cs) continue;
    const t0 = frames[n - 1].timestamp;
    return Math.round(t0 + ((cs - a) / ((b - a) || 1)) * (frames[n].timestamp - t0));
  }
  return null;
}

/** Retourne null si le joueur n'est pas dans la partie. timeline peut être null (stats de timeline à null). */
function deriveGameStats(match, timeline, puuid, { fullClearCs = 24 } = {}) {
  const info = match?.info;
  const participants = info?.participants ?? [];
  const me = participants.find((p) => p.puuid === puuid);
  if (!me) return null;
  const opp = findOpponentJungler(participants, me);
  const meId = me.participantId;
  const oppId = opp?.participantId;
  const myTeamIds = new Set(participants.filter((p) => p.teamId === me.teamId).map((p) => p.participantId));
  const s = {};

  for (const n of [10, 15]) {
    s[`jgCs${n}`] = frameStat(timeline, n, meId, 'jungleMinionsKilled');
    const at = (f) => (opp ? diff(frameStat(timeline, n, meId, f), frameStat(timeline, n, oppId, f)) : null);
    s[`jgCsDiff${n}`] = at('jungleMinionsKilled');
    s[`goldDiff${n}`] = at('totalGold');
    s[`xpDiff${n}`] = at('xp');
    s[`levelDiff${n}`] = at('level');
  }

  s.fullClearMs = fullClearTime(timeline, meId, fullClearCs);

  // Stomp (victoire ou défaite écrasante, rien à reviewer) : partie finie en 25 min ou moins, et à 15 min (ou à la dernière
  // minute si plus courte) au moins 10 000 or d'écart d'équipe en faveur du gagnant. Ces parties seules sont marquées fiche faite.
  const nf = timeline?.info?.frames?.length ?? 0;
  if (nf) {
    const k = Math.min(15, nf - 1);
    const teamGold = (mine) => participants.filter((p) => myTeamIds.has(p.participantId) === mine).reduce((a, p) => a + (frameStat(timeline, k, p.participantId, 'totalGold') ?? 0), 0);
    s.teamGoldDiff15 = teamGold(true) - teamGold(false);
    s.stomped = (info.gameDuration ?? Infinity) <= 25 * 60 && (me.win ? s.teamGoldDiff15 >= 10000 : s.teamGoldDiff15 <= -10000);
  } else {
    s.teamGoldDiff15 = null;
    s.stomped = null;
  }

  const events = allEvents(timeline);
  s.firstTowerMs = events.find((e) => e.type === 'BUILDING_KILL' && e.buildingType === 'TOWER_BUILDING')?.timestamp ?? null;
  const kills15 = events.filter((e) => e.type === 'CHAMPION_KILL' && e.timestamp < MIN15);
  if (timeline) {
    const teamKills = kills15.filter((e) => !myTeamIds.has(e.victimId));
    const mine = teamKills.filter((e) => e.killerId === meId || (e.assistingParticipantIds ?? []).includes(meId));
    s.kp15 = teamKills.length ? mine.length / teamKills.length : null;
    s.deaths15 = kills15.filter((e) => e.victimId === meId).length;
  } else {
    s.kp15 = null;
    s.deaths15 = null;
  }

  s.objectives = events
    .filter((e) => e.type === 'ELITE_MONSTER_KILL')
    .map((e) => ({ t_ms: e.timestamp, monsterType: e.monsterType, monsterSubType: e.monsterSubType ?? null, killerTeamId: e.killerTeamId }));

  const durationS = info.gameDuration ?? 0;
  s.visionPerMin = durationS > 0 && typeof me.visionScore === 'number' ? me.visionScore / (durationS / 60) : null;

  // Analyses de la timeline (premier clear, ganks, retours, morts, objectifs).
  s.an = timeline ? analyzeGame(timeline, { me: meId, opp: oppId ?? null, myTeam: me.teamId, allies: [...myTeamIds].filter((id) => id !== meId) }) : null;

  // Champs de la fiche partie (pré-remplissage du journal)
  const team = info.teams?.find((t) => t.teamId === me.teamId);
  return {
    participantId: meId,
    teamId: me.teamId,
    champion: me.championName,
    championId: me.championId,
    role: me.teamPosition || null,
    win: !!me.win,
    remake: !!me.gameEndedInEarlySurrender,
    oppParticipantId: oppId ?? null,
    oppChampion: opp?.championName ?? null,
    oppPuuid: opp?.puuid ?? null,
    kills: me.kills, deaths: me.deaths, assists: me.assists,
    gold: me.goldEarned, damage: me.totalDamageDealtToChampions, visionScore: me.visionScore,
    items: [0, 1, 2, 3, 4, 5, 6].map((i) => me[`item${i}`]).filter(Boolean),
    spells: [me.summoner1Id, me.summoner2Id],
    runes: (me.perks?.styles ?? []).map((st) => (st.selections ?? []).map((x) => x.perk)),
    champions: participants.map((p) => ({ participantId: p.participantId, teamId: p.teamId, champion: p.championName, position: p.teamPosition || null, riotId: p.riotIdGameName ? `${p.riotIdGameName}#${p.riotIdTagline}` : null })),
    teamObjectives: team?.objectives ?? null,
    ...s,
  };
}

module.exports = { deriveGameStats, fullClearTime, findOpponentJungler, MIN15 };
