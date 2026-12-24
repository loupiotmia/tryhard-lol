// Stats : moyennes et tendances, courbes, winrates (champion, matchup, jour, heure), comparaison de deux périodes.

import { useState } from 'react';
import { Panel, LineChart } from '../../components/ui.jsx';
import { useLoad } from '../../lib/store.jsx';
import { STAT_LABELS, fmtStat, LOWER_IS_BETTER, pct, champ, isoDate, num } from '../../lib/format.js';

export default function Stats() {
  const [queues, setQueues] = useState('');
  const [stat, setStat] = useState('jgCs10');
  const { data } = useLoad(async () => ({
    o: await window.api.sv('statsOverview', queues ? { queues: queues.split(',').map(Number) } : {}),
    types: await window.api.crud.list('error_type', {}, 'label'),
  }), [queues]);
  if (!data) return null;
  const { o } = data;
  const wrRows = (rows, label = (k) => k) => rows.map((r) => (
    <div key={r.key} className="row"><span className="grow">{label(r.key)}</span><span className="mono small muted">{r.games}</span><span className={`mono ${r.winrate >= 0.5 ? 'win' : 'loss'}`} style={{ width: 44, textAlign: 'right' }}>{pct(r.winrate)}</span></div>
  ));
  return (
    <div className="stack">
      <div className="toolbar">
        <select className="input" value={queues} onChange={(e) => setQueues(e.target.value)}>
          <option value="">Files des réglages</option><option value="420">soloQ</option><option value="440">flex</option><option value="420,440">soloQ + flex</option>
        </select>
        <span className="tech">{o.count} parties · moyenne des 20 dernières, écart vs 20 précédentes</span>
      </div>
      <div className="stat-grid">
        {Object.keys(STAT_LABELS).map((k) => {
          const m = o.means[k];
          const d = m.value != null && m.prev != null ? m.value - m.prev : null;
          const good = d == null || d === 0 ? null : LOWER_IS_BETTER.has(k) ? d < 0 : d > 0;
          return (
            <div key={k} className={`card stat click`} onClick={() => setStat(k)} style={k === stat ? { borderColor: 'var(--border-strong)' } : null}>
              <div className="label">{STAT_LABELS[k]}</div>
              <div className="value">{fmtStat(k, m.value)}</div>
              <div className={`ctx ${good == null ? 'muted' : good ? 'win' : 'loss'}`}>{d == null ? `${m.n}/${m.of} parties` : `${d > 0 ? '+' : '−'}${fmtStat(k, Math.abs(d)).replace(/^[+−]/, '')} vs préc.`}</div>
            </div>
          );
        })}
      </div>
      <Panel title={`${STAT_LABELS[stat]} · 50 dernières parties`}>
        <LineChart height={160} points={o.series.map((s, i) => ({ x: i, y: s[stat] }))} yFmt={(v) => fmtStat(stat, v)} />
      </Panel>
      <Panel title="Victoires contre défaites" info={`moyennes sur ${o.count} parties`}>
        <table className="score">
          <thead><tr><th style={{ textAlign: 'left' }}>Stat</th><th>victoires</th><th>défaites</th><th>écart</th></tr></thead>
          <tbody>
            {o.winLoss.map((r) => {
              const d = r.win != null && r.loss != null ? r.win - r.loss : null;
              return <tr key={r.key}><td className="label">{STAT_LABELS[r.key]}</td><td className="mono">{fmtStat(r.key, r.win)}</td><td className="mono">{fmtStat(r.key, r.loss)}</td>
                <td className="mono muted">{d == null ? '—' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${fmtStat(r.key, Math.abs(d)).replace(/^[+−]/, '')}`}</td></tr>;
            })}
          </tbody>
        </table>
      </Panel>
      <div className="panels">
        <Panel title="Winrate par champion">{wrRows(o.byChampion, champ)}</Panel>
        <Panel title="Winrate par matchup"><div style={{ maxHeight: 260, overflow: 'auto' }}>{wrRows(o.byMatchup, (k) => k.split('>').map(champ).join(' > '))}</div></Panel>
        <Panel title="Winrate par jour">{wrRows(o.byWeekday)}</Panel>
        <Panel title="Winrate par heure">{wrRows(o.byHour, (h) => `${String(h).padStart(2, '0')}h`)}</Panel>
      </div>
      <Compare types={data.types} />
    </div>
  );
}

function Compare({ types }) {
  const today = isoDate(Date.now());
  const [v, setV] = useState({ key: 'jgCs10', aFrom: isoDate(Date.now() - 28 * 864e5), aTo: isoDate(Date.now() - 14 * 864e5), bFrom: isoDate(Date.now() - 14 * 864e5), bTo: today });
  const { data } = useLoad(() => window.api.sv('compare', v.key, { from: v.aFrom, to: v.aTo }, { from: v.bFrom, to: v.bTo }), [JSON.stringify(v)]);
  const isErr = v.key.startsWith('err:');
  const fmt = (x) => (isErr ? (x == null ? '—' : `${num(x, 2)}/partie`) : fmtStat(v.key, x));
  const d = data && data.a.value != null && data.b.value != null ? data.b.value - data.a.value : null;
  const better = d == null || d === 0 ? null : isErr || LOWER_IS_BETTER.has(v.key) ? d < 0 : d > 0;
  const date = (k) => <input className="input mono" type="date" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />;
  return (
    <Panel title="Comparer deux périodes">
      <div className="stack">
        <div className="toolbar">
          <select className="input" value={v.key} onChange={(e) => setV({ ...v, key: e.target.value })}>
            <optgroup label="Stats">{Object.entries(STAT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
            <optgroup label="Fréquence d'une erreur">{types.map((t) => <option key={t.id} value={`err:${t.id}`}>{t.label}</option>)}</optgroup>
          </select>
          <span className="label">A</span>{date('aFrom')}{date('aTo')}
          <span className="label">B</span>{date('bFrom')}{date('bTo')}
        </div>
        {data && (
          <div className="hstack">
            <span className="mono">{fmt(data.a.value)}</span><span className="tech">A · {data.a.n} parties</span>
            <span className="muted">→</span>
            <span className="mono">{fmt(data.b.value)}</span><span className="tech">B · {data.b.n} parties</span>
            {d != null && <span className={`mono ${better == null ? 'muted' : better ? 'win' : 'loss'}`}>{d > 0 ? '+' : '−'}{isErr ? num(Math.abs(d), 2) : fmtStat(v.key, Math.abs(d)).replace(/^[+−]/, '')}</span>}
          </div>
        )}
      </div>
    </Panel>
  );
}
