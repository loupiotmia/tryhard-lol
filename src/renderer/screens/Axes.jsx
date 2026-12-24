// Axes : liste (niveau, erreurs sur 20, tendance) → fenêtre d'un axe (sous-compétences, ressources, exercices, notes, erreurs liées).

import { useEffect, useState } from 'react';
import { Page, Panel, Empty, EditModal, Modal, Tabs, Badge, LineChart, SeverityBadge, Progress } from '../components/ui.jsx';
import { useLoad, useAction, useStore } from '../lib/store.jsx';
import { LEVELS, TREND, RES_STATUS, mmss, dateTime, champ, num, isoDate } from '../lib/format.js';
import Drills from '../components/Drills.jsx';

export default function Axes({ params }) {
  const act = useAction();
  const { data } = useLoad(() => window.api.sv('axesOverview'), []);
  const [open, setOpen] = useState(params?.axisId ?? null);
  const [edit, setEdit] = useState(null);
  useEffect(() => { if (params?.axisId) setOpen(params.axisId); }, [params?.axisId]);
  if (!data) return null;
  const { axes, subskills, suggestions } = data;
  const move = (i, d) => {
    const ids = axes.map((a) => a.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    act(() => window.api.crud.reorder('axis', ids));
  };
  const totalErr = axes.reduce((a, x) => a + x.errors20, 0);

  return (
    <Page tech={`${axes.length}_axes`} title="Axes de progression" keyValue={totalErr} keyClass={totalErr ? 'loss' : 'muted'} keyLabel="erreurs liées · 20 dern."
      actions={<button className="btn" onClick={() => setEdit({})}>Ajouter un axe</button>}>
      {suggestions.length > 0 && (
        <Panel title="Changements de niveau suggérés" info={`${suggestions.length}`}>
          <div className="rows">
            {suggestions.map((s) => (
              <div key={s.subskill_id} className="row">
                <span className="grow">{s.name} <span className="muted">— {s.reason}</span></span>
                <span className="tech">{LEVELS[s.from]} → {LEVELS[s.to]}</span>
                <button className="btn" onClick={() => act(() => window.api.crud.update('subskill', s.subskill_id, { level: s.to }), 'Niveau mis à jour')}>Appliquer</button>
              </div>
            ))}
          </div>
        </Panel>
      )}
      {!axes.length && <Empty title="Ajoute ton premier axe" text="Un axe regroupe ce qu'il faut maîtriser : clear et pathing, tracking, vision…" action={<button className="btn primary" onClick={() => setEdit({})}>Ajouter un axe</button>} />}
      {axes.length > 0 && (
        <Panel>
          <div className="rows">
            <div className="row" style={{ minHeight: 0 }}><span className="grow label">Axe</span><span className="label" style={{ width: 140 }}>Niveau global</span><span className="label" style={{ width: 70, textAlign: 'right' }}>Erreurs 20</span><span className="label" style={{ width: 100 }}>Tendance</span><span style={{ width: 72 }} /></div>
            {axes.map((a, i) => (
              <div key={a.id} className="row click" onClick={() => setOpen(a.id)}>
                <span className="grow">{a.name} <span className="tech">{subskills.filter((s) => s.axis_id === a.id).length} sous-comp.</span></span>
                <span style={{ width: 140 }} className="hstack"><span style={{ width: 80 }}><Progress value={(a.level ?? 0) / 100} /></span><span className="mono small">{a.level ?? '—'}%</span></span>
                <span className={`mono ${a.errors20 ? 'loss' : 'muted'}`} style={{ width: 70, textAlign: 'right' }}>{a.errors20}</span>
                {/* Une hausse d'erreurs est mauvaise : rouge. */}
                <span className={`mono small ${a.trend === 'hausse' ? 'loss' : a.trend === 'baisse' ? 'win' : 'muted'}`} style={{ width: 100 }}>{a.trend ? TREND[a.trend] : '—'}</span>
                <span style={{ width: 72, flexWrap: 'nowrap', gap: 0 }} className="hstack">
                  <button className="btn ghost" disabled={!i} onClick={(e) => { e.stopPropagation(); move(i, -1); }} aria-label="Monter">↑</button>
                  <button className="btn ghost" disabled={i === axes.length - 1} onClick={(e) => { e.stopPropagation(); move(i, 1); }} aria-label="Descendre">↓</button>
                </span>
              </div>
            ))}
          </div>
        </Panel>
      )}
      <Drills />
      {open && <AxisWindow axis={axes.find((a) => a.id === open)} subskills={subskills.filter((s) => s.axis_id === open)} tab0={params?.tab} onClose={() => setOpen(null)} onEdit={(a) => setEdit(a)} />}
      {edit && <EditModal table="axis" title={edit.id ? 'Renommer l\'axe' : 'Nouvel axe'} fields={[{ key: 'name', label: 'Nom', full: true }]} initial={edit} fixed={{ sort: axes.length }} required={['name']} onClose={() => setEdit(null)} onDelete={() => setOpen(null)} />}
    </Page>
  );
}

function AxisWindow({ axis, subskills, tab0, onClose, onEdit }) {
  const [tab, setTab] = useState(tab0 ?? 'sous');
  if (!axis) return null;
  return (
    <Modal wide title={axis.name} onClose={onClose}>
      <div className="between">
        <Tabs value={tab} onChange={setTab} tabs={[['sous', 'Sous-compétences'], ['ressources', 'Ressources'], ['exercices', 'Exercices'], ['notes', 'Notes'], ['erreurs', 'Erreurs liées']]} />
        <button className="btn ghost" onClick={() => onEdit(axis)}>Renommer</button>
      </div>
      {tab === 'sous' && <Subskills axis={axis} subskills={subskills} />}
      {tab === 'ressources' && <Resources axisId={axis.id} subskills={subskills} />}
      {tab === 'exercices' && <Exercises axisId={axis.id} subskills={subskills} />}
      {tab === 'notes' && <AxisNotes axis={axis} />}
      {tab === 'erreurs' && <LinkedErrors axisId={axis.id} onClose={onClose} />}
    </Modal>
  );
}

function Subskills({ axis, subskills }) {
  const act = useAction();
  const [edit, setEdit] = useState(null);
  return (
    <div className="stack">
      <div className="rows">
        {subskills.map((s) => (
          <div key={s.id} className="row">
            <div className="wrap">
              <div>{s.name}</div>
              <div className="secondary small">{s.mastery_def || 'Pas de définition de « maîtrisé ».'}</div>
            </div>
            <span className={`mono ${s.errors20 ? 'loss' : 'muted'}`} title="erreurs liées · 20 dernières parties">×{s.errors20}</span>
            <span className={`mono small ${s.errors20 > s.errorsPrev20 ? 'loss' : s.errors20 < s.errorsPrev20 ? 'win' : 'muted'}`} title="évolution vs 20 précédentes">{s.errors20 - s.errorsPrev20 > 0 ? '+' : ''}{s.errors20 - s.errorsPrev20}</span>
            <select className="input" style={{ width: 130 }} value={s.level} onChange={(e) => act(() => window.api.crud.update('subskill', s.id, { level: e.target.value }))}>
              {Object.entries(LEVELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <button className="btn ghost" onClick={() => setEdit(s)}>Modifier</button>
          </div>
        ))}
        {!subskills.length && <div className="muted">Liste tout ce qu'il faut maîtriser dans cet axe.</div>}
      </div>
      <div><button className="btn" onClick={() => setEdit({})}>Ajouter une sous-compétence</button></div>
      {edit && <EditModal table="subskill" title={edit.id ? 'Modifier' : 'Nouvelle sous-compétence'} initial={edit} fixed={{ axis_id: axis.id, sort: subskills.length }} required={['name']}
        fields={[{ key: 'name', label: 'Nom', full: true }, { key: 'mastery_def', label: 'Maîtrisé quand… (une phrase)', full: true }, { key: 'level', label: 'Niveau', type: 'select', allowEmpty: false, options: Object.entries(LEVELS) }]}
        onClose={() => setEdit(null)} />}
    </div>
  );
}

const ytId = (url) => url?.match(/(?:youtu\.be\/|v=)([\w-]{11})/)?.[1];

export function Resources({ axisId, subskills, all }) {
  const act = useAction();
  const { data } = useLoad(async () => ({
    list: await window.api.crud.list('resource', all ? {} : { axis_id: axisId }, 'created_at desc'),
    stamps: await window.api.crud.list('resource_timestamp', {}, 't_s'),
    axes: await window.api.crud.list('axis'),
    allSubs: await window.api.crud.list('subskill'),
  }), [axisId, all]);
  const [edit, setEdit] = useState(null);
  const [filter, setFilter] = useState({ status: '', axis: '', sub: '' });
  const [stamp, setStamp] = useState({});
  if (!data) return null;
  const subs = subskills ?? data.allSubs;
  const list = data.list.filter((r) => (!filter.status || r.status === filter.status) && (!filter.axis || r.axis_id === Number(filter.axis)) && (!filter.sub || r.subskill_id === Number(filter.sub)));
  const openAt = (r, t) => window.api.app.openExternal(ytId(r.url) ? `https://www.youtube.com/watch?v=${ytId(r.url)}&t=${t}s` : r.url);
  return (
    <div className="stack">
      <div className="toolbar">
        {all && <select className="input" value={filter.axis} onChange={(e) => setFilter({ ...filter, axis: e.target.value, sub: '' })}><option value="">Tous les axes</option>{data.axes.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
        <select className="input" value={filter.sub} onChange={(e) => setFilter({ ...filter, sub: e.target.value })}><option value="">Toutes les sous-compétences</option>{subs.filter((s) => !filter.axis || s.axis_id === Number(filter.axis)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select className="input" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}><option value="">Tous les statuts</option>{Object.entries(RES_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setEdit({ axis_id: axisId ?? null, kind: 'video', status: 'a_regarder' })}>Ajouter une ressource</button>
      </div>
      <div className="rows">
        {list.map((r) => (
          <div key={r.id} className="row" style={{ alignItems: 'flex-start' }}>
            <div className="wrap stack" style={{ gap: 4 }}>
              <div className="hstack">
                <span className="click" style={{ textDecoration: 'underline' }} onClick={() => r.url && window.api.app.openExternal(r.url)}>{r.title}</span>
                <span className="tech">{r.kind === 'video' ? 'vidéo' : 'article'}</span>
                {r.subskill_id && <Badge>{subs.find((s) => s.id === r.subskill_id)?.name}</Badge>}
                {all && r.axis_id && <span className="tech">{data.axes.find((a) => a.id === r.axis_id)?.name}</span>}
              </div>
              {r.notes && <div className="secondary small" style={{ whiteSpace: 'pre-wrap' }}>{r.notes}</div>}
              {r.kind === 'video' && (
                <div className="hstack">
                  {data.stamps.filter((s) => s.resource_id === r.id).map((s) => (
                    <span key={s.id} className="badge click" title="Ouvrir à ce moment" onClick={() => openAt(r, s.t_s)}>{mmss(s.t_s * 1000)} {s.label}
                      <span className="faint" onClick={(e) => { e.stopPropagation(); act(() => window.api.crud.remove('resource_timestamp', s.id)); }}> ×</span></span>
                  ))}
                  <input className="input mono" style={{ width: 70 }} placeholder="12:34" value={stamp[r.id]?.t ?? ''} onChange={(e) => setStamp({ ...stamp, [r.id]: { ...stamp[r.id], t: e.target.value } })} />
                  <input className="input" style={{ width: 160 }} placeholder="moment important" value={stamp[r.id]?.label ?? ''} onChange={(e) => setStamp({ ...stamp, [r.id]: { ...stamp[r.id], label: e.target.value } })} />
                  <button className="btn ghost" onClick={() => {
                    const m = String(stamp[r.id]?.t ?? '').match(/^(\d{1,3}):(\d{2})$/);
                    if (!m) return;
                    act(() => window.api.crud.insert('resource_timestamp', { resource_id: r.id, t_s: Number(m[1]) * 60 + Number(m[2]), label: stamp[r.id]?.label || null }));
                    setStamp({ ...stamp, [r.id]: {} });
                  }}>Ajouter le timestamp</button>
                </div>
              )}
            </div>
            <select className="input" style={{ width: 160 }} value={r.status} onChange={(e) => act(() => window.api.crud.update('resource', r.id, { status: e.target.value }))}>
              {Object.entries(RES_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <button className="btn ghost" onClick={() => setEdit(r)}>Modifier</button>
          </div>
        ))}
        {!list.length && <div className="muted">Aucune ressource.</div>}
      </div>
      {edit && <EditModal table="resource" title={edit.id ? 'Modifier la ressource' : 'Nouvelle ressource'} initial={edit} required={['title']}
        fields={[
          { key: 'title', label: 'Titre', full: true }, { key: 'url', label: 'Lien', full: true },
          { key: 'kind', label: 'Type', type: 'select', allowEmpty: false, options: [['video', 'vidéo'], ['article', 'article']] },
          { key: 'status', label: 'Statut', type: 'select', allowEmpty: false, options: Object.entries(RES_STATUS) },
          { key: 'axis_id', label: 'Axe', type: 'select', numeric: true, options: data.axes.map((a) => [a.id, a.name]) },
          { key: 'subskill_id', label: 'Sous-compétence visée', type: 'select', numeric: true, options: data.allSubs.map((s) => [s.id, `${data.axes.find((a) => a.id === s.axis_id)?.name} · ${s.name}`]) },
          { key: 'notes', label: 'Notes', type: 'textarea' }, { key: 'tags', label: 'Tags' },
        ]} onClose={() => setEdit(null)} />}
    </div>
  );
}

function Exercises({ axisId, subskills }) {
  const act = useAction();
  const { data } = useLoad(async () => ({ ex: await window.api.crud.list('exercise', { axis_id: axisId }), scores: await window.api.crud.list('exercise_score', {}, 'at') }), [axisId]);
  const [edit, setEdit] = useState(null);
  const [val, setVal] = useState({});
  if (!data) return null;
  return (
    <div className="stack">
      {data.ex.map((x) => {
        const sc = data.scores.filter((s) => s.exercise_id === x.id);
        const best = sc.length ? (x.higher_is_better ? Math.max(...sc.map((s) => s.value)) : Math.min(...sc.map((s) => s.value))) : null;
        const last = sc.at(-1);
        const reached = best != null && x.target != null && (x.higher_is_better ? best >= x.target : best <= x.target);
        return (
          <Panel key={x.id} title={x.name} info={`objectif ${x.target ?? '—'} ${x.unit ?? ''}`} actions={<button className="btn ghost" onClick={() => setEdit(x)}>Modifier</button>}>
            <div className="stack">
              {x.description && <div className="secondary small">{x.description}</div>}
              <div className="hstack">
                <span className="label">Record</span><span className={`mono ${reached ? 'win' : ''}`}>{best ?? '—'} {x.unit}</span>
                <span className="label">Dernier</span><span className="mono">{last ? `${last.value} ${x.unit ?? ''}` : '—'}</span>
                <span className="label">Essais</span><span className="mono">{sc.length}</span>
                {x.subskill_id && <Badge>{subskills.find((s) => s.id === x.subskill_id)?.name}</Badge>}
              </div>
              {sc.length > 1 && <LineChart height={90} points={sc.map((s) => ({ x: s.at, y: s.value }))} refLine={x.target} yFmt={(v) => num(v, 1)} />}
              <div className="hstack">
                <input className="input mono" style={{ width: 110 }} placeholder={`score (${x.unit ?? ''})`} value={val[x.id] ?? ''} onChange={(e) => setVal({ ...val, [x.id]: e.target.value })} />
                <button className="btn" disabled={!Number.isFinite(parseFloat(String(val[x.id]).replace(',', '.')))} onClick={() => { act(() => window.api.crud.insert('exercise_score', { exercise_id: x.id, at: Date.now(), value: parseFloat(String(val[x.id]).replace(',', '.')) }), 'Score ajouté'); setVal({ ...val, [x.id]: '' }); }}>Ajouter un score</button>
                {sc.length > 0 && <span className="tech">dernier essai {isoDate(last.at)}</span>}
              </div>
            </div>
          </Panel>
        );
      })}
      {!data.ex.length && <div className="muted">Exemple : « full clear chronométré », objectif en secondes, plus petit = mieux.</div>}
      <div><button className="btn" onClick={() => setEdit({ higher_is_better: 1 })}>Ajouter un exercice</button></div>
      {edit && <EditModal table="exercise" title={edit.id ? 'Modifier l\'exercice' : 'Nouvel exercice'} initial={edit} fixed={{ axis_id: axisId }} required={['name']}
        fields={[
          { key: 'name', label: 'Nom', full: true }, { key: 'description', label: 'Consignes', type: 'textarea' },
          { key: 'target', label: 'Objectif chiffré', type: 'number' }, { key: 'unit', label: 'Unité (s, CS, %…)' },
          { key: 'higher_is_better', label: 'Sens', type: 'select', numeric: true, allowEmpty: false, options: [[1, 'plus grand = mieux'], [0, 'plus petit = mieux']] },
          { key: 'subskill_id', label: 'Sous-compétence', type: 'select', numeric: true, options: subskills.map((s) => [s.id, s.name]) },
        ]} onClose={() => setEdit(null)} />}
    </div>
  );
}

function AxisNotes({ axis }) {
  const act = useAction();
  const [text, setText] = useState(axis.notes ?? '');
  return (
    <div className="stack">
      <div className="secondary small">Ce que tu as compris, tes règles personnelles (« je ne lance jamais un dragon sans savoir où est le jungler adverse »).</div>
      <textarea className="input" rows={12} value={text} onChange={(e) => setText(e.target.value)} />
      <div><button className="btn" disabled={text === (axis.notes ?? '')} onClick={() => act(() => window.api.crud.update('axis', axis.id, { notes: text }), 'Notes enregistrées')}>Enregistrer les notes</button></div>
    </div>
  );
}

function LinkedErrors({ axisId, onClose }) {
  const { navigate } = useStore();
  const { data } = useLoad(async () => {
    const games = await window.api.sv('journalList', {});
    const byId = new Map(games.map((g) => [g.match_id, g]));
    const errs = await window.api.crud.list('game_error', { axis_id: axisId }, 'created_at desc');
    const types = await window.api.crud.list('error_type');
    return errs.filter((e) => e.match_id).map((e) => ({ ...e, game: byId.get(e.match_id), type: types.find((t) => t.id === e.error_type_id) }));
  }, [axisId]);
  if (!data) return null;
  return (
    <div className="rows">
      {data.map((e) => (
        <div key={e.id} className="row click" onClick={() => { onClose(); navigate('journal', { matchId: e.match_id, t: e.t_ms }); }}>
          <span className="mono muted small">{e.game ? dateTime(e.game.game_start_ms) : '—'}</span>
          <span className="mono">{mmss(e.t_ms)}</span>
          <span className="loss">{e.type?.label}</span>
          <span className="grow secondary">{e.comment}</span>
          <span className="small muted">{e.game ? `${champ(e.game.champion)} > ${champ(e.game.opp_champion)}` : ''}</span>
          <SeverityBadge s={e.severity} />
        </div>
      ))}
      {!data.length && <div className="muted">Aucune erreur rattachée à cet axe.</div>}
    </div>
  );
}
