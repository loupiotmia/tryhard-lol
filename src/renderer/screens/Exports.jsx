// Exports : classeur Excel mis en forme, texte compact pour une IA.

import { useEffect, useState } from 'react';
import { Page, Panel } from '../components/ui.jsx';
import { useLoad, useAction, useStore } from '../lib/store.jsx';
import { champ, isoDate, weekStart, pct, num } from '../lib/format.js';

const QUESTIONS = [
  'Quelles sont mes 3 priorités pour les 2 prochaines semaines ?',
  'Quelles erreurs reviennent le plus et quel exercice me proposes-tu pour chacune ?',
  'Qu\'est-ce qui différencie mes victoires de mes défaites dans ces parties ?',
  'Mon early game (avant 15 min) est-il au niveau du rang visé ? Où je perds le plus ?',
  'Dans quels matchups je dois changer mon plan de début de partie ?',
];

export default function Exports() {
  const act = useAction();
  const { notify } = useStore();
  const { data } = useLoad(async () => ({
    phases: await window.api.crud.list('phase'), axes: await window.api.crud.list('axis'), pool: await window.api.crud.list('champion'),
    custom: await window.api.settings.get('ai_questions', []),
  }), []);
  const [xl, setXl] = useState({ kind: 'all', phaseId: '', from: isoDate(Date.now() - 30 * 864e5), to: isoDate(Date.now()) });
  const [ai, setAi] = useState({ kind: 'lastN', n: 20, phaseId: '', from: isoDate(Date.now() - 14 * 864e5), to: isoDate(Date.now()), champion: '', axisId: '' });
  const [question, setQuestion] = useState(QUESTIONS[0]);
  const [out, setOut] = useState(null);

  const aiScope = { kind: ai.kind, n: Number(ai.n) || 20, phaseId: Number(ai.phaseId) || null, from: ai.from, to: ai.to, champion: ai.champion || null, axisId: Number(ai.axisId) || null };
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => window.api.sv('aiExport', aiScope, question).then((r) => alive && setOut(r)).catch(() => {}), 150);
    return () => { alive = false; clearTimeout(t); };
  }, [JSON.stringify(aiScope), question]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return null;
  const questions = [...QUESTIONS, ...data.custom];
  const sel = (value, onChange, opts) => <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;

  return (
    <Page tech="exports" title="Exports">
      <WeeklyReport />
      <Panel title="Export Excel" info="un onglet par sujet">
        <div className="stack">
          <div className="secondary">Tableau de bord, parties, erreurs, axes, matchups, emploi du temps, phases : couleurs, filtres et en-têtes figés.</div>
          <div className="toolbar">
            {sel(xl.kind, (k) => setXl({ ...xl, kind: k }), [['all', 'Tout l\'historique'], ['phase', 'Une phase'], ['period', 'Une période']])}
            {xl.kind === 'phase' && sel(xl.phaseId, (k) => setXl({ ...xl, phaseId: k }), [['', '—'], ...data.phases.map((p) => [p.id, p.name])])}
            {xl.kind === 'period' && <><input className="input mono" type="date" value={xl.from} onChange={(e) => setXl({ ...xl, from: e.target.value })} /><input className="input mono" type="date" value={xl.to} onChange={(e) => setXl({ ...xl, to: e.target.value })} /></>}
            <button className="btn" disabled={xl.kind === 'phase' && !xl.phaseId} onClick={() => act(() => window.api.exportTo.excel({ kind: xl.kind, phaseId: Number(xl.phaseId) || null, from: xl.from, to: xl.to }), 'Classeur enregistré')}>Exporter en Excel</button>
          </div>
        </div>
      </Panel>

      <Panel title="Export texte pour une IA" info={out ? `${out.size.chars} car. · ≈${out.size.tokens} tokens` : ''}>
        <div className="stack">
          <div className="toolbar">
            {sel(ai.kind, (k) => setAi({ ...ai, kind: k }), [['lastN', 'N dernières parties'], ['phase', 'Une phase'], ['period', 'Une période'], ['champion', 'Un champion'], ['axis', 'Un axe']])}
            {['lastN', 'champion', 'axis'].includes(ai.kind) && <input className="input mono" style={{ width: 70 }} type="number" min={1} value={ai.n} onChange={(e) => setAi({ ...ai, n: e.target.value })} title="nombre de parties" />}
            {ai.kind === 'phase' && sel(ai.phaseId, (k) => setAi({ ...ai, phaseId: k }), [['', '—'], ...data.phases.map((p) => [p.id, p.name])])}
            {ai.kind === 'period' && <><input className="input mono" type="date" value={ai.from} onChange={(e) => setAi({ ...ai, from: e.target.value })} /><input className="input mono" type="date" value={ai.to} onChange={(e) => setAi({ ...ai, to: e.target.value })} /></>}
            {ai.kind === 'champion' && sel(ai.champion, (k) => setAi({ ...ai, champion: k }), [['', '—'], ...data.pool.map((c) => [c.name, champ(c.name)])])}
            {ai.kind === 'axis' && sel(ai.axisId, (k) => setAi({ ...ai, axisId: k }), [['', '—'], ...data.axes.map((a) => [a.id, a.name])])}
          </div>
          <div className="toolbar">
            <select className="input" style={{ flex: 1 }} value={questions.includes(question) ? question : '__custom'} onChange={(e) => setQuestion(e.target.value === '__custom' ? '' : e.target.value)}>
              {questions.map((q) => <option key={q} value={q}>{q}</option>)}
              <option value="__custom">Écrire ma question…</option>
            </select>
          </div>
          {!questions.includes(question) && (
            <div className="toolbar">
              <input className="input" style={{ flex: 1 }} autoFocus placeholder="Ta question" value={question} onChange={(e) => setQuestion(e.target.value)} />
              <button className="btn ghost" disabled={!question.trim()} onClick={() => act(() => window.api.settings.set('ai_questions', [...data.custom, question.trim()]), 'Question ajoutée à la liste')}>Garder dans la liste</button>
            </div>
          )}
          <textarea className="input mono" readOnly rows={16} value={out?.text ?? ''} style={{ fontSize: 11 }} />
          <div className="between">
            <span className={`mono small ${out?.size.tooBig ? 'loss' : 'muted'}`}>{out ? `${out.size.chars} caractères · ≈${out.size.tokens} tokens${out.size.tooBig ? ' · trop long pour un message, réduis la portée' : ' · tient dans un message'}` : ''}</span>
            <button className="btn primary" disabled={!out} onClick={async () => { await navigator.clipboard.writeText(out.text); notify('Texte copié'); }}>Copier le texte</button>
          </div>
        </div>
      </Panel>
    </Page>
  );
}

