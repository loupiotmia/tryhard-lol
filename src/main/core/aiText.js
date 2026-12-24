// Export texte compact pour une IA. Jamais de clé API ici.

const { mmss } = require('./time');

const LEVEL_FR = { non_acquis: 'non acquis', en_cours: 'en cours', acquis: 'acquis', automatique: 'automatique' };
const SEV = { mineure: 'm', couteuse: 'c', a_perdu: 'P' };
const TREND = { hausse: 'en hausse', baisse: 'en baisse', stable: 'stable' };

const dash = (v) => (v == null ? '—' : v);
const signed = (v) => (v == null ? '—' : v > 0 ? `+${Math.round(v)}` : v < 0 ? `−${Math.abs(Math.round(v))}` : '0');
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const dec = (v, n = 2) => (v == null ? '—' : v.toFixed(n).replace('.', ','));

function shortDate(ms) {
  const d = new Date(ms);
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function buildAiText(d) {
  const out = [];
  out.push(`Q: ${d.question?.trim() || 'Quelles sont mes 3 priorités pour les 2 prochaines semaines ?'}`, '');

  const codes = [...new Map(d.errors.map((e) => [e.code, e.label])).entries()];
  out.push('## Légende',
    'Parties: date|champ>adv|R(V/D)|durée|KDA|CS10|dCS10|dOr15|dXP15|KP15|M15',
    'CS10=CS jungle à 10 min · dX=écart moi−jungler adverse · KP15=participation kills <15 min · M15=morts <15 min',
    'Gravité: m=mineure c=coûteuse P=a perdu la partie · —=donnée indisponible');
  if (codes.length) out.push(`Codes erreurs: ${codes.map(([c, l]) => `${c}=${l}`).join(' · ')}`);
  out.push(`Portée: ${d.scopeLabel}`, '');

  const p = d.profile ?? {};
  out.push('## Profil', [p.riotId, p.region, p.role, ...(d.ranks ?? []), p.peak && `Peak ${p.peak}`, d.pool?.length && `Pool: ${d.pool.join(', ')}`].filter(Boolean).join(' · '), '');

  if (d.phase) {
    const met = d.phase.criteria.filter((c) => c.met).length;
    out.push('## Phase active', `${d.phase.name} · ${dash(d.phase.start_date)} → ${dash(d.phase.target_date)} · ${met}/${d.phase.criteria.length} critères`);
    if (d.phase.criteria.length) out.push(d.phase.criteria.map((c) => `[${c.met ? 'x' : ' '}] ${c.label}`).join('  '));
    out.push('');
  }

  if (d.axes?.length) {
    out.push('## Axes');
    for (const a of d.axes) out.push(`${a.name}: ${a.subskills.map((s) => `${s.name}=${LEVEL_FR[s.level] ?? s.level}`).join(' · ') || '—'}`);
    out.push('');
  }

  out.push(`## Parties (${d.games.length})`);
  d.games.forEach((g, i) => {
    const s = g.stats ?? {};
    out.push(`#${i + 1} ${shortDate(g.game_start_ms)}|${g.champion}>${dash(g.opp_champion)}|${g.win ? 'V' : 'D'}|${mmss(g.duration_s * 1000)}|${s.kills}/${s.deaths}/${s.assists}|${dash(s.jgCs10)}|${signed(s.jgCsDiff10)}|${signed(s.goldDiff15)}|${signed(s.xpDiff15)}|${pct(s.kp15)}|${dash(s.deaths15)}`);
  });
  out.push('');

  const num = new Map(d.games.map((g, i) => [g.match_id, i + 1]));
  out.push(`## Erreurs (${d.errors.length})`);
  for (const e of d.errors) {
    const where = [e.axis, e.subskill].filter(Boolean).join('/');
    out.push(`#${num.get(e.match_id) ?? '?'} ${mmss(e.t_ms)} ${e.code} ${SEV[e.severity] ?? e.severity} ${where}${e.comment ? ` — ${e.comment.replace(/\s+/g, ' ').trim()}` : ''}`);
  }
  out.push('');

  const rec = (d.recurring ?? []).filter((r) => r.total > 0);
  if (rec.length) {
    out.push('## Erreurs récurrentes');
    for (const r of rec) {
      const status = r.status === 'reglee' ? `réglée depuis ${r.streak} parties` : 'active';
      out.push(`${r.code}: ${r.total} occ · ${dec(r.freq20)}/partie sur 20 (${dec(r.freq50)} sur 50) · ${TREND[r.trend] ?? 'tendance —'} · ${status}`);
    }
    out.push('');
  }

  if (d.matchups?.length) {
    out.push('## Matchups');
    for (const m of d.matchups) out.push(`${m.key}: ${m.games} parties · ${pct(m.winrate)} · dOr15 moyen ${signed(m.goldDiff15)}${m.topError ? ` · erreur principale ${m.topError}` : ''}`);
  }

  return out.join('\n').trimEnd() + '\n';
}

/** Taille affichée sous le bouton. Limite : tokens ≈ caractères / 4, suffisant pour savoir si ça tient dans un message. */
function textSize(text) {
  const chars = text.length;
  const tokens = Math.ceil(chars / 4);
  return { chars, tokens, tooBig: tokens > 30000 };
}

module.exports = { buildAiText, textSize };
