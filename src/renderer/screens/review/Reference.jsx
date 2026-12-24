// Joueur de référence : ses parties de jungle passent par les mêmes calculs que les miennes, comparées côte à côte.

import { useState } from 'react';
import { Panel, Champ } from '../../components/ui.jsx';
import { useLoad, useAction } from '../../lib/store.jsx';
import { STAT_LABELS, fmtStat, LOWER_IS_BETTER, pct, mmss, num, dateTime } from '../../lib/format.js';
import { HeatMap } from '../MapScreen.jsx';

const READING = [
  ['lv3Ms', 'Niveau 3 à', (v) => (v == null ? '—' : mmss(v)), false],
  ['firstActionMs', 'Première action à', (v) => (v == null ? '—' : mmss(v)), false],
  ['invade', 'Départ en invade', pct, null],
  ['ganksPerGame', 'Ganks avant 14′ / partie', (v) => num(v, 1), true],
  ['gankKill', 'Ganks avec kill', pct, true],
  ['gankDeath', 'Ganks avec ma mort', pct, false],
  ['objPrepared', 'Objectifs (< 20′) préparés', pct, true],
  ['backsBeforeObj', 'Retours avant objectif adverse / partie', (v) => num(v, 2), false],
  ['deathsEnemyJungle15', 'Morts en jungle ennemie avant 15′ / partie', (v) => num(v, 2), false],
];

export default function Reference() {
  const act = useAction();
  const { data: refs } = useLoad(() => window.api.crud.list('ref_player', {}, 'riot_id'), []);
  const [sel, setSel] = useState(null);
  const [riotId, setRiotId] = useState('');
  const [region, setRegion] = useState('europe');
  const [champion, setChampion] = useState('');
  const [minutes, setMinutes] = useState([1.5, 8]);
  const id = sel ?? refs?.[0]?.id ?? null;
  const ref = refs?.find((r) => r.id === id);
  const { data } = useLoad(async () => (id ? {
    cmp: await window.api.sv('refCompare', id, { champion: champion || undefined }),
    heatMe: await window.api.sv('mapHeat', { from: minutes[0], to: minutes[1], lastN: 20, champion: champion || undefined }),
    heatRef: await window.api.sv('mapHeat', { from: minutes[0], to: minutes[1], refId: id, champion: champion || undefined }),
  } : null), [id, champion, minutes.join()]);
  if (!refs) return null;

  const add = async () => {
    if (!/^.+#.+$/.test(riotId)) return;
    const r = await act(() => window.api.crud.insert('ref_player', { riot_id: riotId.trim(), region, created_at: Date.now() }), 'Joueur ajouté');
    if (r) { setRiotId(''); setSel(r.id); sync(r.id); }
  };
  const sync = (rid) => act(async () => { const r = await window.api.riot.syncRef(rid); return r; }, 'Parties de référence à jour');
  const better = (k, a, b, hi) => (a == null || b == null || a === b || hi == null ? '' : (hi ? a > b : a < b) ? 'win' : 'loss');

  return (
    <Panel title="Joueur de référence" info="mêmes calculs que pour toi · soloQ, jungle uniquement"
      actions={<span className="hstack">
        <input className="input" style={{ width: 180 }} placeholder="Nom#TAG" value={riotId} onChange={(e) => setRiotId(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <select className="input" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Serveur">
          <option value="europe">EUW / EUNE</option><option value="americas">NA / BR / LAN / LAS</option><option value="asia">KR / JP</option><option value="sea">OCE / SEA</option>
        </select>
        <button className="btn" disabled={!/^.+#.+$/.test(riotId)} onClick={add}>Ajouter</button>
      </span>}>
      {!refs.length ? <div className="muted">Ajoute un joueur plus fort (ex. un Challenger qui joue tes champions) : l'app récupère ses 20 dernières parties classées en jungle, environ 40 requêtes.</div> : (
        <div className="stack">
          <div className="toolbar">
            <select className="input" value={id ?? ''} onChange={(e) => setSel(Number(e.target.value))}>{refs.map((r) => <option key={r.id} value={r.id}>{r.riot_id}</option>)}</select>
            <span className="tech">{ref?.last_sync_at ? `à jour ${dateTime(ref.last_sync_at)}` : 'jamais synchronisé'}</span>
            <button className="btn ghost" onClick={() => sync(id)}>Mettre à jour</button>
            <select className="input" value={champion} onChange={(e) => setChampion(e.target.value)}>
              <option value="">Tous les champions</option>
              {(data?.cmp.ref.champions ?? []).map((c) => <option key={c.key} value={c.key}>{c.key} ({c.games})</option>)}
            </select>
            <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={() => act(() => window.api.crud.remove('ref_player', id), 'Joueur retiré').then(() => setSel(null))}>Retirer</button>
          </div>
          {data && (
            <>
              <table className="score">
                <thead><tr><th style={{ textAlign: 'left' }}>Stat</th><th>moi ({data.cmp.me.n})</th><th>{ref?.riot_id} ({data.cmp.ref.n})</th></tr></thead>
                <tbody>
                  {Object.keys(STAT_LABELS).map((k) => {
                    const a = data.cmp.me.stats[k];
                    const b = data.cmp.ref.stats[k];
                    return <tr key={k}><td className="label">{STAT_LABELS[k]}</td><td className={`mono ${better(k, a, b, !LOWER_IS_BETTER.has(k))}`}>{fmtStat(k, a)}</td><td className="mono">{fmtStat(k, b)}</td></tr>;
                  })}
                  {READING.map(([k, label, fmt, hi]) => {
                    const a = data.cmp.me.reading[k];
                    const b = data.cmp.ref.reading[k];
                    return <tr key={k}><td className="label">{label}</td><td className={`mono ${better(k, a, b, hi)}`}>{fmt(a)}</td><td className="mono">{fmt(b)}</td></tr>;
                  })}
                  <tr><td className="label">Départ</td>
                    {[data.cmp.me.reading, data.cmp.ref.reading].map((r, i) => <td key={i} className="mono small">{Object.entries(r.starts ?? {}).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${pct(v)}`).join(' · ') || '—'}</td>)}</tr>
                </tbody>
              </table>
              <div className="toolbar">
                <span className="label">Présence de</span>
                <select className="input" value={minutes.join()} onChange={(e) => setMinutes(e.target.value.split(',').map(Number))}>
                  {[[1.5, 4], [1.5, 8], [8, 14], [14, 20]].map((m) => <option key={m.join()} value={m.join()}>{mmss(m[0] * 60000)} à {mmss(m[1] * 60000)}</option>)}
                </select>
                <span className="tech">parties côté rouge retournées · chaque carte a sa propre échelle</span>
              </div>
              <div className="panels" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <HeatMap data={data.heatMe} title="Moi · 20 dernières" />
                <HeatMap data={data.heatRef} title={ref?.riot_id} />
              </div>
              {data.cmp.ref.champions?.length > 0 && <div className="hstack">{data.cmp.ref.champions.map((c) => <span key={c.key} className="hstack small"><Champ id={c.key} /> <span className="mono muted">{c.games} · {pct(c.winrate)}</span></span>)}</div>}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}
