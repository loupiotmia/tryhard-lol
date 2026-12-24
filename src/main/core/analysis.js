// Analyses de jungle tirées de la timeline : premier clear, ganks, retours à la base, contexte des morts, objectifs.
// Toutes approximatives : la timeline ne donne qu'une position par minute (les événements ont, eux, une position exacte).

const RIFT = require('../../shared/rift.json');

const SIZE = RIFT.size;
const CAMPS = RIFT.camps.map(([team, name, x, y]) => ({ team, name, x, y }));
const GANK_END = 14 * 60000;
const NEAR = 2000; // allié « proche » : à moins de 2 000 unités

const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : null);

/**
 * Zone d'un point : base, lane (top / mid / bot), rivière ou jungle (avec le côté de la carte).
 * La rivière suit l'anti-diagonale ; tout ce qui est sous elle (x + y < taille) est le côté bleu.
 */
function zoneOf(p) {
  if (!p) return null;
  const { x, y } = p;
  if (x < 4200 && y < 4200) return { zone: 'base', side: 100 };
  if (x > 10700 && y > 10700) return { zone: 'base', side: 200 };
  const side = x + y < SIZE ? 100 : 200;
  if (x < 2000 || y > 12900) return { zone: 'lane', lane: 'top', side };
  if (y < 2000 || x > 12900) return { zone: 'lane', lane: 'bot', side };
  if (Math.abs(x - y) < 1400) return { zone: 'lane', lane: 'mid', side };
  if (Math.abs(x + y - SIZE) < 1500) return { zone: 'riviere', side };
  return { zone: 'jungle', side };
}

/** Libellé de zone vu depuis mon équipe. */
function zoneLabel(z, myTeam) {
  if (!z) return 'inconnue';
  if (z.zone === 'base') return z.side === myTeam ? 'ma base' : 'base ennemie';
  if (z.zone === 'lane') return `lane ${z.lane}`;
  if (z.zone === 'riviere') return 'rivière';
  return z.side === myTeam ? 'ma jungle' : 'jungle ennemie';
}

function frames(tl) {
  return tl?.info?.frames ?? [];
}

