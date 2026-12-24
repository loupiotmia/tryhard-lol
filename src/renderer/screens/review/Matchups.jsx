// Fiches de matchup : une par couple mon champion / jungler adverse, avec données réelles ajoutées automatiquement.

import { useState } from 'react';
import { Panel, Badge, Modal, Form, Champ } from '../../components/ui.jsx';
import { useLoad, useAction } from '../../lib/store.jsx';
import { champ, pct, signed, sign, champIds } from '../../lib/format.js';

const FIELDS = [
  { key: 'early_plan', label: 'Plan de début de partie (côté de départ, invade ou non, où l\'anticiper)', type: 'textarea', rows: 4 },
  { key: 'avoid', label: 'Ce qu\'il faut éviter', type: 'textarea' },
  { key: 'opp_spikes', label: 'Ses pics de puissance', type: 'textarea' },
  { key: 'build', label: 'Mon build et mes runes pour ce matchup', type: 'textarea' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
];

export default function Matchups({ focusKey }) {
  const { data } = useLoad(() => window.api.sv('matchupList', {}), []);
  const [sel, setSel] = useState(focusKey ?? null);
  const [creating, setCreating] = useState(false);
  if (!data) return null;
  const cur = data.find((m) => m.key === sel) ?? (sel ? { key: sel, my_champion: sel.split('>')[0], opp_champion: sel.split('>')[1], games: 0, topErrors: [], activeErrors: [], sheet: null } : null);
  return (
    <div className="split">
      <Panel title="Matchups" info={`${data.length}`} actions={<button className="btn ghost" onClick={() => setCreating(true)}>Ajouter</button>}>
        <div className="rows" style={{ maxHeight: '65vh', overflow: 'auto' }}>
          {data.map((m) => (
            <div key={m.key} className="row click" style={m.key === sel ? { background: 'var(--hover)' } : null} onClick={() => setSel(m.key)}>
              <span className="grow"><Champ id={m.my_champion} /> <span className="muted">&gt; <Champ id={m.opp_champion} /></span></span>
              {!m.sheet && <span className="tech">sans fiche</span>}
              <span className="mono small muted">{m.games}</span>
              <span className={`mono small ${m.winrate == null ? 'muted' : m.winrate >= 0.5 ? 'win' : 'loss'}`} style={{ width: 40, textAlign: 'right' }}>{pct(m.winrate)}</span>
            </div>
          ))}
        </div>
      </Panel>
      {cur ? <MatchupSheet m={cur} /> : <div className="muted">Choisis un matchup.</div>}
      {creating && <NewMatchup onClose={() => setCreating(false)} onCreated={(k) => { setCreating(false); setSel(k); }} />}
    </div>
  );
}

export function MatchupSheet({ m }) {
  const act = useAction();
  const [v, setV] = useState(m.sheet ?? {});
  const [prevKey, setPrevKey] = useState(m.key);
  if (prevKey !== m.key) { setPrevKey(m.key); setV(m.sheet ?? {}); }
  const dirty = FIELDS.some((f) => (v[f.key] ?? '') !== (m.sheet?.[f.key] ?? ''));
  const save = () => {
    const row = Object.fromEntries(FIELDS.map((f) => [f.key, v[f.key] || null]));
    return act(() => (m.sheet ? window.api.crud.update('matchup', m.sheet.id, row) : window.api.crud.insert('matchup', { ...row, my_champion: m.my_champion, opp_champion: m.opp_champion })), 'Fiche enregistrée');
  };
  return (
    <div className="stack">
      <div className="stat-grid">
        <div className="card stat"><div className="label">Parties</div><div className="value">{m.games}</div></div>
        <div className="card stat"><div className="label">Winrate</div><div className={`value ${m.winrate == null ? '' : m.winrate >= 0.5 ? 'win' : 'loss'}`}>{pct(m.winrate)}</div></div>
        <div className="card stat"><div className="label">Écart d'or moyen 15′</div><div className={`value ${sign(m.goldDiff15)}`}>{signed(m.goldDiff15)}</div></div>
        <div className="card stat"><div className="label">Écart CS jungle 15′</div><div className={`value ${sign(m.jgCsDiff15)}`}>{signed(m.jgCsDiff15)}</div></div>
      </div>
      <div className="panels">
        <Panel title="Erreurs les plus fréquentes dans ce matchup">
          <div className="rows">{m.topErrors.map((e) => <div key={e.label} className="row"><span className="grow">{e.label}</span><span className="mono loss">×{e.n}</span></div>)}{!m.topErrors.length && <div className="muted">Aucune.</div>}</div>
        </Panel>
        <Panel title="Erreurs actives">
          <div className="hstack">{m.activeErrors.map((e) => <Badge key={e.label} kind="loss">{e.label}</Badge>)}{!m.activeErrors.length && <span className="muted">Aucune.</span>}</div>
        </Panel>
      </div>
      <Panel title={`${champ(m.my_champion)} > ${champ(m.opp_champion)}`} actions={<button className="btn primary" disabled={!dirty} onClick={save}>Enregistrer la fiche</button>}>
        <Form fields={FIELDS} value={v} onChange={setV} />
      </Panel>
    </div>
  );
}

function NewMatchup({ onClose, onCreated }) {
  const { data: pool } = useLoad(() => window.api.crud.list('champion'), []);
  const [v, setV] = useState({ my: '', opp: '' });
  const ids = champIds();
  return (
    <Modal title="Nouvelle fiche de matchup" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={!v.my || !v.opp} onClick={() => onCreated(`${v.my}>${v.opp}`)}>Créer</button></>}>
      <div className="form">
        <label className="field"><span className="label">Mon champion</span>
          <select className="input" value={v.my} onChange={(e) => setV({ ...v, my: e.target.value })}><option value="">—</option>{(pool ?? []).map((c) => <option key={c.id} value={c.name}>{champ(c.name)}</option>)}</select>
        </label>
        <label className="field"><span className="label">Jungler adverse</span>
          {ids.length
            ? <select className="input" value={v.opp} onChange={(e) => setV({ ...v, opp: e.target.value })}><option value="">—</option>{ids.map((id) => <option key={id} value={id}>{champ(id)}</option>)}</select>
            : <input className="input" placeholder="Nom Riot (ex. LeeSin)" value={v.opp} onChange={(e) => setV({ ...v, opp: e.target.value.trim() })} />}
        </label>
      </div>
    </Modal>
  );
}
