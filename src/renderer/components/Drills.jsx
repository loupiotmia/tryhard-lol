// Exercices chronométrés : chrono (espace = départ / arrêt) ou saisie à la main, courbe des essais.

import { useEffect, useRef, useState } from 'react';
import { Panel, LineChart } from './ui.jsx';
import { useLoad, useAction } from '../lib/store.jsx';
import { parseMmss, dateTime, champ } from '../lib/format.js';

const clock = (ms) => (ms == null ? '—' : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}.${String(Math.floor((ms % 1000) / 100))}`);

export default function Drills() {
  const act = useAction();
  const { data } = useLoad(async () => ({
    drills: await window.api.crud.list('drill', {}, 'name'),
    runs: await window.api.crud.list('drill_run', {}, 'at'),
    pool: await window.api.crud.list('champion'),
  }), []);
  const [sel, setSel] = useState(null);
  const [neu, setNeu] = useState(null);
  const [start, setStart] = useState(null);
  const [now, setNow] = useState(0);
  const [manual, setManual] = useState('');
  const timer = useRef(null);
  const id = sel ?? data?.drills[0]?.id ?? null;
  const runs = (data?.runs ?? []).filter((r) => r.drill_id === id);

  const save = (ms) => act(() => window.api.crud.insert('drill_run', { drill_id: id, at: Date.now(), ms }), `Essai enregistré : ${clock(ms)}`);
  const toggle = () => {
    if (!id) return;
    if (start == null) { const t = performance.now(); setStart(t); timer.current = setInterval(() => setNow(performance.now() - t), 100); return; }
    clearInterval(timer.current);
    const ms = Math.round(performance.now() - start);
    setStart(null); setNow(0);
    save(ms);
  };
  useEffect(() => {
    const k = (e) => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); toggle(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  useEffect(() => () => clearInterval(timer.current), []);
  if (!data) return null;

  const best = runs.length ? Math.min(...runs.map((r) => r.ms)) : null;
  const last5 = runs.slice(-5);
  const mean5 = last5.length ? last5.reduce((a, r) => a + r.ms, 0) / last5.length : null;
  return (
    <Panel title="Exercices chronométrés" info="outil d'entraînement · espace = départ / arrêt"
      actions={<button className="btn ghost" onClick={() => setNeu({ name: '', champion: '' })}>Nouvel exercice</button>}>
      <div className="stack">
        {neu && (
          <div className="toolbar">
            <input className="input" autoFocus placeholder="Ex. full clear à vide, départ red" value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} />
            <select className="input" value={neu.champion} onChange={(e) => setNeu({ ...neu, champion: e.target.value })}><option value="">Tout champion</option>{data.pool.map((c) => <option key={c.id} value={c.name}>{champ(c.name)}</option>)}</select>
            <button className="btn" disabled={!neu.name.trim()} onClick={async () => { const r = await act(() => window.api.crud.insert('drill', { name: neu.name.trim(), champion: neu.champion || null, created_at: Date.now() }), 'Exercice créé'); if (r) { setSel(r.id); setNeu(null); } }}>Créer</button>
            <button className="btn ghost" onClick={() => setNeu(null)}>Annuler</button>
          </div>
        )}
        {!data.drills.length ? <div className="muted">Crée un exercice (ex. « full clear, départ red ») puis chronomètre chaque essai.</div> : (
          <>
            <div className="toolbar">
              <select className="input" value={id ?? ''} onChange={(e) => setSel(Number(e.target.value))}>{data.drills.map((d) => <option key={d.id} value={d.id}>{d.name}{d.champion ? ` · ${champ(d.champion)}` : ''}</option>)}</select>
              <span className="mono" style={{ fontSize: 22, minWidth: 90 }}>{clock(start != null ? now : runs.at(-1)?.ms ?? null)}</span>
              <button className={`btn ${start != null ? '' : 'primary'}`} onClick={toggle}>{start != null ? 'Arrêter' : 'Démarrer'}</button>
              <input className="input mono" style={{ width: 90 }} placeholder="3:12" value={manual} onChange={(e) => setManual(e.target.value)} />
              <button className="btn ghost" disabled={parseMmss(manual) == null} onClick={() => { save(parseMmss(manual)); setManual(''); }}>Ajouter à la main</button>
              <span className="tech" style={{ marginLeft: 'auto' }}>record {clock(best)} · moyenne des 5 derniers {clock(mean5)} · {runs.length} essais</span>
            </div>
            <LineChart height={120} points={runs.map((r, i) => ({ x: i, y: r.ms / 1000 }))} yFmt={(v) => clock(v * 1000)} />
            {runs.length > 0 && <div className="secondary small">Dernier essai {dateTime(runs.at(-1).at)}. Plus bas = mieux.</div>}
          </>
        )}
      </div>
    </Panel>
  );
}
