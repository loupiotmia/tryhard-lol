// Analyses pures sur l'historique : compteurs d'erreurs, statut réglée/active, axes, critères de phase.
// Entrées : games triées de la plus récente à la plus ancienne, déjà filtrées (classées, hors remakes).
// Chaque game : { match_id, game_start_ms, win, champion, opp_champion, stats }. Erreurs : { match_id, error_type_id, subskill_id, axis_id, severity }.

const { rankValue, formatRank } = require('./rank');

const LEVELS = ['non_acquis', 'en_cours', 'acquis', 'automatique'];
const SEVERITY_WEIGHT = { mineure: 1, couteuse: 3, a_perdu: 5 };

const STATS = {
  win: { label: 'Winrate', get: (g) => (g.win ? 1 : 0), pct: true, higherBetter: true },
  jgCs10: { label: 'CS jungle 10\'', get: (g) => g.stats?.jgCs10, higherBetter: true },
  jgCs15: { label: 'CS jungle 15\'', get: (g) => g.stats?.jgCs15, higherBetter: true },
  jgCsDiff10: { label: 'Écart CS jungle 10\'', get: (g) => g.stats?.jgCsDiff10, signed: true, higherBetter: true },
  jgCsDiff15: { label: 'Écart CS jungle 15\'', get: (g) => g.stats?.jgCsDiff15, signed: true, higherBetter: true },
  goldDiff10: { label: 'Écart or 10\'', get: (g) => g.stats?.goldDiff10, signed: true, higherBetter: true },
  goldDiff15: { label: 'Écart or 15\'', get: (g) => g.stats?.goldDiff15, signed: true, higherBetter: true },
  xpDiff15: { label: 'Écart XP 15\'', get: (g) => g.stats?.xpDiff15, signed: true, higherBetter: true },
  levelDiff15: { label: 'Écart niveau 15\'', get: (g) => g.stats?.levelDiff15, signed: true, higherBetter: true },
  kp15: { label: 'KP avant 15\'', get: (g) => g.stats?.kp15, pct: true, higherBetter: true },
  deaths15: { label: 'Morts avant 15\'', get: (g) => g.stats?.deaths15, higherBetter: false },
  visionPerMin: { label: 'Vision / min', get: (g) => g.stats?.visionPerMin, decimals: 2, higherBetter: true },
};

/** Moyenne en ignorant les null ; n = nombre de valeurs utilisées. */
function mean(values) {
  const v = values.filter((x) => typeof x === 'number' && !Number.isNaN(x));
  return { value: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, n: v.length, of: values.length };
}

function statMean(games, key) {
  return mean(games.map(STATS[key].get));
}

function countBy(errors, key) {
  const m = new Map();
  for (const e of errors) m.set(e[key], (m.get(e[key]) ?? 0) + 1);
  return m;
}

function trend(recent, previous) {
  if (recent == null || previous == null) return null;
  const d = recent - previous;
  return Math.abs(d) < 1e-9 ? 'stable' : d > 0 ? 'hausse' : 'baisse';
}

/** Occurrences par partie d'un filtre d'erreurs sur une tranche de parties. */
function rate(games, errors, pred) {
  if (!games.length) return null;
  const ids = new Set(games.map((g) => g.match_id));
  return errors.filter((e) => ids.has(e.match_id) && pred(e)).length / games.length;
}

/** Statut, compteurs, tendance et séries par type d'erreur. */
function errorTypeStats(types, games, errors, threshold = 15) {
  const idx = new Map(games.map((g, i) => [g.match_id, i])); // 0 = plus récente
  return types.map((t) => {
    const mine = errors.filter((e) => e.error_type_id === t.id && idx.has(e.match_id));
    const positions = [...new Set(mine.map((e) => idx.get(e.match_id)))].sort((a, b) => a - b);
    const pred = (e) => e.error_type_id === t.id;
    const lastIdx = positions[0];
    const since = lastIdx == null ? games.length : lastIdx; // parties d'affilée sans l'erreur (série en cours)
    let record = since;
    for (let i = 1; i < positions.length; i++) record = Math.max(record, positions[i] - positions[i - 1] - 1);
    if (positions.length) record = Math.max(record, games.length - 1 - positions[positions.length - 1]);
    const status = !positions.length ? 'jamais' : since >= threshold ? 'reglee' : 'active';
    return {
      ...t,
      total: mine.length,
      freq10: rate(games.slice(0, 10), errors, pred),
      freq20: rate(games.slice(0, 20), errors, pred),
      freq50: rate(games.slice(0, 50), errors, pred),
      trend: games.length >= 20 ? trend(rate(games.slice(0, 10), errors, pred), rate(games.slice(10, 20), errors, pred)) : null,
      cost: mine.reduce((a, e) => a + (SEVERITY_WEIGHT[e.severity] ?? 1), 0),
      status,
      streak: since,
      record,
    };
  });
}

const levelIndex = (l) => Math.max(0, LEVELS.indexOf(l));

/** Niveau global d'un axe = moyenne des niveaux de ses sous-compétences, en % (0 = tout non acquis, 100 = tout automatique). */
function axisLevel(subskills) {
  return subskills.length ? Math.round((subskills.reduce((a, s) => a + levelIndex(s.level), 0) / (subskills.length * 3)) * 100) : null;
}

function axisStats(axes, subskills, games, errors) {
  return axes.map((a) => {
    const subs = subskills.filter((s) => s.axis_id === a.id);
    const pred = (e) => e.axis_id === a.id;
    const last20 = games.slice(0, 20);
    const ids = new Set(last20.map((g) => g.match_id));
    return {
      ...a,
      level: axisLevel(subs),
      errors20: errors.filter((e) => ids.has(e.match_id) && pred(e)).length,
      trend: games.length >= 20 ? trend(rate(games.slice(0, 10), errors, pred), rate(games.slice(10, 20), errors, pred)) : null,
    };
  });
}

