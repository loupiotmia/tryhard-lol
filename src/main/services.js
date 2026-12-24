// Lectures calculées pour l'interface : accueil, journal, axes, phases, planning, review, cartes, matchups, exports.
// Les stats viennent de core/ (une seule définition) ; ici on ne fait que charger et assembler.

const agg = require('./core/aggregate');
const { rankValue, formatRank } = require('./core/rank');
const { weekStart, slotStartMs, gamePhase, isoDate } = require('./core/time');
const { buildAiText, textSize } = require('./core/aiText');
const { getSetting } = require('./db');
const { suggestErrors, tracks } = require('./core/analysis');

const MAP_SIZE = 14900; // carte de la Faille, coordonnées Riot de 0 à ~14 900
const DAY = 86400000;
const RANKED = [420, 440];

function createServices(db) {
  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const threshold = () => getSetting(db, 'resolved_threshold', 10);

  // ---------------------------------------------------------------- parties
  /** Parties analysées (desc). filter : { queues, champion, opp, from, to, lastN, phaseId, includeRemakes } */
  function loadGames(filter = {}) {
    const queues = filter.queues ?? getSetting(db, 'stat_queues', [420]);
    let from = filter.from ?? null;
    let to = filter.to ?? null;
    if (filter.phaseId) {
      const ph = one('SELECT start_date, end_date FROM phase WHERE id = ?', filter.phaseId);
      if (ph?.start_date) from = new Date(ph.start_date).getTime();
      if (ph?.end_date) to = new Date(ph.end_date).getTime() + DAY;
    }
    let rows = q('SELECT * FROM game ORDER BY game_start_ms DESC').map((g) => ({ ...g, stats: JSON.parse(g.stats_json), stats_json: undefined }));
    // Parties perso (scrims, file 0) : hors stats globales, sauf si la file 0 est demandée (journal).
    rows = rows.filter((g) => (filter.includeRemakes || !g.remake) && (!queues?.length || queues.includes(g.queue_id)));
    if (filter.champion) rows = rows.filter((g) => g.champion === filter.champion);
    if (filter.win != null) rows = rows.filter((g) => !!g.win === !!filter.win);
    if (filter.opp) rows = rows.filter((g) => g.opp_champion === filter.opp);
    if (from) rows = rows.filter((g) => g.game_start_ms >= from);
    if (to) rows = rows.filter((g) => g.game_start_ms < to);
    if (filter.lastN) rows = rows.slice(0, filter.lastN);
    return rows;
  }

  /** Parties de jungle d'un joueur de référence (desc), même forme que loadGames. */
  function loadRefGames(refId, { champion, lastN } = {}) {
    let rows = q('SELECT * FROM ref_game WHERE ref_id = ? ORDER BY game_start_ms DESC', refId).map((g) => ({ ...g, stats: JSON.parse(g.stats_json), stats_json: undefined }));
    if (champion) rows = rows.filter((g) => g.champion === champion);
    return lastN ? rows.slice(0, lastN) : rows;
  }

  function loadErrors(matchIds) {
    const rows = q(`SELECT e.*, t.label AS type_label, t.code AS type_code, a.name AS axis_name, s.name AS subskill_name
      FROM game_error e JOIN error_type t ON t.id = e.error_type_id JOIN axis a ON a.id = e.axis_id LEFT JOIN subskill s ON s.id = e.subskill_id
      WHERE e.match_id IS NOT NULL ORDER BY e.match_id, e.t_ms`);
    return matchIds ? rows.filter((e) => matchIds.has(e.match_id)) : rows;
  }

  // ---------------------------------------------------------------- rang
  function rankNow() {
    const out = {};
    for (const queue of ['solo', 'flex']) {
      const r = one('SELECT * FROM rank_snapshot WHERE queue = ? ORDER BY taken_at DESC LIMIT 1', queue);
      if (r) out[queue] = { ...r, text: formatRank(r.tier, r.division), value: rankValue(r.tier, r.division, r.lp) };
    }
    return out;
  }

  /** Début de la saison classée (réglage `season_start`, 'YYYY-MM-DD'), défaut : saison 2026, 8 janvier. */
  function seasonStart() {
    const [y, m, d] = String(getSetting(db, 'season_start', '2026-01-08')).split('-').map(Number);
    return new Date(y, m - 1, d).getTime();
  }

  /**
   * Bilan de saison pour le CV, depuis le JSON des matchs (journal + parties chargées par syncSeason) :
   * par file (solo, flex) les parties, victoires, et par champion parties, victoires, KDA. Remakes exclus.
   */
  function seasonOverview() {
    const since = seasonStart();
    const puuid = one('SELECT puuid FROM profile WHERE id = 1')?.puuid;
    // firstMs : plus ancienne partie trouvée. L'API Riot ne renvoie pas les parties de plus de ~5 mois.
    const out = { since, firstMs: null, solo: { games: 0, wins: 0, champions: [] }, flex: { games: 0, wins: 0, champions: [] } };
    if (!puuid) return out;
    const rows = q('SELECT json, queue_id, game_start_ms FROM riot_match WHERE not_found = 0 AND json IS NOT NULL AND queue_id IN (420, 440) AND game_start_ms >= ?', since);
    const champs = { solo: new Map(), flex: new Map() };
    for (const r of rows) {
      const me = JSON.parse(r.json).info?.participants?.find((p) => p.puuid === puuid);
      if (!me || me.gameEndedInEarlySurrender) continue;
      const k = r.queue_id === 420 ? 'solo' : 'flex';
      out.firstMs = Math.min(out.firstMs ?? Infinity, r.game_start_ms);
      out[k].games++;
      out[k].wins += me.win ? 1 : 0;
      const c = champs[k].get(me.championName) ?? { key: me.championName, games: 0, wins: 0, kills: 0, deaths: 0, assists: 0 };
      c.games++; c.wins += me.win ? 1 : 0; c.kills += me.kills; c.deaths += me.deaths; c.assists += me.assists;
      champs[k].set(me.championName, c);
    }
    for (const k of ['solo', 'flex']) {
      out[k].champions = [...champs[k].values()].map((c) => ({ ...c, winrate: c.wins / c.games, kda: (c.kills + c.assists) / Math.max(1, c.deaths) })).sort((a, b) => b.games - a.games);
    }
    return out;
  }

  /**
   * Données du CV, par période : '20' (20 dernières), '30j', 'saison'. Parties de jungle en soloQ uniquement (journal).
   * Par période : stats moyennes, lecture de timeline (profil de jungle), LP gagnés (relevés de rang). Plus le meilleur rang relevé.
   */
  function cvData() {
    const jungle = loadGames({ queues: [420] }).filter((g) => g.stats.role === 'JUNGLE');
    const now = Date.now();
    const lpAt = (from) => {
      const r = q('SELECT tier, division, lp FROM rank_snapshot WHERE queue = ? AND taken_at >= ? ORDER BY taken_at', 'solo', from);
      return r.length > 1 ? rankValue(r.at(-1).tier, r.at(-1).division, r.at(-1).lp) - rankValue(r[0].tier, r[0].division, r[0].lp) : null;
    };
    const period = (games, from) => ({
      n: games.length, wins: games.filter((g) => g.win).length,
      stats: Object.fromEntries(Object.keys(agg.STATS).map((k) => [k, agg.statMean(games, k).value])),
      reading: readingSummary(games), lpDelta: lpAt(from ?? games.at(-1)?.game_start_ms ?? now),
    });
    const peak = {};
    for (const queue of ['solo', 'flex']) {
      const best = q('SELECT tier, division, lp FROM rank_snapshot WHERE queue = ? AND taken_at >= ?', queue, seasonStart())
        .reduce((b, r) => (!b || rankValue(r.tier, r.division, r.lp) > rankValue(b.tier, b.division, b.lp) ? r : b), null);
      if (best) peak[queue] = `${formatRank(best.tier, best.division)} ${best.lp} LP`;
    }
    const scrims = q('SELECT opponent, result FROM scrim');
    // Points forts : stats de la saison où l'écart avec le joueur de référence (le premier suivi) est le plus favorable.
    const ref = one('SELECT id, riot_id FROM ref_player ORDER BY id LIMIT 1');
    const refGames = ref ? loadRefGames(ref.id) : [];
    const mine = jungle.filter((g) => g.game_start_ms >= seasonStart());
    const strengths = !refGames.length || !mine.length ? [] : Object.entries(agg.STATS).filter(([k]) => k !== 'win').map(([k, st]) => {
      const me = agg.statMean(mine, k).value;
      const them = agg.statMean(refGames, k).value;
      if (me == null || them == null) return null;
      return { key: k, label: st.label, me, ref: them, score: ((me - them) / Math.max(Math.abs(them), 1)) * (st.higherBetter ? 1 : -1) };
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 3);
    return {
      strengths, refName: ref?.riot_id ?? null,
      periods: {
        20: period(jungle.slice(0, 20)),
        '30j': period(jungle.filter((g) => g.game_start_ms >= now - 30 * DAY), now - 30 * DAY),
        saison: period(jungle.filter((g) => g.game_start_ms >= seasonStart()), seasonStart()),
      },
      peak,
      scrims: { n: scrims.length, wins: scrims.filter((s) => s.result === 'V').length, losses: scrims.filter((s) => s.result === 'D').length, opponents: [...new Set(scrims.map((s) => s.opponent).filter((o) => o && !o.startsWith('À renseigner')))] },
    };
  }

  /** LP avant/après pour une partie classée ; null si un autre match de la même file s'intercale entre les deux relevés. */
  function lpForGame(g) {
    const queue = g.queue_id === 420 ? 'solo' : g.queue_id === 440 ? 'flex' : null;
    if (!queue) return null;
    const end = g.game_start_ms + g.duration_s * 1000;
    // Un relevé pris pendant la partie (synchro au chargement) a encore les LP d'avant : on compare donc à la fin de partie.
    const before = one('SELECT * FROM rank_snapshot WHERE queue = ? AND taken_at < ? ORDER BY taken_at DESC LIMIT 1', queue, end);
    const after = one('SELECT * FROM rank_snapshot WHERE queue = ? AND taken_at >= ? ORDER BY taken_at ASC LIMIT 1', queue, end);
    if (!before || !after) return null;
    // Plusieurs parties terminées entre deux relevés : le total est réparti à parts égales (shared = nombre de parties).
    const shared = 1 + one('SELECT COUNT(*) n FROM game WHERE queue_id = ? AND remake = 0 AND match_id <> ? AND game_start_ms + duration_s * 1000 > ? AND game_start_ms + duration_s * 1000 < ?', g.queue_id, g.match_id, before.taken_at, after.taken_at).n;
    const total = rankValue(after.tier, after.division, after.lp) - rankValue(before.tier, before.division, before.lp);
    return {
      before: `${formatRank(before.tier, before.division)} ${before.lp} LP`,
      after: `${formatRank(after.tier, after.division)} ${after.lp} LP`,
      delta: Math.round(total / shared),
      shared,
    };
  }

  function lpCurve(queue = 'solo', sinceMs = 0) {
    return q('SELECT taken_at, tier, division, lp FROM rank_snapshot WHERE queue = ? AND taken_at >= ? ORDER BY taken_at', queue, sinceMs)
      .map((r) => ({ at: r.taken_at, value: rankValue(r.tier, r.division, r.lp), tier: r.tier, text: `${formatRank(r.tier, r.division)} ${r.lp} LP` }));
  }

  // ---------------------------------------------------------------- erreurs
  function errorCatalog(filter = {}) {
    const games = loadGames(filter);
    const ids = new Set(games.map((g) => g.match_id));
    let errors = loadErrors(ids);
    const towers = new Map(games.map((g) => [g.match_id, g.stats?.firstTowerMs]));
    if (filter.part) errors = errors.filter((e) => gamePhase(e.t_ms, towers.get(e.match_id)) === filter.part);
    const types = q('SELECT t.*, a.name AS axis_name, s.name AS subskill_name FROM error_type t JOIN axis a ON a.id = t.axis_id LEFT JOIN subskill s ON s.id = t.subskill_id ORDER BY t.label');
    return agg.errorTypeStats(types, games, errors, threshold());
  }

  // ---------------------------------------------------------------- phases
  function activePhase() {
    return one("SELECT * FROM phase WHERE status = 'en_cours'") ?? null;
  }

  function evaluatePhase(phaseId) {
    const phase = one('SELECT * FROM phase WHERE id = ?', phaseId);
    if (!phase) return null;
    const games = loadGames();
    const ctx = { games, errors: loadErrors(new Set(games.map((g) => g.match_id))), rank: rankNow(), subskills: q('SELECT * FROM subskill'), axes: q('SELECT * FROM axis'), phase, now: Date.now() };
    const crit = q('SELECT * FROM phase_criterion WHERE phase_id = ? ORDER BY sort, id', phaseId).map((c) => {
      const r = agg.evaluateCriterion(c, ctx);
      // Date d'atteinte : notée la première fois que le critère est validé, conservée ensuite pour le bilan.
      if (r.met && !c.achieved_at && phase.status === 'en_cours') {
        c.achieved_at = Date.now();
        db.prepare('UPDATE phase_criterion SET achieved_at = ? WHERE id = ?').run(c.achieved_at, c.id);
      }
      return { ...c, ...r };
    });
    const focus = q(`SELECT f.*, a.name AS axis_name, s.name AS subskill_name, s.level AS subskill_level FROM phase_focus f
      LEFT JOIN axis a ON a.id = f.axis_id LEFT JOIN subskill s ON s.id = f.subskill_id WHERE f.phase_id = ?`, phaseId);
    const daysLeft = phase.target_date ? Math.ceil((new Date(phase.target_date).getTime() - Date.now()) / DAY) : null;
    return { phase, criteria: crit, met: crit.filter((c) => c.met).length, total: crit.length, focus, daysLeft };
  }

  /** Bilan de fin de phase, figé dans phase.review_json au moment de la clôture. */
  function phaseReview(phaseId) {
    const ev = evaluatePhase(phaseId);
    if (!ev) return null;
    const { phase } = ev;
    const from = phase.start_date ? new Date(phase.start_date).getTime() : 0;
    const to = phase.end_date ? new Date(phase.end_date).getTime() + DAY : Date.now();
    const games = loadGames({ from, to });
    const before = loadGames({ to: from });
    const ids = new Set(games.map((g) => g.match_id));
    const errAll = loadErrors();
    const catalog = errorCatalog({ from, to });
    const prevIds = new Set(before.map((g) => g.match_id));
    const hadBefore = new Set(errAll.filter((e) => prevIds.has(e.match_id)).map((e) => e.error_type_id));
    const during = new Set(errAll.filter((e) => ids.has(e.match_id)).map((e) => e.error_type_id));
    const firstRank = (queue) => one('SELECT * FROM rank_snapshot WHERE queue = ? AND taken_at >= ? ORDER BY taken_at LIMIT 1', queue, from);
    const lastRank = (queue) => one('SELECT * FROM rank_snapshot WHERE queue = ? AND taken_at < ? ORDER BY taken_at DESC LIMIT 1', queue, to);
    const fmt = (r) => (r ? `${formatRank(r.tier, r.division)} ${r.lp} LP` : '—');
    const levelAt = (subId, at) => one('SELECT level FROM subskill_level_log WHERE subskill_id = ? AND at <= ? ORDER BY at DESC LIMIT 1', subId, at)?.level;
    const subskills = q('SELECT s.*, a.name AS axis_name FROM subskill s JOIN axis a ON a.id = s.axis_id ORDER BY a.sort, s.sort');
    const sched = scheduleRange(from, to);
    return {
      phase,
      plannedDays: phase.start_date && phase.target_date ? Math.round((new Date(phase.target_date) - new Date(phase.start_date)) / DAY) : null,
      actualDays: phase.start_date ? Math.round((to - from) / DAY) : null,
      rank: ['solo', 'flex'].map((queue) => ({ queue, start: fmt(firstRank(queue)), end: fmt(lastRank(queue)) })),
      lpCurve: lpCurve('solo', from).filter((p) => p.at < to),
      games: games.length,
      winrate: games.length ? games.filter((g) => g.win).length / games.length : null,
      hoursByType: sched.hoursByType,
      respectRate: sched.respectRate,
      stats: Object.keys(agg.STATS).map((k) => ({ key: k, label: agg.STATS[k].label, before: agg.statMean(before.slice(0, 20), k).value, after: agg.statMean(games.slice(0, 20), k).value })),
      subskills: subskills.map((s) => ({ axis: s.axis_name, name: s.name, before: levelAt(s.id, from) ?? 'non_acquis', after: levelAt(s.id, to) ?? s.level })),
      errorsResolved: catalog.filter((c) => c.status === 'reglee' && hadBefore.has(c.id)).map((c) => c.label),
      errorsActive: catalog.filter((c) => c.status === 'active').map((c) => c.label),
      errorsNew: catalog.filter((c) => during.has(c.id) && !hadBefore.has(c.id)).map((c) => c.label),
      criteria: ev.criteria.map((c) => ({ label: c.label, met: c.met, achieved_at: c.achieved_at })),
    };
  }

  // ---------------------------------------------------------------- planning
  /** Modèle de la semaine : réglage `template_weeks` ({ 'YYYY-MM-DD': id }) s'il en fixe un, sinon modèle de la phase, sinon modèle actif. */
  function activeTemplateId(week = null) {
    const forced = week ? getSetting(db, 'template_weeks', {})[week] : null;
    if (forced && one('SELECT id FROM schedule_template WHERE id = ?', forced)) return forced;
    return activePhase()?.template_id ?? getSetting(db, 'active_template_id', null) ?? one('SELECT id FROM schedule_template ORDER BY id LIMIT 1')?.id ?? null;
  }

  function slotWindow(week, s) {
    const start = slotStartMs(week, s.weekday, s.start_min);
    return [start, start + s.duration_min * 60000];
  }

  /** Statut d'un créneau pour une semaine : ranked = automatique depuis les parties, autres = saisie manuelle. */
  function slotStatus(week, s, games, logs) {
    const [start, end] = slotWindow(week, s);
    const log = logs.find((l) => l.slot_id === s.id && l.week_start === week);
    if (s.type === 'ranked') {
      const n = games.filter((g) => RANKED.includes(g.queue_id) && g.game_start_ms >= start && g.game_start_ms < end).length;
      const target = s.target_games || 1;
      const status = n >= target ? 'fait' : n > 0 ? 'partiel' : end < Date.now() ? (log?.status ?? 'saute') : log?.status ?? null;
      return { status, games: n, auto: true, reason: log?.reason ?? null, start, end };
    }
    return { status: log?.status ?? null, auto: false, reason: log?.reason ?? null, actual_min: log?.actual_min ?? null, start, end };
  }

  function minutesDone(s, st) {
    if (st.status === 'fait') return st.actual_min ?? s.duration_min;
    if (st.status === 'partiel') return st.actual_min ?? 0; // durée réelle saisie à la validation
    return 0;
  }

  function scheduleRange(from, to) {
    const logs = q('SELECT * FROM slot_log');
    const games = q('SELECT match_id, game_start_ms, duration_s, queue_id FROM game WHERE remake = 0 AND game_start_ms >= ? AND game_start_ms < ?', from, to);
    const hoursByType = {};
    let score = 0;
    let count = 0;
    const byType = {};
    for (let w = weekStart(from); new Date(w).getTime() < to; w = isoDate(new Date(slotStartMs(w, 7, 0)))) {
      const tpl = activeTemplateId(w);
      const slots = tpl ? q('SELECT * FROM schedule_slot WHERE template_id = ?', tpl) : [];
      for (const s of slots) {
        const st = slotStatus(w, s, games, logs);
        if (st.end > Date.now() || st.start < from) continue;
        if (s.type !== 'ranked') hoursByType[s.type] = (hoursByType[s.type] ?? 0) + minutesDone(s, st) / 60;
        if (['repos'].includes(s.type)) continue;
        const v = st.status === 'fait' ? 1 : st.status === 'partiel' ? 0.5 : 0;
        score += v;
        count++;
        byType[s.type] = byType[s.type] ?? { score: 0, count: 0 };
        byType[s.type].score += v;
        byType[s.type].count++;
      }
    }
    // Heures de ranked = durée réelle des parties classées, dans un créneau ou non.
    hoursByType.ranked = games.filter((g) => RANKED.includes(g.queue_id)).reduce((a, g) => a + g.duration_s / 3600, 0);
    return { hoursByType, respectRate: count ? score / count : null, respectByType: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, v.score / v.count])) };
  }

  function scheduleWeek(week) {
    const tpl = activeTemplateId(week);
    const slots = tpl ? q('SELECT s.*, a.name AS axis_name, ss.name AS subskill_name FROM schedule_slot s LEFT JOIN axis a ON a.id = s.axis_id LEFT JOIN subskill ss ON ss.id = s.subskill_id WHERE template_id = ? ORDER BY weekday, start_min', tpl) : [];
    const from = slotStartMs(week, 0, 0);
    const to = slotStartMs(week, 7, 0);
    const games = q('SELECT match_id, game_start_ms, duration_s, queue_id FROM game WHERE remake = 0 AND game_start_ms >= ? AND game_start_ms < ?', from, to);
    const logs = q('SELECT * FROM slot_log WHERE week_start = ?', week);
    const phase = activePhase();
    const phaseStart = phase?.start_date ? new Date(phase.start_date).getTime() : null;
    return {
      week,
      templateId: tpl,
      slots: slots.map((s) => ({ ...s, ...slotStatus(week, s, games, logs) })),
      events: q('SELECT * FROM team_event WHERE at >= ? AND at < ? ORDER BY at', from, to),
      stats: scheduleRange(from, Math.min(to, Date.now())),
      phaseStats: phaseStart ? scheduleRange(phaseStart, Date.now()) : null,
    };
  }

  function nextSlot() {
    const now = Date.now();
    let best = null;
    for (const week of [weekStart(now), weekStart(now + 7 * DAY)]) {
      const tpl = activeTemplateId(week);
      const slots = tpl ? q('SELECT * FROM schedule_slot WHERE template_id = ?', tpl) : [];
      for (const s of slots) {
        const [start, end] = slotWindow(week, s);
        if (end > now && (!best || start < best.start)) best = { ...s, start, end, current: start <= now };
      }
    }
    return best;
  }

  /** Rattache une partie à la session en cours et au créneau dans lequel elle a commencé. */
  function assignGame(matchId) {
    const g = one('SELECT game_start_ms FROM game WHERE match_id = ?', matchId);
    if (!g) return;
    const session = one('SELECT * FROM play_session WHERE started_at <= ? AND (ended_at IS NULL OR ended_at >= ?) ORDER BY started_at DESC LIMIT 1', g.game_start_ms, g.game_start_ms);
    const week = weekStart(g.game_start_ms);
    const tpl = activeTemplateId(week);
    const slot = tpl ? q('SELECT * FROM schedule_slot WHERE template_id = ?', tpl).find((s) => {
      const [a, b] = slotWindow(week, s);
      return g.game_start_ms >= a && g.game_start_ms < b;
    }) : null;
    db.prepare('UPDATE game SET session_id = ?, slot_id = ? WHERE match_id = ?').run(session?.id ?? null, slot?.id ?? session?.slot_id ?? null, matchId);
  }

  // ---------------------------------------------------------------- axes
  function axesOverview() {
    const games = loadGames();
    const errors = loadErrors(new Set(games.map((g) => g.match_id)));
    const axes = q('SELECT * FROM axis ORDER BY sort, id');
    const subskills = q('SELECT * FROM subskill ORDER BY sort, id');
    const subErr = (id, n) => {
      const ids = new Set(games.slice(0, n).map((g) => g.match_id));
      return errors.filter((e) => e.subskill_id === id && ids.has(e.match_id)).length;
    };
    return {
      axes: agg.axisStats(axes, subskills, games, errors),
      subskills: subskills.map((s) => ({ ...s, errors20: subErr(s.id, 20), errorsPrev20: subErr(s.id, 40) - subErr(s.id, 20), errorsTotal: errors.filter((e) => e.subskill_id === s.id).length })),
      suggestions: agg.subskillSuggestions(subskills, games, errors, threshold()),
    };
  }

  // ---------------------------------------------------------------- journal
  function journalList(filter = {}) {
    // Autres files (ARAM, modes temporaires…) : gardées en base, jamais affichées.
    const shown = [...new Set([...RANKED, 0, ...getSetting(db, 'stat_queues', [420])])];
    const games = loadGames({ ...filter, queues: filter.queues ?? shown, includeRemakes: true });
    const counts = new Map(q('SELECT match_id, COUNT(*) n, SUM(severity = \'a_perdu\') lost FROM game_error WHERE match_id IS NOT NULL GROUP BY match_id').map((r) => [r.match_id, r]));
    return games.map((g) => ({ ...g, errorCount: counts.get(g.match_id)?.n ?? 0, lostCount: counts.get(g.match_id)?.lost ?? 0, lp: lpForGame(g) }));
  }

  function pendingJournal() {
    const since = getSetting(db, 'journal_since', 0);
    const queues = JSON.stringify([...getSetting(db, 'stat_queues', [420]), 0]); // fiches des scrims (file 0) à compléter aussi
    return one('SELECT COUNT(*) n FROM game WHERE journal_done = 0 AND remake = 0 AND queue_id IN (SELECT value FROM json_each(?)) AND game_start_ms >= ?', queues, since).n;
  }

  function gameDetail(matchId) {
    const g = one('SELECT * FROM game WHERE match_id = ?', matchId);
    if (!g) return null;
    const game = { ...g, stats: JSON.parse(g.stats_json), stats_json: undefined };
    return {
      game,
      lp: lpForGame(game),
      errors: q(`SELECT e.*, t.label AS type_label, t.code AS type_code, a.name AS axis_name, s.name AS subskill_name FROM game_error e
        JOIN error_type t ON t.id = e.error_type_id JOIN axis a ON a.id = e.axis_id LEFT JOIN subskill s ON s.id = e.subskill_id
        WHERE e.match_id = ? ORDER BY e.t_ms`, matchId),
      notes: q('SELECT * FROM review_note WHERE match_id = ? ORDER BY part, t_ms', matchId),
      session: g.session_id ? one('SELECT * FROM play_session WHERE id = ?', g.session_id) : null,
      slot: g.slot_id ? one('SELECT * FROM schedule_slot WHERE id = ?', g.slot_id) : null,
      matchup: one('SELECT * FROM matchup WHERE my_champion = ? AND opp_champion = ?', g.champion, g.opp_champion ?? ''),
      suggestions: suggestions(game),
    };
  }

  /** Erreurs proposées par l'analyse de la timeline, sans celles déjà acceptées ou rejetées. */
  function suggestions(game) {
    const recent = loadGames({ lastN: 20 }).map((x) => x.stats.jgCs10).filter((v) => v != null);
    const avg = recent.length >= 5 ? recent.reduce((a, b) => a + b, 0) / recent.length : null;
    const decided = new Set(q('SELECT key FROM suggestion_decision WHERE match_id = ?', game.match_id).map((r) => r.key));
    const types = new Map(q('SELECT id, code, label, axis_id, subskill_id FROM error_type WHERE archived = 0').map((t) => [t.code, t]));
    return suggestErrors(game.stats.an, game.stats, { avgJgCs10: avg })
      .filter((x) => !decided.has(x.key))
      .map((x) => ({ ...x, type: types.get(x.code) ?? null }));
  }

  // ---------------------------------------------------------------- stats et matchups
  function statsOverview(filter = {}) {
    const games = loadGames(filter);
    const half = (k, a, b) => agg.statMean(games.slice(a, b), k).value;
    const days = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
    const strip = (rows) => rows.map(({ list, ...r }) => r);
    return {
      count: games.length,
      means: Object.fromEntries(Object.keys(agg.STATS).map((k) => [k, { ...agg.statMean(games.slice(0, 20), k), prev: half(k, 20, 40), all: agg.statMean(games, k).value }])),
      // Ce qui sépare mes victoires de mes défaites, stat par stat.
      winLoss: Object.keys(agg.STATS).filter((k) => k !== 'win').map((k) => ({ key: k, win: agg.statMean(games.filter((g) => g.win), k).value, loss: agg.statMean(games.filter((g) => !g.win), k).value })),
      byChampion: strip(agg.groupWinrate(games, (g) => g.champion)),
      byMatchup: strip(agg.groupWinrate(games, (g) => (g.opp_champion ? `${g.champion}>${g.opp_champion}` : null))),
      byWeekday: strip(agg.groupWinrate(games, (g) => days[(new Date(g.game_start_ms).getDay() + 6) % 7])),
      byHour: strip(agg.groupWinrate(games, (g) => new Date(g.game_start_ms).getHours())).sort((a, b) => a.key - b.key),
      series: games.slice(0, 50).reverse().map((g) => ({ match_id: g.match_id, at: g.game_start_ms, win: g.win, ...Object.fromEntries(Object.keys(agg.STATS).map((k) => [k, agg.STATS[k].get(g) ?? null])) })),
    };
  }

  function matchupList(filter = {}) {
    const games = loadGames(filter);
    const errors = loadErrors(new Set(games.map((g) => g.match_id)));
    const sheets = q('SELECT * FROM matchup');
    const groups = agg.groupWinrate(games, (g) => (g.opp_champion ? `${g.champion}>${g.opp_champion}` : null));
    const keys = new Set([...groups.map((x) => x.key), ...sheets.map((s) => `${s.my_champion}>${s.opp_champion}`)]);
    return [...keys].map((key) => {
      const [my, opp] = key.split('>');
      const gr = groups.find((x) => x.key === key);
      const ids = new Set((gr?.list ?? []).map((g) => g.match_id));
      const errs = errors.filter((e) => ids.has(e.match_id));
      const top = [...agg.countBy(errs, 'type_label').entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      return {
        key, my_champion: my, opp_champion: opp, sheet: sheets.find((s) => s.my_champion === my && s.opp_champion === opp) ?? null,
        games: gr?.games ?? 0, winrate: gr?.winrate ?? null,
        goldDiff15: agg.statMean(gr?.list ?? [], 'goldDiff15').value, jgCsDiff15: agg.statMean(gr?.list ?? [], 'jgCsDiff15').value,
        topErrors: top.map(([label, n]) => ({ label, n })),
        activeErrors: errorCatalog({ champion: my, opp }).filter((c) => c.status === 'active').map((c) => ({ label: c.label, total: c.total })),
      };
    }).sort((a, b) => b.games - a.games);
  }

  function championStats(name) {
    const games = loadGames({ champion: name });
    const errors = loadErrors(new Set(games.map((g) => g.match_id)));
    const top = [...agg.countBy(errors, 'type_label').entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      games: games.length, winrate: games.length ? games.filter((g) => g.win).length / games.length : null,
      jgCs10: agg.statMean(games, 'jgCs10'), fullClear: agg.mean(games.map((g) => g.stats?.fullClearMs ?? null)),
      topErrors: top.map(([label, n]) => ({ label, n })),
    };
  }

  /** Comparaison de deux périodes pour une stat ou un type d'erreur (clé « err:<id> »). */
  function compare(key, a, b) {
    const val = (p) => {
      const games = loadGames({ from: new Date(p.from).getTime(), to: new Date(p.to).getTime() + DAY });
      if (key.startsWith('err:')) {
        const id = Number(key.slice(4));
        return { value: agg.rate(games, loadErrors(), (e) => e.error_type_id === id), n: games.length };
      }
      return { value: agg.statMean(games, key).value, n: games.length };
    };
    return { a: val(a), b: val(b) };
  }

  // ---------------------------------------------------------------- review
  function replayQueue() {
    const patchDays = getSetting(db, 'replay_days', 7);
    return q(`SELECT e.*, t.label AS type_label, g.champion, g.opp_champion, g.game_start_ms, g.game_version, g.replay_state, g.video_path, g.video_offset_ms, g.win
      FROM game_error e JOIN error_type t ON t.id = e.error_type_id JOIN game g ON g.match_id = e.match_id
      WHERE e.to_review = 1 AND e.reviewed = 0 ORDER BY g.game_start_ms DESC, e.t_ms`)
      .map((e) => ({ ...e, replayDaysLeft: Math.ceil((e.game_start_ms + patchDays * DAY - Date.now()) / DAY) }));
  }

  // ---------------------------------------------------------------- cartes
  const timeline = (id) => {
    const r = one('SELECT json FROM riot_timeline WHERE match_id = ?', id);
    return r ? JSON.parse(r.json) : null;
  };

  function mapGame(matchId) {
    const d = gameDetail(matchId);
    const tl = timeline(matchId);
    if (!d || !tl) return d ? { ...d, frames: [], events: [] } : null;
    const frames = tl.info.frames.map((f) => ({
      t: f.timestamp,
      p: Object.fromEntries(Object.entries(f.participantFrames ?? {}).map(([id, x]) => [id, { x: x.position?.x, y: x.position?.y, gold: x.totalGold, xp: x.xp, jg: x.jungleMinionsKilled, lvl: x.level }])),
    }));
    const keep = new Set(['CHAMPION_KILL', 'ELITE_MONSTER_KILL', 'BUILDING_KILL']);
    const events = tl.info.frames.flatMap((f) => f.events ?? []).filter((e) => keep.has(e.type)).map((e) => ({
      type: e.type, t: e.timestamp, x: e.position?.x, y: e.position?.y, killerId: e.killerId, victimId: e.victimId,
      assists: e.assistingParticipantIds ?? [], monsterType: e.monsterType, monsterSubType: e.monsterSubType, killerTeamId: e.killerTeamId,
      buildingType: e.buildingType, towerType: e.towerType, laneType: e.laneType, teamId: e.teamId,
    }));
    return { ...d, frames, events, tracks: tracks(tl) };
  }

  /** Position estimée (ligne droite entre deux frames) d'un participant à un instant. */
  function positionAt(tl, pid, t) {
    const fr = tl.info.frames;
    const i = Math.min(fr.length - 1, Math.max(0, Math.floor(t / 60000)));
    const a = fr[i]?.participantFrames?.[pid]?.position;
    const b = fr[i + 1]?.participantFrames?.[pid]?.position;
    if (!a) return null;
    if (!b) return a;
    const k = Math.min(1, Math.max(0, (t - fr[i].timestamp) / ((fr[i + 1].timestamp - fr[i].timestamp) || 60000)));
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }

  function mapDeaths(filter = {}) {
    const out = [];
    for (const g of loadGames(filter)) {
      const tl = timeline(g.match_id);
      if (!tl) continue;
      for (const f of tl.info.frames) for (const e of f.events ?? []) {
        if (e.type !== 'CHAMPION_KILL' || e.victimId !== g.stats.participantId || !e.position) continue;
        const part = gamePhase(e.timestamp, g.stats.firstTowerMs);
        if (filter.part && filter.part !== part) continue;
        out.push({ match_id: g.match_id, t: e.timestamp, x: e.position.x, y: e.position.y, part, champion: g.champion, opp: g.opp_champion, win: g.win });
      }
    }
    return out;
  }

  /** Positions à une minute donnée : les miennes et celles du jungler adverse, côté bleu/rouge. */
  function mapPresence({ minute = 3, side = null, ...filter } = {}) {
    const out = { me: [], opp: [] };
    for (const g of loadGames(filter)) {
      if (side && g.stats.teamId !== (side === 'bleu' ? 100 : 200)) continue;
      const tl = timeline(g.match_id);
      if (!tl) continue;
      const t = minute * 60000;
      const me = positionAt(tl, String(g.stats.participantId), t);
      if (me) out.me.push({ ...me, match_id: g.match_id, teamId: g.stats.teamId });
      const opp = g.stats.oppParticipantId && positionAt(tl, String(g.stats.oppParticipantId), t);
      if (opp) out.opp.push({ ...opp, match_id: g.match_id, champion: g.opp_champion });
    }
    return out;
  }

  /**
   * Heatmap de présence : positions échantillonnées toutes les 30 s entre `from` et `to` minutes, comptées sur une grille.
   * mirror : les parties côté rouge sont retournées pour être lues comme si tu jouais côté bleu.
   * Retourne { n, cells: [[col, row, part]] } avec part = fraction des échantillons tombés dans la case (rangée 0 = en haut).
   */
  function mapHeat({ from = 1.5, to = 8, who = 'me', side = null, mirror = true, grid = 40, ...filter } = {}) {
    const counts = new Map();
    let samples = 0;
    let games = 0;
    for (const g of filter.refId ? loadRefGames(filter.refId, filter) : loadGames(filter)) {
      if (side && g.stats.teamId !== (side === 'bleu' ? 100 : 200)) continue;
      const pid = who === 'opp' ? g.stats.oppParticipantId : g.stats.participantId;
      const tl = pid && timeline(g.match_id);
      if (!tl) continue;
      const flip = mirror && g.stats.teamId === 200;
      const end = Math.min(to * 60000, (tl.info.frames.at(-1)?.timestamp ?? 0));
      let used = false;
      for (let t = from * 60000; t <= end; t += 30000) {
        const p = positionAt(tl, String(pid), t);
        if (!p) continue;
        const x = flip ? MAP_SIZE - p.x : p.x;
        const y = flip ? MAP_SIZE - p.y : p.y;
        const col = Math.min(grid - 1, Math.max(0, Math.floor((x / MAP_SIZE) * grid)));
        const row = Math.min(grid - 1, Math.max(0, Math.floor((1 - y / MAP_SIZE) * grid)));
        counts.set(`${col},${row}`, (counts.get(`${col},${row}`) ?? 0) + 1);
        samples++;
        used = true;
      }
      if (used) games++;
    }
    return { n: games, samples, grid, cells: [...counts].map(([k, c]) => [...k.split(',').map(Number), c / samples]) };
  }

  /** Où étais-je quand un objectif a été pris (et une minute avant). filter.team : 'eux' | 'nous' | rien = les deux. */
  function mapObjectives(filter = {}) {
    const out = [];
    for (const g of loadGames(filter)) {
      const tl = timeline(g.match_id);
      if (!tl) continue;
      for (const f of tl.info.frames) for (const e of f.events ?? []) {
        if (e.type !== 'ELITE_MONSTER_KILL') continue;
        const ours = e.killerTeamId === g.stats.teamId;
        if ((filter.team === 'eux' && ours) || (filter.team === 'nous' && !ours)) continue;
        if (filter.monster && e.monsterType !== filter.monster) continue;
        // Un camp de larves = plusieurs kills en quelques secondes : compté une seule fois.
        if (out.some((o) => o.match_id === g.match_id && o.monsterType === e.monsterType && e.timestamp - o.t < 60000)) continue;
        const me = positionAt(tl, String(g.stats.participantId), e.timestamp);
        const me60 = positionAt(tl, String(g.stats.participantId), Math.max(0, e.timestamp - 60000));
        if (me) out.push({ match_id: g.match_id, t: e.timestamp, monsterType: e.monsterType, monsterSubType: e.monsterSubType ?? null, ours, obj: e.position, me, me60 });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- joueur de référence
  /** Résumé des analyses de timeline (premier clear, ganks, retours, objectifs) sur un lot de parties. */
  function readingSummary(games) {
    const an = games.map((g) => g.stats.an).filter(Boolean);
    const n = an.length;
    if (!n) return { n: 0 };
    const mean = (f) => { const v = an.map(f).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const ganks = an.flatMap((a) => a.ganks);
    const objs = an.flatMap((a) => a.objectives.filter((o) => o.t < 20 * 60000));
    const starts = {};
    for (const a of an) { const k = a.firstClear.startBuff ?? (a.firstClear.start ? 'autre' : 'inconnu'); starts[k] = (starts[k] ?? 0) + 1 / n; }
    return {
      n,
      starts,
      invade: an.filter((a) => a.firstClear.invade).length / n,
      lv3Ms: mean((a) => a.firstClear.lv3Ms),
      firstActionMs: mean((a) => a.firstClear.firstActionMs),
      ganksPerGame: ganks.length / n,
      gankKill: ganks.length ? ganks.filter((g) => g.result.startsWith('kill')).length / ganks.length : null,
      gankDeath: ganks.length ? ganks.filter((g) => g.result.endsWith('mort')).length / ganks.length : null,
      backsBeforeObj: mean((a) => a.backs.filter((b) => b.beforeEnemyObjective).length),
      objPrepared: objs.length ? objs.filter((o) => o.dist60 >= 0 && o.dist60 < 3000).length / objs.length : null,
      deathsEnemyJungle15: mean((a) => a.deaths.filter((d) => d.t < 15 * 60000 && d.zone === 'jungle ennemie').length),
    };
  }

  /** Moi contre un joueur de référence : mêmes stats, mêmes définitions. champion : filtre facultatif (les deux côtés). */
  function refCompare(refId, { lastN = 20, champion } = {}) {
    const mine = loadGames({ lastN, champion });
    const ref = loadRefGames(refId, { champion });
    const pick = (games) => Object.fromEntries(Object.keys(agg.STATS).map((k) => [k, agg.statMean(games, k).value]));
    return {
      me: { n: mine.length, stats: pick(mine), reading: readingSummary(mine) },
      ref: { n: ref.length, stats: pick(ref), reading: readingSummary(ref), champions: strip(agg.groupWinrate(ref, (g) => g.champion)) },
    };
  }
  const strip = (rows) => rows.map(({ list, ...r }) => r);

  // ---------------------------------------------------------------- bilan de la semaine
  /**
   * Bilan d'une semaine (lundi ISO) comparée à la précédente : parties, LP, stats clés, erreurs en hausse / en baisse,
   * respect du planning, et un texte prêt à coller dans une IA.
   */
  function weeklyReport(week) {
    const from = slotStartMs(week, 0, 0);
    const to = slotStartMs(week, 7, 0);
    const games = loadGames({ from, to });
    const prev = loadGames({ from: from - 7 * DAY, to: from });
    const errors = loadErrors();
    const types = q('SELECT id, label FROM error_type WHERE archived = 0');
    const errRows = types.map((t) => ({ label: t.label, now: agg.rate(games, errors, (e) => e.error_type_id === t.id), prev: agg.rate(prev, errors, (e) => e.error_type_id === t.id) }))
      .filter((r) => r.now || r.prev).map((r) => ({ ...r, delta: (r.now ?? 0) - (r.prev ?? 0) })).sort((a, b) => b.delta - a.delta);
    const keys = ['jgCs10', 'jgCsDiff15', 'goldDiff15', 'kp15', 'deaths15', 'visionPerMin'];
    const stats = keys.map((k) => ({ key: k, label: agg.STATS[k].label, now: agg.statMean(games, k).value, prev: agg.statMean(prev, k).value }));
    const lp = lpCurve('solo', 0).filter((p) => p.at < to);
    const before = [...lp].reverse().find((p) => p.at < from) ?? null;
    const after = lp.at(-1) ?? null;
    const planning = scheduleRange(from, Math.min(to, Date.now()));
    const wins = games.filter((g) => g.win).length;
    const f = (k, v) => (v == null ? '—' : agg.STATS[k].pct ? `${Math.round(v * 100)}%` : (Math.round(v * 10) / 10).toString());
    const lines = [
      `Bilan de la semaine du ${week} (soloQ, jungle). Compare à la semaine précédente.`,
      `Parties : ${games.length} (${wins}V ${games.length - wins}D) · semaine précédente : ${prev.length}.`,
      `Rang : ${before?.text ?? '—'} → ${after?.text ?? '—'}.`,
      `Respect du planning : ${planning.respectRate == null ? '—' : `${Math.round(planning.respectRate * 100)}%`}.`,
      'Stats (cette semaine / précédente) :',
      ...stats.map((s) => `- ${s.label} : ${f(s.key, s.now)} / ${f(s.key, s.prev)}`),
      'Erreurs par partie (cette semaine / précédente) :',
      ...errRows.map((r) => `- ${r.label} : ${(r.now ?? 0).toFixed(2)} / ${(r.prev ?? 0).toFixed(2)}`),
      '',
      'Question : que retiens-tu de cette semaine, et sur quelles 2 erreurs dois-je me concentrer la semaine prochaine ?',
    ];
    return {
      week, from, to,
      games: games.length, wins, prevGames: prev.length,
      lp: { before, after, delta: before && after ? after.value - before.value : null },
      stats, errors: errRows, planning,
      text: lines.join('\n'),
    };
  }

  // ---------------------------------------------------------------- accueil
  function dashboard() {
    const ph = activePhase();
    const ev = ph ? evaluatePhase(ph.id) : null;
    const rank = rankNow();
    const weekAgo = one("SELECT * FROM rank_snapshot WHERE queue = 'solo' AND taken_at <= ? ORDER BY taken_at DESC LIMIT 1", Date.now() - 7 * DAY);
    const games = loadGames();
    const cat = errorCatalog();
    const statCard = (k) => ({ value: agg.statMean(games.slice(0, 20), k).value, prev: agg.statMean(games.slice(20, 40), k).value, n: Math.min(20, games.length) });
    const last20 = journalList({ queues: [420], lastN: 20 }).filter((g) => !g.remake).reverse();
    return {
      phase: ev,
      rank,
      lp7d: rank.solo && weekAgo ? rank.solo.value - rankValue(weekAgo.tier, weekAgo.division, weekAgo.lp) : null,
      jgCs10: statCard('jgCs10'),
      kp15: statCard('kp15'),
      errorsActive: cat.filter((c) => c.status === 'active').length,
      errorsResolved: cat.filter((c) => c.status === 'reglee').length,
      lpGames: last20.map((g) => ({ match_id: g.match_id, win: g.win, delta: g.lp?.delta ?? null, champion: g.champion })),
      frequentErrors: cat.filter((c) => c.status === 'active').sort((a, b) => (b.freq20 ?? 0) - (a.freq20 ?? 0)).slice(0, 5),
      nextSlot: nextSlot(),
      replayCount: replayQueue().length,
      pendingJournal: pendingJournal(),
      session: one('SELECT * FROM play_session WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1') ?? null,
      lastSyncAt: getSetting(db, 'last_sync_at', null),
    };
  }

  // ---------------------------------------------------------------- recherche
  function search(text) {
    const s = String(text ?? '').trim().replace(/^#/, '');
    if (s.length < 2) return [];
    const like = `%${s.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
    const rows = (sql) => q(sql, { like });
    const L = (col) => `${col} LIKE @like ESCAPE '\\'`;
    return [
      ...rows(`SELECT match_id AS id, champion || ' > ' || IFNULL(opp_champion, '?') AS title, comment AS detail, game_start_ms AS at FROM game WHERE ${L('comment')} OR ${L('tags')} OR ${L('champion')} OR ${L('opp_champion')} ORDER BY game_start_ms DESC LIMIT 20`).map((r) => ({ ...r, kind: 'partie' })),
      ...rows(`SELECT e.id, e.match_id, e.t_ms, t.label AS title, e.comment AS detail FROM game_error e JOIN error_type t ON t.id = e.error_type_id WHERE ${L('e.comment')} OR ${L('e.tags')} OR ${L('t.label')} LIMIT 20`).map((r) => ({ ...r, kind: 'erreur' })),
      ...rows(`SELECT id, match_id, t_ms, substr(text, 1, 80) AS title, NULL AS detail FROM review_note WHERE ${L('text')} OR ${L('tags')} LIMIT 20`).map((r) => ({ ...r, kind: 'note' })),
      ...rows(`SELECT id, axis_id, title, notes AS detail FROM resource WHERE ${L('title')} OR ${L('notes')} OR ${L('tags')} LIMIT 20`).map((r) => ({ ...r, kind: 'ressource' })),
      ...rows(`SELECT id, name AS title, notes AS detail FROM axis WHERE ${L('name')} OR ${L('notes')} LIMIT 10`).map((r) => ({ ...r, kind: 'axe' })),
      ...rows(`SELECT id, axis_id, name AS title, mastery_def AS detail FROM subskill WHERE ${L('name')} OR ${L('mastery_def')} LIMIT 10`).map((r) => ({ ...r, kind: 'sous_competence' })),
      ...rows(`SELECT id, my_champion || ' > ' || opp_champion AS title, notes AS detail FROM matchup WHERE ${L('my_champion')} OR ${L('opp_champion')} OR ${L('notes')} OR ${L('early_plan')} LIMIT 10`).map((r) => ({ ...r, kind: 'matchup' })),
      ...rows(`SELECT id, name AS title, notes AS detail FROM champion WHERE ${L('name')} OR ${L('notes')} LIMIT 10`).map((r) => ({ ...r, kind: 'champion' })),
    ];
  }

  // ---------------------------------------------------------------- export IA
  /** scope : { kind: 'lastN'|'phase'|'period'|'champion'|'axis', n, phaseId, from, to, champion, axisId } */
  function aiExport(scope = {}, question = '') {
    const filter = {};
    let label = '';
    if (scope.kind === 'phase') { filter.phaseId = scope.phaseId; label = `phase « ${one('SELECT name FROM phase WHERE id = ?', scope.phaseId)?.name ?? '?'} »`; }
    else if (scope.kind === 'period') { filter.from = new Date(scope.from).getTime(); filter.to = new Date(scope.to).getTime() + DAY; label = `du ${scope.from} au ${scope.to}`; }
    else if (scope.kind === 'champion') { filter.champion = scope.champion; filter.lastN = scope.n || 50; label = `${scope.champion}, ${filter.lastN} dernières parties`; }
    else { filter.lastN = scope.n || 20; label = `${filter.lastN} dernières parties`; }
    if (scope.kind === 'axis') label += `, axe « ${one('SELECT name FROM axis WHERE id = ?', scope.axisId)?.name ?? '?'} »`;
    const games = loadGames(filter);
    const ids = new Set(games.map((g) => g.match_id));
    let errors = loadErrors(ids);
    let axes = q('SELECT * FROM axis ORDER BY sort, id');
    if (scope.kind === 'axis') { errors = errors.filter((e) => e.axis_id === scope.axisId); axes = axes.filter((a) => a.id === scope.axisId); }
    const subs = q('SELECT * FROM subskill ORDER BY sort, id');
    const profile = one('SELECT * FROM profile WHERE id = 1') ?? {};
    const rank = rankNow();
    const ph = activePhase();
    const ev = ph ? evaluatePhase(ph.id) : null;
    const usedTypes = new Set(errors.map((e) => e.error_type_id));
    const catalog = errorCatalog(filter).filter((c) => usedTypes.has(c.id));
    const matchups = matchupList(filter).filter((m) => m.games > 0).slice(0, 10).map((m) => ({ key: m.key, games: m.games, winrate: m.winrate, goldDiff15: m.goldDiff15, topError: m.topErrors[0]?.label }));
    const text = buildAiText({
      question, scopeLabel: label,
      profile: { riotId: profile.game_name ? `${profile.game_name}#${profile.tag_line}` : null, region: profile.region, role: profile.role_main, peak: profile.peak_rank },
      ranks: [rank.solo && `SoloQ ${rank.solo.text} ${rank.solo.lp} LP`, rank.flex && `Flex ${rank.flex.text} ${rank.flex.lp} LP`].filter(Boolean),
      pool: q("SELECT name, status FROM champion WHERE status <> 'abandonne' ORDER BY sort, id").map((c) => `${c.name} (${c.status})`),
      phase: ev && { name: ev.phase.name, start_date: ev.phase.start_date, target_date: ev.phase.target_date, criteria: ev.criteria },
      axes: axes.map((a) => ({ name: a.name, subskills: subs.filter((s) => s.axis_id === a.id) })),
      games,
      errors: errors.map((e) => ({ match_id: e.match_id, t_ms: e.t_ms, code: e.type_code, label: e.type_label, axis: e.axis_name, subskill: e.subskill_name, severity: e.severity, comment: e.comment })),
      recurring: catalog,
      matchups,
    });
    return { text, size: textSize(text) };
  }

  return {
    loadGames, loadErrors, rankNow, lpForGame, lpCurve, errorCatalog, activePhase, evaluatePhase, phaseReview,
    scheduleWeek, scheduleRange, nextSlot, assignGame, axesOverview, journalList, pendingJournal, gameDetail, refCompare, readingSummary, weeklyReport,
    statsOverview, matchupList, championStats, compare, replayQueue, mapGame, mapDeaths, mapPresence, mapHeat, mapObjectives,
    dashboard, search, aiExport, activeTemplateId, seasonStart, seasonOverview, cvData,
  };
}

module.exports = { createServices };
