// Champion pool : statuts, fiche par champion (combos, pics, build, matchups, stats réelles, notes, vidéos), historique du pool.

import { useState } from 'react';
import { Page, Panel, Modal, Empty, EditModal, Badge, Champ } from '../components/ui.jsx';
import { useLoad, useAction, useStore } from '../lib/store.jsx';
import { CHAMP_STATUS, champ, champIds, pct, num, mmss, dateTime, RES_STATUS } from '../lib/format.js';

export default function Champions({ params }) {
  const act = useAction();
  const { data } = useLoad(async () => ({ pool: await window.api.crud.list('champion'), history: await window.api.crud.list('pool_change', {}, 'at desc') }), []);
  const [sel, setSel] = useState(params?.id ?? null);
  const [adding, setAdding] = useState(false);
  const [statusChange, setStatusChange] = useState(null);
  if (!data) return null;
  const c = data.pool.find((x) => x.id === sel) ?? data.pool[0];
  const main = data.pool.filter((x) => x.status === 'main').length;
  return (
    <Page tech={`${data.pool.filter((x) => x.status !== 'abandonne').length}_champions`} title="Champion pool" keyValue={main} keyLabel="main" actions={<button className="btn" onClick={() => setAdding(true)}>Ajouter un champion</button>}>
      {!data.pool.length && <Empty title="Ajoute ton premier champion" text="Chaque champion a sa fiche : combos, pics de puissance, build, matchups, stats réelles." action={<button className="btn primary" onClick={() => setAdding(true)}>Ajouter un champion</button>} />}
      {data.pool.length > 0 && (
        <div className="split">
          <div className="stack">
            <Panel title="Pool">
              <div className="rows">
                {Object.keys(CHAMP_STATUS).map((st) => data.pool.filter((x) => x.status === st).map((x) => (
                  <div key={x.id} className="row click" style={x.id === c?.id ? { background: 'var(--hover)' } : null} onClick={() => setSel(x.id)}>
                    <span className="grow"><Champ id={x.name} /></span>
                    <select className="input" style={{ width: 140 }} value={x.status} onClick={(e) => e.stopPropagation()} onChange={(e) => setStatusChange({ c: x, to: e.target.value })}>
                      {Object.entries(CHAMP_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </div>
                )))}
              </div>
            </Panel>
            <Panel title="Historique du pool">
              <div className="rows" style={{ maxHeight: 240, overflow: 'auto' }}>
                {data.history.map((h) => (
                  <div key={h.id} className="row"><span className="mono small muted">{dateTime(h.at)}</span><span className="grow">{champ(h.champion)} <span className="muted">{h.action === 'statut' ? `${CHAMP_STATUS[h.from_status]} → ${CHAMP_STATUS[h.to_status]}` : h.action}</span></span><span className="small secondary">{h.reason ?? ''}</span></div>
                ))}
              </div>
            </Panel>
          </div>
          {c && <ChampionSheet c={c} />}
        </div>
      )}
      {adding && <AddChampion pool={data.pool} onClose={() => setAdding(false)} />}
      {statusChange && <StatusModal {...statusChange} onClose={() => setStatusChange(null)} />}
    </Page>
  );
}

function StatusModal({ c, to, onClose }) {
  const act = useAction();
  const [reason, setReason] = useState('');
  return (
    <Modal title={`${champ(c.name)} : ${CHAMP_STATUS[c.status]} → ${CHAMP_STATUS[to]}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" onClick={async () => { await act(() => window.api.pool.setStatus(c.id, to, reason || null), 'Pool mis à jour'); onClose(); }}>Changer le statut</button></>}>
      <label className="field"><span className="label">Raison (gardée dans l'historique)</span><input className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    </Modal>
  );
}

function AddChampion({ pool, onClose }) {
  const act = useAction();
  const [v, setV] = useState({ name: '', status: 'apprentissage' });
  const ids = champIds().filter((id) => !pool.some((p) => p.name === id));
  return (
    <Modal title="Ajouter un champion" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={!v.name} onClick={async () => { const r = await act(() => window.api.crud.insert('champion', { name: v.name, status: v.status, sort: pool.length }), 'Champion ajouté'); if (r) onClose(); }}>Ajouter</button></>}>
      <div className="form">
        <label className="field"><span className="label">Champion</span>
          {ids.length ? <select className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })}><option value="">—</option>{ids.map((id) => <option key={id} value={id}>{champ(id)}</option>)}</select>
            : <input className="input" placeholder="Nom Riot (ex. Khazix)" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value.trim() })} />}
        </label>
        <label className="field"><span className="label">Statut</span><select className="input" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>{Object.entries(CHAMP_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
    </Modal>
  );
}

function ChampionSheet({ c }) {
  const act = useAction();
  const { navigate } = useStore();
  const { data } = useLoad(async () => ({
    stats: await window.api.sv('championStats', c.name),
    combos: await window.api.crud.list('champion_combo', { champion_id: c.id }),
    matchups: (await window.api.sv('matchupList', { champion: c.name })).filter((m) => m.my_champion === c.name),
    videos: await window.api.crud.list('resource', { champion_id: c.id }),
  }), [c.id]);
  const [v, setV] = useState(c);
  const [prev, setPrev] = useState(c.id);
  const [combo, setCombo] = useState(null);
  const [video, setVideo] = useState(null);
  if (prev !== c.id) { setPrev(c.id); setV(c); }
  if (!data) return null;
  const { stats } = data;
  const dirty = ['power_spikes', 'build', 'runes', 'notes'].some((k) => (v[k] ?? '') !== (c[k] ?? ''));
  const text = (k, label, rows = 3) => <label className="field"><span className="label">{label}</span><textarea className="input" rows={rows} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>;
  return (
    <div className="stack">
      <div className="stat-grid">
        <div className="card stat"><div className="label">Parties</div><div className="value">{stats.games}</div><div className="ctx muted">{CHAMP_STATUS[c.status]}</div></div>
        <div className="card stat"><div className="label">Winrate</div><div className={`value ${stats.winrate == null ? '' : stats.winrate >= 0.5 ? 'win' : 'loss'}`}>{pct(stats.winrate)}</div></div>
        <div className="card stat"><div className="label">CS jungle 10′</div><div className="value">{num(stats.jgCs10.value)}</div><div className="ctx muted">{stats.jgCs10.n} parties</div></div>
        <div className="card stat"><div className="label">Premier full clear (estimé)</div><div className="value">{stats.fullClear.value ? mmss(stats.fullClear.value) : '—'}</div><div className="ctx muted">{stats.fullClear.n} parties</div></div>
      </div>
      <div className="panels">
        <Panel title="Combos et animation cancels" info={`${data.combos.filter((x) => x.mastered).length}/${data.combos.length} maîtrisés`} actions={<button className="btn ghost" onClick={() => setCombo({})}>Ajouter</button>}>
          <div className="rows">
            {data.combos.map((x) => (
              <div key={x.id} className="row">
                <label className="check"><input type="checkbox" checked={!!x.mastered} onChange={(e) => act(() => window.api.crud.update('champion_combo', x.id, { mastered: e.target.checked ? 1 : 0 }))} /></label>
                <span className="grow click" onClick={() => setCombo(x)}>{x.name} <span className="secondary small">{x.description ?? ''}</span></span>
              </div>
            ))}
            {!data.combos.length && <div className="muted">Liste les combos à maîtriser.</div>}
          </div>
        </Panel>
        <Panel title="Erreurs les plus fréquentes sur ce champion">
          <div className="rows">{stats.topErrors.map((e) => <div key={e.label} className="row"><span className="grow">{e.label}</span><span className="mono loss">×{e.n}</span></div>)}{!stats.topErrors.length && <div className="muted">Aucune.</div>}</div>
        </Panel>
        <Panel title="Matchups" info={`${data.matchups.length}`}>
          <div className="rows">
            {data.matchups.map((m) => (
              <div key={m.key} className="row click" onClick={() => navigate('review', { tab: 'matchups', key: m.key })}>
                <span className="grow">vs <Champ id={m.opp_champion} /></span>{!m.sheet && <span className="tech">sans fiche</span>}<span className="mono small muted">{m.games}</span><span className={`mono small ${m.winrate == null ? 'muted' : m.winrate >= 0.5 ? 'win' : 'loss'}`}>{pct(m.winrate)}</span>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Vidéos liées" actions={<button className="btn ghost" onClick={() => setVideo({ champion_id: c.id, kind: 'video', status: 'a_regarder' })}>Ajouter</button>}>
          <div className="rows">
            {data.videos.map((r) => <div key={r.id} className="row click" onClick={() => r.url && window.api.app.openExternal(r.url)}><span className="grow">{r.title}</span><span className="tech">{RES_STATUS[r.status]}</span><button className="btn ghost" onClick={(e) => { e.stopPropagation(); setVideo(r); }}>Modifier</button></div>)}
            {!data.videos.length && <div className="muted">Aucune vidéo.</div>}
          </div>
        </Panel>
      </div>
      <Panel title={`Fiche ${champ(c.name)}`} actions={<button className="btn primary" disabled={!dirty} onClick={() => act(() => window.api.crud.update('champion', c.id, { power_spikes: v.power_spikes || null, build: v.build || null, runes: v.runes || null, notes: v.notes || null }), 'Fiche enregistrée')}>Enregistrer la fiche</button>}>
        <div className="form">
          {text('power_spikes', 'Pics de puissance (niveaux, objets)')}
          {text('build', 'Build de référence')}
          {text('runes', 'Runes de référence')}
          {text('notes', 'Notes libres')}
        </div>
        <div className="tech" style={{ marginTop: 8 }}>variantes selon le matchup : dans chaque fiche matchup</div>
      </Panel>
      {combo && <EditModal table="champion_combo" title="Combo" initial={combo} fixed={{ champion_id: c.id, sort: data.combos.length }} required={['name']} onClose={() => setCombo(null)}
        fields={[{ key: 'name', label: 'Combo (ex. Q-AA-E-W)', full: true, mono: true }, { key: 'description', label: 'Description', type: 'textarea' }, { key: 'mastered', label: 'Maîtrisé', type: 'check' }]} />}
      {video && <EditModal table="resource" title="Vidéo" initial={video} fixed={{ champion_id: c.id }} required={['title']} onClose={() => setVideo(null)}
        fields={[{ key: 'title', label: 'Titre', full: true }, { key: 'url', label: 'Lien', full: true }, { key: 'status', label: 'Statut', type: 'select', allowEmpty: false, options: Object.entries(RES_STATUS) }, { key: 'notes', label: 'Notes', type: 'textarea' }]} />}
      <div><Badge>{c.name}</Badge></div>
    </div>
  );
}