/**
 * Suggestions de changement de niveau, jamais appliquées sans validation :
 * monter si aucune erreur liée depuis `threshold` parties ; redescendre (acquis ou automatique) si une erreur liée
 * apparaît dans au moins 3 des 5 dernières parties (une erreur isolée peut être un choix défendable).
 */
function subskillSuggestions(subskills, games, errors, threshold = 15) {
  const idx = new Map(games.map((g, i) => [g.match_id, i]));
  const out = [];
  for (const s of subskills) {
    const pos = errors.filter((e) => e.subskill_id === s.id && idx.has(e.match_id)).map((e) => idx.get(e.match_id));
    if (!pos.length) continue;
    const last = Math.min(...pos);
    const li = levelIndex(s.level);
    if (last >= threshold && li < 3) out.push({ subskill_id: s.id, name: s.name, from: s.level, to: LEVELS[li + 1], reason: `Aucune erreur liée depuis ${last} parties` });
    else if (li >= 2 && new Set(pos.filter((p) => p < 5)).size >= 3) out.push({ subskill_id: s.id, name: s.name, from: s.level, to: LEVELS[li - 1], reason: 'Erreur liée dans 3 des 5 dernières parties' });
  }
  return out;
}

const OPS = { '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '<': (a, b) => a < b };

/**
 * Évalue un critère de phase. ctx : { games (desc, depuis toujours), errors, rank: {solo:{tier,division,lp}, flex}, subskills, axes, phase, now }.
 * Retourne { met, value, target } ; value/target sont des textes courts déjà formatés.
 */
function evaluateCriterion(c, ctx) {
  const p = typeof c.params === 'string' ? JSON.parse(c.params || '{}') : c.params ?? {};
  const scopeGames = () => {
    let g = ctx.games;
    if (p.sincePhaseStart && ctx.phase?.start_date) g = g.filter((x) => x.game_start_ms >= new Date(ctx.phase.start_date).getTime());
    if (p.period === 'week') g = g.filter((x) => x.game_start_ms >= ctx.now - 7 * 86400000);
    if (p.lastN) g = g.slice(0, p.lastN);
    return g;
  };
  switch (c.kind) {
    case 'manuel':
      return { met: !!c.done, value: c.done ? 'fait' : 'à faire', target: '' };
    case 'rang': {
      const r = ctx.rank?.[p.queue ?? 'solo'];
      const cur = r ? rankValue(r.tier, r.division, 0) : null;
      const goal = rankValue(p.tier, p.division, 0);
      return { met: cur != null && goal != null && cur >= goal, value: r ? formatRank(r.tier, r.division) : '—', target: formatRank(p.tier, p.division) };
    }
    case 'parties': {
      const n = scopeGames().length;
      return { met: n >= p.count, value: String(n), target: String(p.count) };
    }
    case 'niveau_sous_comp': {
      const s = ctx.subskills.find((x) => x.id === p.subskill_id);
      return { met: !!s && levelIndex(s.level) >= levelIndex(p.level), value: s?.level ?? '—', target: p.level };
    }
    case 'niveau_axe': {
      const lvl = axisLevel(ctx.subskills.filter((x) => x.axis_id === p.axis_id));
      return { met: lvl != null && lvl >= p.min, value: lvl == null ? '—' : `${lvl}%`, target: `${p.min}%` };
    }
    case 'frequence_erreur': {
      const g = ctx.games.slice(0, p.lastN ?? 20);
      const r = rate(g, ctx.errors, (e) => e.error_type_id === p.error_type_id);
      // Pas assez de parties : le critère ne peut pas être validé.
      return { met: r != null && g.length >= (p.lastN ?? 20) && r < p.max, value: r == null ? '—' : r.toFixed(2), target: `< ${p.max}` };
    }
    case 'stat': {
      const st = STATS[p.stat];
      const g = scopeGames();
      if (!st || !g.length) return { met: false, value: '—', target: '' };
      if (p.share != null) {
        const vals = g.map(st.get).filter((v) => v != null);
        const ok = vals.filter((v) => OPS[p.op](v, p.value)).length;
        const share = vals.length ? ok / vals.length : 0;
        return { met: vals.length > 0 && share >= p.share, value: `${Math.round(share * 100)}%`, target: `${Math.round(p.share * 100)}%` };
      }
      const m = mean(g.map(st.get)).value;
      return { met: m != null && OPS[p.op](m, p.value), value: m == null ? '—' : String(Math.round(m * 100) / 100), target: `${p.op} ${p.value}` };
    }
    default:
      return { met: false, value: '—', target: '' };
  }
}

/** Winrate et nombre de parties par clé (champion, matchup, jour, heure…). */
function groupWinrate(games, keyFn) {
  const m = new Map();
  for (const g of games) {
    const k = keyFn(g);
    if (k == null) continue;
    const x = m.get(k) ?? { key: k, games: 0, wins: 0, list: [] };
    x.games++;
    x.wins += g.win ? 1 : 0;
    x.list.push(g);
    m.set(k, x);
  }
  return [...m.values()].map((x) => ({ ...x, winrate: x.wins / x.games })).sort((a, b) => b.games - a.games);
}

module.exports = { LEVELS, SEVERITY_WEIGHT, STATS, mean, statMean, countBy, errorTypeStats, axisLevel, axisStats, subskillSuggestions, evaluateCriterion, groupWinrate, rate };
