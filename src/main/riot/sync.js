// Synchronisation Riot : IDs récents → parties/timelines manquantes → stats dérivées → relevé de rang.
// Routage selon le serveur du profil (REGIONS). Une partie en base n'est jamais redemandée.

const { NotFoundError } = require('../core/queue');
const { deriveGameStats } = require('../core/jungle');
const { getSetting, setSetting } = require('../db');

/** Serveur du profil → plateforme (League, maîtrises) et routage régional (Account, Match). */
const REGIONS = {
  EUW: ['euw1', 'europe'], EUNE: ['eun1', 'europe'], TR: ['tr1', 'europe'], RU: ['ru', 'europe'], ME: ['me1', 'europe'],
  NA: ['na1', 'americas'], BR: ['br1', 'americas'], LAN: ['la1', 'americas'], LAS: ['la2', 'americas'],
  KR: ['kr', 'asia'], JP: ['jp1', 'asia'], OCE: ['oc1', 'sea'], SEA: ['sg2', 'sea'], TW: ['tw2', 'sea'], VN: ['vn2', 'sea'],
};
const QUEUE_NAMES = { RANKED_SOLO_5x5: 'solo', RANKED_FLEX_SR: 'flex' };
const enc = encodeURIComponent;

/** server : clé de REGIONS. region : routage forcé (joueur de référence d'un autre serveur). */
function createRiotApi(queue, server = 'EUW', region = (REGIONS[server] ?? REGIONS.EUW)[1]) {
  const REGIONAL = `https://${region}.api.riotgames.com`;
  const PLATFORM = `https://${(REGIONS[server] ?? REGIONS.EUW)[0]}.api.riotgames.com`;
  const ACCOUNT = region === 'sea' ? 'https://asia.api.riotgames.com' : REGIONAL; // Account-V1 n'existe pas sur sea
  return {
    withRegion: (r) => createRiotApi(queue, server, r),
    account: (gameName, tagLine) => queue.get(`${ACCOUNT}/riot/account/v1/accounts/by-riot-id/${enc(gameName)}/${enc(tagLine)}`),
    matchIds: (puuid, { start = 0, count = 100, startTime, queue: qid } = {}) =>
      queue.get(`${REGIONAL}/lol/match/v5/matches/by-puuid/${enc(puuid)}/ids?start=${start}&count=${count}${startTime ? `&startTime=${Math.floor(startTime / 1000)}` : ''}${qid ? `&queue=${qid}` : ''}`),
    match: (id) => queue.get(`${REGIONAL}/lol/match/v5/matches/${enc(id)}`),
    timeline: (id) => queue.get(`${REGIONAL}/lol/match/v5/matches/${enc(id)}/timeline`),
    masteries: (puuid) => queue.get(`${PLATFORM}/lol/champion-mastery/v4/champion-masteries/by-puuid/${enc(puuid)}/top?count=5`),
    league: (puuid) => queue.get(`${PLATFORM}/lol/league/v4/entries/by-puuid/${enc(puuid)}`),
  };
}

/** Recalcule la ligne `game` d'une partie depuis le JSON en base (aucun appel API). */
function deriveAndStore(db, matchId, puuid) {
  const m = db.prepare('SELECT json FROM riot_match WHERE match_id = ? AND not_found = 0').get(matchId);
  if (!m?.json) return null;
  const match = JSON.parse(m.json);
  if (match.info?.mapId && match.info.mapId !== 11) return null; // hors Faille de l'invocateur
  const t = db.prepare('SELECT json FROM riot_timeline WHERE match_id = ?').get(matchId);
  const stats = deriveGameStats(match, t ? JSON.parse(t.json) : null, puuid, { fullClearCs: getSetting(db, 'full_clear_cs', 24) });
  if (!stats) return null;
  const info = match.info;
  db.prepare(`INSERT INTO game (match_id, game_start_ms, duration_s, queue_id, game_version, champion, opp_champion, win, remake, stats_json)
    VALUES (@match_id, @game_start_ms, @duration_s, @queue_id, @game_version, @champion, @opp_champion, @win, @remake, @stats_json)
    ON CONFLICT(match_id) DO UPDATE SET champion = excluded.champion, opp_champion = excluded.opp_champion, win = excluded.win,
      remake = excluded.remake, stats_json = excluded.stats_json, duration_s = excluded.duration_s`).run({
    match_id: matchId,
    game_start_ms: info.gameStartTimestamp,
    duration_s: info.gameDuration,
    queue_id: info.queueId,
    game_version: info.gameVersion ?? null,
    champion: stats.champion,
    opp_champion: stats.oppChampion,
    win: stats.win ? 1 : 0,
    remake: stats.remake ? 1 : 0,
    stats_json: JSON.stringify(stats),
  });
  return stats;
}

