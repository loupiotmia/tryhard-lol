// Étude de joueurs plus forts : fiches de VOD liées aux sous-compétences, et mes moyennes contre des valeurs cibles du rang visé.

import { useState } from 'react';
import { Panel, Modal, Badge, Champ } from '../../components/ui.jsx';
import { useLoad, useAction } from '../../lib/store.jsx';
import { champ, isoDate, fmtStat, LOWER_IS_BETTER } from '../../lib/format.js';
import Reference from './Reference.jsx';

const TARGET_STATS = [['jgCs10', 'CS jungle 10\''], ['kp15', 'KP avant 15\' (0–1)'], ['deaths15', 'Morts avant 15\''], ['visionPerMin', 'Vision / min'], ['goldDiff15', 'Écart or 15\''], ['jgCsDiff15', 'Écart CS jungle 15\'']];

export default function Studies() {
  const act = useAction();
  const { data } = useLoad(async () => ({
    list: await window.api.crud.list('vod_study', {}, 'at desc'),
    subs: await window.api.crud.list('subskill'), axes: await window.api.crud.list('axis'),
    targets: await window.api.settings.get('targets', { rank: 'DIA 4', jgCs10: 70, kp15: 0.55, deaths15: 1, visionPerMin: 1.1 }),
    means: (await window.api.sv('statsOverview', {})).means,
  }), []);
  const [edit, setEdit] = useState(null);
  const [targets, setTargets] = useState(null);
  if (!data) return null;
  const t = targets ?? data.targets;
  const subName = (id) => data.subs.find((s) => s.id === id)?.name;
  return (
    <div className="stack">
      <Reference />
      <Panel title="Mes moyennes contre les valeurs cibles" info={`rang visé · ${t.rank ?? '—'}`} actions={targets
        ? <button className="btn" onClick={() => act(() => window.api.settings.set('targets', targets), 'Cibles enregistrées').then(() => setTargets(null))}>Enregistrer</button>
        : <button className="btn ghost" onClick={() => setTargets(data.targets)}>Modifier les cibles</button>}>
        <div className="rows">
          {targets && <div className="row"><span className="grow">Rang visé</span><input className="input mono" style={{ width: 120 }} value={t.rank ?? ''} onChange={(e) => setTargets({ ...t, rank: e.target.value })} /></div>}
          {TARGET_STATS.map(([k, l]) => {
            const mine = data.means[k]?.value;
            const target = t[k];
            const ok = mine != null && target != null && (LOWER_IS_BETTER.has(k) ? mine <= target : mine >= target);
            return (
              <div key={k} className="row">
                <span className="grow">{l}</span>
                <span className={`mono ${mine == null || target == null ? '' : ok ? 'win' : 'loss'}`} style={{ width: 70, textAlign: 'right' }}>{fmtStat(k, mine)}</span>
                <span className="muted">/</span>
                {targets ? <input className="input mono" style={{ width: 80 }} type="number" step="any" value={target ?? ''} onChange={(e) => setTargets({ ...t, [k]: e.target.value === '' ? null : Number(e.target.value) })} />
                  : <span className="mono muted" style={{ width: 80 }}>{fmtStat(k, target)}</span>}
              </div>
            );
          })}
        </div>
      </Panel>
      <Panel title="Études de VOD" info={`${data.list.length}`} actions={<button className="btn" onClick={() => setEdit({ at: Date.now(), subskill_ids: '[]' })}>Ajouter une étude</button>}>
        <div className="rows">
          {data.list.map((s) => (
            <div key={s.id} className="row click" style={{ alignItems: 'flex-start' }} onClick={() => setEdit(s)}>
              <span className="mono small muted">{isoDate(s.at)}</span>
              <div className="wrap">
                <div>{s.player} <span className="muted">· <Champ id={s.champion} size={16} /></span></div>
                <div className="secondary small" style={{ whiteSpace: 'pre-wrap' }}>{s.differences}</div>
                <div className="hstack">{JSON.parse(s.subskill_ids || '[]').map((id) => <Badge key={id}>{subName(id)}</Badge>)}</div>
              </div>
            </div>
          ))}
          {!data.list.length && <div className="muted">Regarde un joueur haut niveau sur ton champion et note ce qu'il fait différemment.</div>}
        </div>
      </Panel>
      {edit && <StudyModal s={edit} subs={data.subs} axes={data.axes} onClose={() => setEdit(null)} />}
    </div>
  );
}

function StudyModal({ s, subs, axes, onClose }) {
  const act = useAction();
  const [v, setV] = useState({ ...s, ids: JSON.parse(s.subskill_ids || '[]') });
  const save = async () => {
    const row = { player: v.player, champion: v.champion || null, url: v.url || null, at: v.at, differences: v.differences || null, subskill_ids: JSON.stringify(v.ids) };
    const r = await act(() => (s.id ? window.api.crud.update('vod_study', s.id, row) : window.api.crud.insert('vod_study', row)), 'Étude enregistrée');
    if (r) onClose();
  };
  return (
    <Modal title={s.id ? 'Étude de VOD' : 'Nouvelle étude de VOD'} onClose={onClose} footer={<>
      {s.id && <button className="btn ghost danger" style={{ marginRight: 'auto' }} onClick={async () => { if (window.confirm('Supprimer ?')) { await act(() => window.api.crud.remove('vod_study', s.id)); onClose(); } }}>Supprimer</button>}
      {v.url && <button className="btn ghost" onClick={() => window.api.app.openExternal(v.url)}>Ouvrir la VOD</button>}
      <button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={!v.player} onClick={save}>Enregistrer</button>
    </>}>
      <div className="form">
        <label className="field"><span className="label">Joueur</span><input className="input" value={v.player ?? ''} onChange={(e) => setV({ ...v, player: e.target.value })} /></label>
        <label className="field"><span className="label">Champion (nom Riot)</span><input className="input" value={v.champion ?? ''} onChange={(e) => setV({ ...v, champion: e.target.value })} /></label>
        <label className="field full"><span className="label">Lien de la VOD</span><input className="input" value={v.url ?? ''} onChange={(e) => setV({ ...v, url: e.target.value })} /></label>
        <label className="field full"><span className="label">Ce qu'il fait différemment</span><textarea className="input" rows={5} value={v.differences ?? ''} onChange={(e) => setV({ ...v, differences: e.target.value })} /></label>
        <div className="field full"><span className="label">Sous-compétences concernées</span>
          <div className="hstack">
            {subs.map((sub) => (
              <label key={sub.id} className="check small"><input type="checkbox" checked={v.ids.includes(sub.id)} onChange={(e) => setV({ ...v, ids: e.target.checked ? [...v.ids, sub.id] : v.ids.filter((x) => x !== sub.id) })} />{axes.find((a) => a.id === sub.axis_id)?.name} · {sub.name}</label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