/** Position estimée (ligne droite entre deux frames) d'un participant à l'instant t. */
function positionAt(tl, pid, t) {
  const fr = frames(tl);
  const i = Math.min(fr.length - 1, Math.max(0, Math.floor(t / 60000)));
  const a = fr[i]?.participantFrames?.[String(pid)]?.position;
  const b = fr[i + 1]?.participantFrames?.[String(pid)]?.position;
  if (!a) return null;
  if (!b) return a;
  const k = Math.min(1, Math.max(0, (t - fr[i].timestamp) / ((fr[i + 1].timestamp - fr[i].timestamp) || 60000)));
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

function nearestCamp(p, max = 1600) {
  let best = null;
  for (const c of CAMPS) {
    const d = dist(p, c);
    if (d < max && (!best || d < best.d)) best = { ...c, d };
  }
  return best;
}

const campLabel = (c, myTeam) => (c.team === 0 ? c.name : `${c.name}${c.team === myTeam ? '' : ' (ennemi)'}`);
const involved = (e, pid) => e.killerId === pid || (e.assistingParticipantIds ?? []).includes(pid);

/**
 * Analyse complète d'une partie pour un participant.
 * me / opp : participantId ; myTeam : 100 ou 200 ; allies : participantIds alliés (sans moi).
 */
function analyzeGame(tl, { me, opp, myTeam, allies }) {
  if (!frames(tl).length) return null;
  const events = frames(tl).flatMap((f) => f.events ?? []);
  const kills = events.filter((e) => e.type === 'CHAMPION_KILL');
  const myDeaths = kills.filter((e) => e.victimId === me);
  const enemyObjectives = events.filter((e) => e.type === 'ELITE_MONSTER_KILL' && e.killerTeamId && e.killerTeamId !== myTeam);

  // ---- Retours à la base : achats groupés (20 s), hors achat de départ.
  const buys = events.filter((e) => e.type === 'ITEM_PURCHASED' && e.participantId === me && e.timestamp > 90000);
  const backs = [];
  for (const b of buys) {
    const last = backs.at(-1);
    if (last && b.timestamp - last.lastT <= 20000) { last.items.push(b.itemId); last.lastT = b.timestamp; continue; }
    const died = myDeaths.some((d) => d.timestamp < b.timestamp && b.timestamp - d.timestamp < 75000);
    const obj = enemyObjectives.find((o) => o.timestamp > b.timestamp && o.timestamp - b.timestamp <= 90000);
    backs.push({ t: b.timestamp, lastT: b.timestamp, items: [b.itemId], reason: died ? 'mort' : 'retour', beforeEnemyObjective: !died && obj ? obj.monsterType : null });
  }
  backs.forEach((b) => delete b.lastT);

  // ---- Contexte des morts.
  const deaths = myDeaths.map((e) => {
    const p = e.position ?? positionAt(tl, me, e.timestamp);
    const z = zoneOf(p);
    return {
      t: e.timestamp, x: p?.x ?? null, y: p?.y ?? null,
      zone: zoneLabel(z, myTeam),
      enemies: 1 + (e.assistingParticipantIds ?? []).length,
      junglerInvolved: !!opp && involved(e, opp),
      alliesNear: allies.filter((a) => dist(positionAt(tl, a, e.timestamp), p) < NEAR).length,
    };
  });

  // ---- Ganks avant 14 min : présence en lane (une position par minute) et kills en lane où je suis impliqué.
  const marks = [];
  frames(tl).forEach((f, n) => {
    if (n < 2 || f.timestamp > GANK_END) return;
    const z = zoneOf(f.participantFrames?.[String(me)]?.position);
    if (z?.zone === 'lane') marks.push({ t: f.timestamp, lane: z.lane });
  });
  for (const e of kills) {
    if (e.timestamp > GANK_END || !(e.victimId === me || involved(e, me))) continue;
    const z = zoneOf(e.position);
    if (z?.zone === 'lane') marks.push({ t: e.timestamp, lane: z.lane });
  }
  marks.sort((a, b) => a.t - b.t);
  const ganks = [];
  for (const m of marks) {
    const g = ganks.find((x) => x.lane === m.lane && m.t - x.end <= 90000);
    if (g) g.end = Math.max(g.end, m.t);
    else ganks.push({ t: m.t, end: m.t, lane: m.lane });
  }
  for (const g of ganks) {
    const inWin = (e) => e.timestamp >= g.t - 30000 && e.timestamp <= g.end + 60000 && zoneOf(e.position)?.lane === g.lane;
    const kill = kills.some((e) => inWin(e) && e.victimId !== me && !allies.includes(e.victimId) && involved(e, me));
    const death = kills.some((e) => inWin(e) && e.victimId === me);
    g.result = kill && death ? 'kill+mort' : kill ? 'kill' : death ? 'mort' : 'rien';
    delete g.end;
  }

  // ---- Premier clear : camp le plus proche à 1:00 (sinon 2:00), puis suite des camps jusqu'à 4:00.
  const camps = [];
  for (let n = 1; n <= 4; n++) {
    const c = nearestCamp(frames(tl)[n]?.participantFrames?.[String(me)]?.position);
    if (c && camps.at(-1)?.id !== c.name + c.team) camps.push({ ...c, id: c.name + c.team, label: campLabel(c, myTeam), n });
  }
  const start = camps[0] ?? null;
  const lv3 = events.find((e) => e.type === 'LEVEL_UP' && e.participantId === me && e.level === 3)?.timestamp ?? null;
  const firsts = [
    ganks[0] && { what: 'gank', t: ganks[0].t },
    backs[0] && { what: 'retour', t: backs[0].t },
    myDeaths[0] && { what: 'mort', t: myDeaths[0].timestamp },
  ].filter(Boolean).sort((a, b) => a.t - b.t);
  const firstClear = {
    start: start ? start.label : null,
    startBuff: start && ['rouge', 'bleu'].includes(start.name) ? start.name : null,
    invade: !!start && start.team !== 0 && start.team !== myTeam,
    camps: camps.map((c) => c.label),
    lv3Ms: lv3,
    firstAction: firsts[0]?.what ?? null,
    firstActionMs: firsts[0]?.t ?? null,
  };

  // ---- Objectifs épiques (les deux équipes) : ma distance au moment de la prise et 60 s avant.
  const objectives = [];
  for (const e of events) {
    if (e.type !== 'ELITE_MONSTER_KILL' || !e.position) continue;
    if (objectives.some((o) => o.monsterType === e.monsterType && e.timestamp - o.t < 60000)) continue; // un camp de larves = 1
    objectives.push({
      t: e.timestamp, monsterType: e.monsterType, monsterSubType: e.monsterSubType ?? null, ours: e.killerTeamId === myTeam,
      dist: Math.round(dist(positionAt(tl, me, e.timestamp), e.position) ?? -1),
      dist60: Math.round(dist(positionAt(tl, me, Math.max(0, e.timestamp - 60000)), e.position) ?? -1),
    });
  }

  // Repères pour la barre de chapitres du lecteur vidéo.
  const level6Ms = events.find((e) => e.type === 'LEVEL_UP' && e.participantId === me && e.level === 6)?.timestamp ?? null;
  const myKills = kills.filter((e) => e.victimId !== me && involved(e, me)).map((e) => ({ t: e.timestamp, killer: e.killerId === me }));
  const towers = events.filter((e) => e.type === 'BUILDING_KILL' && e.buildingType === 'TOWER_BUILDING').map((e) => ({ t: e.timestamp, ours: e.teamId !== myTeam, lane: e.laneType ?? null }));

  return { firstClear, ganks, backs, deaths, objectives, level6Ms, kills: myKills, towers };
}

/**
 * Erreurs probables à proposer (jamais enregistrées sans validation). `code` = type du catalogue, ou null si aucun ne colle.
 * avgJgCs10 : moyenne de mes CS de jungle à 10 min sur mes parties récentes.
 */
function suggestErrors(an, stats, { avgJgCs10 = null } = {}) {
  if (!an) return [];
  const out = [];
  const add = (kind, code, t, reason) => out.push({ key: `${kind}:${Math.round(t / 1000)}`, kind, code, t_ms: Math.round(t / 1000) * 1000, reason });
  for (const b of an.backs) if (b.beforeEnemyObjective) add('back_objectif', 'BRO', b.t, `Retour à la base, puis l'ennemi prend ${b.beforeEnemyObjective} dans les 90 s.`);
  for (const o of an.objectives) {
    if (o.ours) continue;
    if (o.dist >= 0 && o.dist < 1200) add('objectif_perdu_proche', 'SMI', o.t, `L'ennemi prend ${o.monsterType} alors que tu es à ${o.dist} unités.`);
    else if (o.t < 20 * 60000 && o.dist > 4000 && o.dist60 > 4000) add('objectif_loin', null, o.t, `L'ennemi prend ${o.monsterType} alors que tu es à ${o.dist} unités (et ${o.dist60} une minute avant).`);
  }
  for (const d of an.deaths) {
    if (d.t > 15 * 60000) continue;
    if (d.junglerInvolved && d.t < 10 * 60000) add('mort_jungler', 'TRK', d.t, `Mort avant 10 min avec le jungler adverse dans le kill (${d.zone}).`);
    else if (d.alliesNear === 0 && ['jungle ennemie', 'rivière'].includes(d.zone)) add('mort_isolee', 'MSV', d.t, `Mort seul en ${d.zone}, aucun allié à moins de 2 000 unités.`);
  }
  for (const g of an.ganks) if (g.result === 'mort') add('gank_rate', 'GKN', g.t, `Passage en lane ${g.lane} terminé par ta mort, sans kill.`);
  if (avgJgCs10 != null && stats?.jgCs10 != null && stats.jgCs10 < avgJgCs10 - 10) add('clear_lent', 'CLR', 600000, `${stats.jgCs10} CS de jungle à 10 min, contre ${Math.round(avgJgCs10)} en moyenne.`);
  // Une seule proposition par moment (±10 s) : la plus précise, dans l'ordre où elles ont été ajoutées.
  const kept = [];
  for (const s of out) if (!kept.some((k) => Math.abs(k.t_ms - s.t_ms) <= 10000)) kept.push(s);
  return kept.sort((a, b) => a.t_ms - b.t_ms);
}

/**
 * Points de passage connus de chaque participant, triés par temps : positions de la minute, plus les moments où sa position
 * est certaine entre deux minutes. Mort : lieu du kill, puis fontaine. Achat ou vente d'objet : fontaine. Kill ou monstre épique
 * qu'il achève : lieu de l'événement. Une ligne droite entre deux points donne alors A → base → B au lieu de A → B.
 * Limite : le retour (8 s de canalisation) et la réapparition ne sont pas datés ; le trajet vers la base reste une ligne droite.
 */
function tracks(tl) {
  const out = {};
  const add = (pid, t, x, y) => { if (pid >= 1 && pid <= 10 && x != null) (out[pid] ??= []).push({ t, x, y }); };
  const fountain = (pid) => RIFT.fountains[pid <= 5 ? '100' : '200'];
  for (const f of frames(tl)) for (const [id, pf] of Object.entries(f.participantFrames ?? {})) add(Number(id), f.timestamp, pf.position?.x, pf.position?.y);
  for (const e of frames(tl).flatMap((f) => f.events ?? [])) {
    if (e.type === 'CHAMPION_KILL' && e.position) {
      add(e.victimId, e.timestamp, e.position.x, e.position.y);
      add(e.victimId, e.timestamp + 1000, ...fountain(e.victimId));
      add(e.killerId, e.timestamp, e.position.x, e.position.y);
    } else if (e.type === 'ELITE_MONSTER_KILL' && e.position) add(e.killerId, e.timestamp, e.position.x, e.position.y);
    else if ((e.type === 'ITEM_PURCHASED' || e.type === 'ITEM_SOLD') && e.timestamp > 0) add(e.participantId, e.timestamp, ...fountain(e.participantId));
  }
  for (const k of Object.keys(out)) out[k].sort((p, q) => p.t - q.t);
  return out;
}

/** Position sur un tracé (ligne droite entre les deux points qui encadrent t). */
function trackAt(track, t) {
  if (!track?.length) return null;
  let i = 0;
  while (i < track.length - 1 && track[i + 1].t <= t) i++;
  const a = track[i];
  const b = track[i + 1];
  if (!b || t <= a.t) return { x: a.x, y: a.y };
  const k = (t - a.t) / (b.t - a.t || 1);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

module.exports = { tracks, trackAt, analyzeGame, suggestErrors, zoneOf, zoneLabel, positionAt };