/**
 * Une synchro complète. onProgress({ step, done, total }) pour l'affichage.
 * Retourne { newGames: [matchId…] }.
 */
async function syncAll({ db, api, onProgress = () => {}, assignGame = () => {} }) {
  const profile = db.prepare('SELECT * FROM profile WHERE id = 1').get();
  if (!profile?.game_name) throw new Error('Profil incomplet. Renseigne ton Riot ID dans les réglages.');
  let puuid = profile.puuid;
  if (!puuid) {
    onProgress({ step: 'Recherche du compte' });
    puuid = (await api.account(profile.game_name, profile.tag_line)).puuid;
    db.prepare('UPDATE profile SET puuid = ? WHERE id = 1').run(puuid);
  }

  // IDs : on remonte page par page jusqu'à retrouver une partie connue ou atteindre la limite de rattrapage.
  const known = db.prepare('SELECT 1 FROM riot_match WHERE match_id = ?');
  const backfill = getSetting(db, 'backfill_count', 50);
  const missing = [];
  for (let start = 0; start < backfill; start += 100) {
    onProgress({ step: 'Liste des parties' });
    const ids = await api.matchIds(puuid, { start, count: Math.min(100, backfill - start) });
    const fresh = ids.filter((id) => !known.get(id));
    missing.push(...fresh);
    if (fresh.length < ids.length || ids.length < 100) break;
  }

  const insMatch = db.prepare('INSERT OR REPLACE INTO riot_match (match_id, game_start_ms, queue_id, json, fetched_at, not_found) VALUES (?, ?, ?, ?, ?, ?)');
  const insTl = db.prepare('INSERT OR REPLACE INTO riot_timeline (match_id, json, fetched_at) VALUES (?, ?, ?)');
  const newGames = [];
  let done = 0;
  // Plus ancienne d'abord : si la synchro s'interrompt, la suivante reprend sans trou.
  for (const id of missing.reverse()) {
    onProgress({ step: 'Téléchargement des parties', done, total: missing.length });
    try {
      const match = await api.match(id);
      const isSR = (match.info?.mapId ?? 11) === 11;
      const timeline = isSR ? await api.timeline(id).catch((e) => (e instanceof NotFoundError ? null : Promise.reject(e))) : null;
      db.transaction(() => {
        insMatch.run(id, match.info?.gameStartTimestamp ?? null, match.info?.queueId ?? null, JSON.stringify(match), Date.now(), 0);
        if (timeline) insTl.run(id, JSON.stringify(timeline), Date.now());
        if (deriveAndStore(db, id, puuid)) newGames.push(id);
      })();
    } catch (e) {
      if (!(e instanceof NotFoundError)) throw e;
      insMatch.run(id, null, null, null, Date.now(), 1);
    }
    done++;
  }
  for (const id of newGames) assignGame(id);
  // Toutes les fiches sont à compléter, sauf les stomps (victoire ou défaite écrasante, voir jungle.js) : rien à y reviewer.
  const autoDone = db.prepare("UPDATE game SET journal_done = 1 WHERE match_id = ? AND json_extract(stats_json, '$.stomped') = 1");
  for (const id of newGames) autoDone.run(id);

  onProgress({ step: 'Rang' });
  await snapshotRank(db, api, puuid);
  setSetting(db, 'last_sync_at', Date.now());
  onProgress({ step: 'Terminé', done, total: missing.length });
  return { newGames };
}