/** Bilan de la semaine : le dimanche, la semaine en cours ; les autres jours, la semaine précédente. */
function WeeklyReport() {
  const act = useAction();
  const { notify } = useStore();
  const def = weekStart(new Date().getDay() === 0 ? Date.now() : Date.now() - 7 * 864e5);
  const [week, setWeek] = useState(def);
  const { data: r } = useLoad(() => window.api.sv('weeklyReport', week), [week]);
  const shift = (d) => setWeek(weekStart(new Date(`${week}T12:00:00`).getTime() + d * 7 * 864e5));
  const fmt = (k, v) => (v == null ? '—' : ['kp15'].includes(k) ? pct(v) : num(v, k === 'visionPerMin' || k === 'deaths15' ? 2 : 0));
  return (
    <Panel title="Bilan de la semaine" info={r ? `${r.games} parties · ${r.wins}V ${r.games - r.wins}D` : ''}
      actions={<span className="hstack no-print">
        <button className="btn ghost" onClick={() => shift(-1)} aria-label="Semaine précédente">‹</button>
        <span className="mono small">semaine du {week}</span>
        <button className="btn ghost" disabled={week >= weekStart(Date.now())} onClick={() => shift(1)} aria-label="Semaine suivante">›</button>
        <button className="btn" disabled={!r} onClick={async () => { await navigator.clipboard.writeText(r.text); notify('Bilan copié'); }}>Copier pour une IA</button>
        <button className="btn" onClick={() => act(() => window.api.exportTo.pdf(`bilan-${week}`), 'PDF enregistré')}>PDF</button>
      </span>}>
      {r && (
        <div className="stack">
          <div className="stat-grid">
            <div className="card stat"><div className="label">Parties</div><div className="value">{r.games}</div><div className="ctx muted">{r.prevGames} la semaine d'avant</div></div>
            <div className="card stat"><div className="label">LP</div><div className={`value ${r.lp.delta > 0 ? 'win' : r.lp.delta < 0 ? 'loss' : ''}`}>{r.lp.delta == null ? '—' : `${r.lp.delta > 0 ? '+' : ''}${r.lp.delta}`}</div><div className="ctx muted">{r.lp.before?.text ?? '—'} → {r.lp.after?.text ?? '—'}</div></div>
            <div className="card stat"><div className="label">Planning respecté</div><div className="value">{pct(r.planning.respectRate)}</div><div className="ctx muted">créneaux passés</div></div>
            <div className="card stat"><div className="label">Winrate</div><div className="value">{r.games ? pct(r.wins / r.games) : '—'}</div><div className="ctx muted">soloQ</div></div>
          </div>
          <div className="panels">
            <table className="score">
              <thead><tr><th style={{ textAlign: 'left' }}>Stat</th><th>semaine</th><th>précédente</th></tr></thead>
              <tbody>{r.stats.map((s) => <tr key={s.key}><td className="label">{s.label}</td><td className="mono">{fmt(s.key, s.now)}</td><td className="mono muted">{fmt(s.key, s.prev)}</td></tr>)}</tbody>
            </table>
            <table className="score">
              <thead><tr><th style={{ textAlign: 'left' }}>Erreur (par partie)</th><th>semaine</th><th>précédente</th></tr></thead>
              <tbody>
                {r.errors.map((e) => <tr key={e.label}><td className="label">{e.label}</td><td className={`mono ${e.delta > 0 ? 'loss' : e.delta < 0 ? 'win' : ''}`}>{num(e.now ?? 0, 2)}</td><td className="mono muted">{num(e.prev ?? 0, 2)}</td></tr>)}
                {!r.errors.length && <tr><td className="muted" colSpan={3}>Aucune erreur notée ces deux semaines.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  );
}