/** Relevé de rang. Une ligne seulement si le rang a changé : la courbe reste exacte et la table ne gonfle pas. */
async function snapshotRank(db, api, puuid) {
  const entries = await api.league(puuid);
  const last = db.prepare('SELECT tier, division, lp, wins, losses FROM rank_snapshot WHERE queue = ? ORDER BY taken_at DESC LIMIT 1');
  const ins = db.prepare('INSERT INTO rank_snapshot (taken_at, queue, tier, division, lp, wins, losses) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const e of entries) {
    const q = QUEUE_NAMES[e.queueType];
    if (!q) continue;
    const l = last.get(q);
    if (l && l.tier === e.tier && l.division === e.rank && l.lp === e.leaguePoints && l.wins === e.wins && l.losses === e.losses) continue;
    ins.run(Date.now(), q, e.tier, e.rank, e.leaguePoints, e.wins, e.losses);
  }
}

/** Stats d'un joueur de référence pour une partie en cache ; stockées seulement s'il était jungler. */
function deriveRef(db, refId, matchId, puuid) {
  const m = db.prepare('SELECT json FROM riot_match WHERE match_id = ? AND not_found = 0').get(matchId);
  const t = db.prepare('SELECT json FROM riot_timeline WHERE match_id = ?').get(matchId);
  if (!m?.json || !t) return null;
  const match = JSON.parse(m.json);
  const s = deriveGameStats(match, JSON.parse(t.json), puuid, { fullClearCs: getSetting(db, 'full_clear_cs', 24) });
  if (!s || s.remake || s.role !== 'JUNGLE') return null;
  db.prepare(`INSERT OR REPLACE INTO ref_game (ref_id, match_id, game_start_ms, queue_id, champion, win, stats_json) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(refId, matchId, match.info.gameStartTimestamp, match.info.queueId, s.champion, s.win ? 1 : 0, JSON.stringify(s));
  return s;
}

/**
 * Parties classées solo récentes d'un joueur de référence (2 requêtes par partie absente du cache).
 * Retourne le nombre de parties de jungle gardées.
 */
async function syncRef({ db, api, refId, count = 20, onProgress = () => {} }) {
  const ref = db.prepare('SELECT * FROM ref_player WHERE id = ?').get(refId);
  if (!ref) throw new Error('Joueur de référence inconnu');
  if (ref.region && api.withRegion) api = api.withRegion(ref.region);
  let puuid = ref.puuid;
  if (!puuid) {
    const [name, tag] = ref.riot_id.split('#');
    if (!name || !tag) throw new Error('Riot ID attendu sous la forme Nom#TAG');
    puuid = (await api.account(name.trim(), tag.trim())).puuid;
    db.prepare('UPDATE ref_player SET puuid = ? WHERE id = ?').run(puuid, refId);
  }
  const ids = await api.matchIds(puuid, { count, queue: 420 });
  const insMatch = db.prepare('INSERT OR REPLACE INTO riot_match (match_id, game_start_ms, queue_id, json, fetched_at, not_found) VALUES (?, ?, ?, ?, ?, ?)');
  const insTl = db.prepare('INSERT OR REPLACE INTO riot_timeline (match_id, json, fetched_at) VALUES (?, ?, ?)');
  let done = 0;
  let kept = 0;
  for (const id of ids) {
    onProgress({ step: `Référence ${ref.riot_id}`, done: done++, total: ids.length });
    if (db.prepare('SELECT 1 FROM ref_game WHERE ref_id = ? AND match_id = ?').get(refId, id)) { kept++; continue; }
    if (!db.prepare('SELECT 1 FROM riot_timeline WHERE match_id = ?').get(id)) {
      try {
        const match = await api.match(id);
        const timeline = await api.timeline(id);
        db.transaction(() => {
          insMatch.run(id, match.info?.gameStartTimestamp ?? null, match.info?.queueId ?? null, JSON.stringify(match), Date.now(), 0);
          insTl.run(id, JSON.stringify(timeline), Date.now());
        })();
      } catch (e) {
        if (!(e instanceof NotFoundError)) throw e;
        continue;
      }
    }
    if (deriveRef(db, refId, id, puuid)) kept++;
  }
  db.prepare('UPDATE ref_player SET last_sync_at = ? WHERE id = ?').run(Date.now(), refId);
  return kept;
}

/** Recalcule les stats de toutes les parties en cache, les miennes et celles des joueurs de référence (aucun appel à l'API). */
function rederiveAll(db) {
  const puuid = db.prepare('SELECT puuid FROM profile WHERE id = 1').get()?.puuid;
  // Seulement les parties du journal : les parties de saison (CV) et des joueurs de référence restent hors du journal.
  const ids = db.prepare('SELECT match_id FROM game').all();
  const refs = db.prepare('SELECT g.ref_id, g.match_id, p.puuid FROM ref_game g JOIN ref_player p ON p.id = g.ref_id').all();
  db.transaction(() => {
    if (puuid) ids.forEach((r) => deriveAndStore(db, r.match_id, puuid));
    refs.forEach((r) => deriveRef(db, r.ref_id, r.match_id, r.puuid));
  })();
  return ids.length;
}

/**
 * Parties classées (soloQ et flex) de toute la saison, pour le CV : JSON du match seulement, sans timeline ni ligne de journal.
 * Les 50 plus récentes passent d'abord par la synchro normale, pour qu'elles gardent leur timeline et leur fiche.
 * ~1 requête par partie la première fois ; ensuite seules les nouvelles. Retourne le nombre de parties ajoutées.
 */
async function syncSeason({ db, api, since, onProgress = () => {} }) {
  const puuid = db.prepare('SELECT puuid FROM profile WHERE id = 1').get()?.puuid;
  if (!puuid) throw new Error('Synchronise d’abord tes parties (profil sans compte Riot).');
  const known = db.prepare('SELECT 1 FROM riot_match WHERE match_id = ?');
  const missing = [];
  for (const queue of [420, 440]) {
    for (let start = 0; ; start += 100) {
      onProgress({ step: 'Saison : liste des parties' });
      const ids = await api.matchIds(puuid, { start, count: 100, startTime: since, queue });
      missing.push(...ids.filter((id) => !known.get(id)));
      if (ids.length < 100) break;
    }
  }
  const ins = db.prepare('INSERT OR IGNORE INTO riot_match (match_id, game_start_ms, queue_id, json, fetched_at, not_found) VALUES (?, ?, ?, ?, ?, ?)');
  // Plus récente que la dernière partie du journal : laissée à la synchro normale (qui prend aussi la timeline).
  const newest = db.prepare('SELECT MAX(game_start_ms) t FROM game').get().t ?? 0;
  let done = 0;
  for (const id of missing) {
    onProgress({ step: 'Saison : parties', done: done++, total: missing.length });
    try {
      const m = await api.match(id);
      if ((m.info?.gameStartTimestamp ?? 0) > newest) continue;
      ins.run(id, m.info?.gameStartTimestamp ?? null, m.info?.queueId ?? null, JSON.stringify(m), Date.now(), 0);
    } catch (e) {
      if (!(e instanceof NotFoundError)) throw e;
      ins.run(id, null, null, null, Date.now(), 1);
    }
  }
  return missing.length;
}

// À incrémenter quand une définition de stat change : les stats en cache sont recalculées au lancement.
const STATS_VERSION = 5;

module.exports = { REGIONS, syncSeason, syncRef, deriveRef, rederiveAll, STATS_VERSION, createRiotApi, syncAll, deriveAndStore, snapshotRank, QUEUE_NAMES };
