// Structures et équipe : recherche de structure, try-outs, CV joueur, scrims, équipes adverses, notes de communication.

import { useState } from 'react';
import { Page, Panel, Tabs, EditModal, Empty, Badge, SeverityBadge, Modal, Champ } from '../components/ui.jsx';
import { useLoad, useAction } from '../lib/store.jsx';
import ErrorForm from '../components/ErrorForm.jsx';
import Cv from './Cv.jsx';
import { STRUCT_STATUS, dateTime, isoDate, mmss, champ, pct, num, signed } from '../lib/format.js';

export default function Structures() {
  const [tab, setTab] = useState('structures');
  const { data } = useLoad(() => window.api.crud.list('structure'), []);
  const live = (data ?? []).filter((s) => !['refus'].includes(s.status)).length;
  return (
    <Page tech="phase · rejoindre_une_structure" title="Structures et équipe" keyValue={live} keyLabel="structures suivies">
      <Tabs value={tab} onChange={setTab} tabs={[['structures', 'Structures'], ['cv', 'CV joueur'], ['scrims', 'Journal de scrims'], ['adverses', 'Équipes adverses'], ['notes', 'Communication et shotcall']]} />
      {tab === 'structures' && <StructureList />}
      {tab === 'cv' && <Cv />}
      {tab === 'scrims' && <Scrims />}
      {tab === 'adverses' && <Opponents />}
      {tab === 'notes' && <TeamNotes />}
    </Page>
  );
}

const STRUCT_FIELDS = [
  { key: 'name', label: 'Nom' }, { key: 'level', label: 'Niveau (ex. Éme/Dia, div 2)' },
  { key: 'roles_wanted', label: 'Rôles recherchés' }, { key: 'status', label: 'Statut', type: 'select', allowEmpty: false, options: Object.entries(STRUCT_STATUS) },
  { key: 'contact', label: 'Contact' }, { key: 'link', label: 'Lien (Discord, X…)' },
  { key: 'follow_up_date', label: 'Date de relance', type: 'date' }, { key: 'notes', label: 'Notes', type: 'textarea' },
];

function StructureList() {
  const { data } = useLoad(async () => ({ list: await window.api.crud.list('structure', {}, 'name'), players: await window.api.crud.list('tracked_player'), tryouts: await window.api.crud.list('tryout', {}, 'date desc') }), []);
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null);
  if (!data) return null;
  const s = data.list.find((x) => x.id === sel) ?? data.list[0];
  const today = isoDate(Date.now());
  return (
    <div className="split">
      <Panel title="Structures" actions={<button className="btn ghost" onClick={() => setEdit({ status: 'reperee' })}>Ajouter</button>}>
        <div className="rows">
          {data.list.map((x) => (
            <div key={x.id} className="row click" style={x.id === s?.id ? { background: 'var(--hover)' } : null} onClick={() => setSel(x.id)}>
              <span className="grow">{x.name}</span>
              {x.follow_up_date && <span className={`mono small ${x.follow_up_date <= today ? '' : 'muted'}`} title="relance">{x.follow_up_date.slice(5).split('-').reverse().join('/')}</span>}
              <span className="tech">{STRUCT_STATUS[x.status]}</span>
            </div>
          ))}
          {!data.list.length && <div className="muted">Ajoute les structures que tu vises.</div>}
        </div>
      </Panel>
      {s ? <StructureDetail s={s} players={data.players.filter((p) => p.structure_id === s.id)} tryouts={data.tryouts.filter((t) => t.structure_id === s.id)} onEdit={() => setEdit(s)} /> : <Empty title="Ajoute ta première structure" text="Suis les équipes visées : statut, contact, relance, try-outs." action={<button className="btn primary" onClick={() => setEdit({ status: 'reperee' })}>Ajouter une structure</button>} />}
      {edit && <EditModal table="structure" title={edit.id ? 'Modifier la structure' : 'Nouvelle structure'} initial={edit} fields={STRUCT_FIELDS} required={['name']} onClose={() => setEdit(null)} onSaved={(r) => setSel(r.id)} />}
    </div>
  );
}

function StructureDetail({ s, players, tryouts, onEdit }) {
  const [tryout, setTryout] = useState(null);
  return (
    <div className="stack">
      <Panel title={s.name} info={STRUCT_STATUS[s.status]} actions={<>{s.link && /^https?:/.test(s.link) && <button className="btn ghost" onClick={() => window.api.app.openExternal(s.link)}>Ouvrir le lien</button>}<button className="btn ghost" onClick={onEdit}>Modifier</button></>}>
        <div className="kv">
          <span className="label">Niveau</span><span>{s.level ?? '—'}</span>
          <span className="label">Rôles recherchés</span><span>{s.roles_wanted ?? '—'}</span>
          <span className="label">Contact</span><span>{s.contact ?? '—'}</span>
          <span className="label">Relance</span><span className="mono">{s.follow_up_date ?? '—'}</span>
          <span className="label">Notes</span><span className="secondary" style={{ whiteSpace: 'pre-wrap' }}>{s.notes ?? '—'}</span>
        </div>
      </Panel>
      <Players players={players} fixed={{ structure_id: s.id }} />
      <Panel title="Try-outs" actions={<button className="btn ghost" onClick={() => setTryout({ date: isoDate(Date.now()) })}>Ajouter</button>}>
        <div className="rows">
          {tryouts.map((t) => (
            <div key={t.id} className="row click" style={{ alignItems: 'flex-start' }} onClick={() => setTryout(t)}>
              <span className="mono small muted">{t.date}</span>
              <div className="wrap"><div>{t.summary ?? '—'}</div>{t.feedback && <div className="secondary small">Retours : {t.feedback}</div>}</div>
              {t.result && <Badge>{t.result}</Badge>}
            </div>
          ))}
          {!tryouts.length && <div className="muted">Aucun try-out.</div>}
        </div>
      </Panel>
      {tryout && <EditModal table="tryout" title="Try-out" initial={tryout} fixed={{ structure_id: s.id }} required={['date']} onClose={() => setTryout(null)}
        fields={[{ key: 'date', label: 'Date', type: 'date' }, { key: 'result', label: 'Résultat' }, { key: 'summary', label: 'Déroulé', type: 'textarea' }, { key: 'feedback', label: 'Retours reçus', type: 'textarea' }]} />}
    </div>
  );
}

/** Joueurs suivis par Riot ID : rang et champions les plus joués via l'API (3 requêtes par joueur). */
function Players({ players, fixed }) {
  const act = useAction();
  const [edit, setEdit] = useState(null);
  return (
    <Panel title="Joueurs" info="rang · champions via l'API" actions={<>
      {players.length > 0 && <button className="btn ghost" onClick={() => act(async () => { for (const p of players) await window.api.riot.refreshPlayer(p.id); }, 'Joueurs mis à jour')}>Mettre à jour</button>}
      <button className="btn ghost" onClick={() => setEdit({})}>Ajouter</button>
    </>}>
      <div className="rows">
        {players.map((p) => (
          <div key={p.id} className="row click" onClick={() => setEdit(p)}>
            <span className="tech" style={{ width: 50 }}>{p.role ?? ''}</span>
            <span className="mono grow">{p.riot_id}</span>
            <span className="mono small">{p.rank_text ?? '—'}</span>
            <span className="small secondary" style={{ width: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.top_champions ?? ''}</span>
          </div>
        ))}
        {!players.length && <div className="muted">Ajoute les joueurs par leur Riot ID (nom#tag).</div>}
      </div>
      {edit && <EditModal table="tracked_player" title={edit.id ? 'Joueur' : 'Nouveau joueur'} initial={edit} fixed={fixed} required={['riot_id']} onClose={() => setEdit(null)}
        fields={[{ key: 'riot_id', label: 'Riot ID (nom#tag)', mono: true }, { key: 'role', label: 'Rôle' }]} />}
    </Panel>
  );
}

function Scrims() {
  const { data } = useLoad(async () => ({ list: await window.api.crud.list('scrim', {}, 'at desc'), errors: await window.api.crud.list('game_error', {}, 't_ms'), types: await window.api.crud.list('error_type') }), []);
  const [edit, setEdit] = useState(null);
  const [sel, setSel] = useState(null);
  const [err, setErr] = useState(null);
  if (!data) return null;
  const s = data.list.find((x) => x.id === sel);
  const errs = s ? data.errors.filter((e) => e.scrim_id === s.id) : [];
  const typeOf = (id) => data.types.find((t) => t.id === id);
  return (
    <div className="split">
      <Panel title="Scrims" info={`${data.list.filter((x) => x.result === 'V').length}V ${data.list.filter((x) => x.result === 'D').length}D`} actions={<button className="btn ghost" onClick={() => setEdit({ at: Date.now() })}>Ajouter</button>}>
        <div className="rows">
          {data.list.map((x) => (
            <div key={x.id} className="row click" style={x.id === sel ? { background: 'var(--hover)' } : null} onClick={() => setSel(x.id)}>
              <span className="mono small muted">{dateTime(x.at)}</span><span className="grow">{x.opponent}</span>
              <span className={`mono ${x.result === 'V' ? 'win' : x.result === 'D' ? 'loss' : 'muted'}`}>{x.result ?? '—'}</span>
              <span className={`mono small ${data.errors.some((e) => e.scrim_id === x.id) ? 'loss' : 'muted'}`}>×{data.errors.filter((e) => e.scrim_id === x.id).length}</span>
            </div>
          ))}
          {!data.list.length && <div className="muted">Aucun scrim.</div>}
        </div>
      </Panel>
      {s && (
        <div className="stack">
          <Panel title={`vs ${s.opponent}`} info={dateTime(s.at)} actions={<button className="btn ghost" onClick={() => setEdit(s)}>Modifier</button>}>
            <div className="kv"><span className="label">Draft</span><span style={{ whiteSpace: 'pre-wrap' }}>{s.draft ?? '—'}</span><span className="label">Notes</span><span className="secondary" style={{ whiteSpace: 'pre-wrap' }}>{s.notes ?? '—'}</span></div>
          </Panel>
          <Panel title="Erreurs" actions={<button className="btn primary" onClick={() => setErr({})}>Ajouter une erreur</button>}>
            <div className="rows">
              {errs.map((e) => <div key={e.id} className="row click" onClick={() => setErr(e)}><span className="mono">{mmss(e.t_ms)}</span><span className="loss">{typeOf(e.error_type_id)?.label}</span>{typeOf(e.error_type_id)?.team ? <span className="tech">équipe</span> : null}<span className="grow secondary">{e.comment}</span><SeverityBadge s={e.severity} /></div>)}
              {!errs.length && <div className="muted">Même système que le journal solo, avec le type « erreur d'équipe ».</div>}
            </div>
          </Panel>
        </div>
      )}
      {edit && <ScrimModal s={edit} onClose={() => setEdit(null)} onSaved={(r) => setSel(r.id)} />}
      {err && s && <ErrorForm scrimId={s.id} team initial={err.id ? err : {}} onClose={() => setErr(null)} />}
    </div>
  );
}

function ScrimModal({ s, onClose, onSaved }) {
  const act = useAction();
  const d = new Date(s.at);
  const [v, setV] = useState({ ...s, date: isoDate(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
  const save = async () => {
    const [y, m, dd] = v.date.split('-').map(Number);
    const [hh, mm] = v.time.split(':').map(Number);
    const row = { at: new Date(y, m - 1, dd, hh, mm).getTime(), opponent: v.opponent, draft: v.draft || null, result: v.result || null, notes: v.notes || null };
    const r = await act(() => (s.id ? window.api.crud.update('scrim', s.id, row) : window.api.crud.insert('scrim', row)), 'Scrim enregistré');
    if (r) { onSaved(r); onClose(); }
  };
  return (
    <Modal title={s.id ? 'Scrim' : 'Nouveau scrim'} onClose={onClose} footer={<>
      {s.id && <button className="btn ghost danger" style={{ marginRight: 'auto' }} onClick={async () => { if (window.confirm('Supprimer ce scrim et ses erreurs ?')) { await act(() => window.api.crud.remove('scrim', s.id)); onClose(); } }}>Supprimer</button>}
      <button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={!v.opponent} onClick={save}>Enregistrer</button>
    </>}>
      <div className="form">
        <label className="field"><span className="label">Adversaire</span><input className="input" value={v.opponent ?? ''} onChange={(e) => setV({ ...v, opponent: e.target.value })} /></label>
        <label className="field"><span className="label">Résultat</span><select className="input" value={v.result ?? ''} onChange={(e) => setV({ ...v, result: e.target.value })}><option value="">—</option><option value="V">victoire</option><option value="D">défaite</option></select></label>
        <label className="field"><span className="label">Date</span><input className="input mono" type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
        <label className="field"><span className="label">Heure</span><input className="input mono" type="time" value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} /></label>
        <label className="field full"><span className="label">Draft</span><textarea className="input" value={v.draft ?? ''} onChange={(e) => setV({ ...v, draft: e.target.value })} /></label>
        <label className="field full"><span className="label">Notes</span><textarea className="input" value={v.notes ?? ''} onChange={(e) => setV({ ...v, notes: e.target.value })} /></label>
      </div>
    </Modal>
  );
}

function Opponents() {
  const { data } = useLoad(async () => ({ teams: await window.api.crud.list('opponent_team', {}, 'name'), players: await window.api.crud.list('tracked_player') }), []);
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null);
  if (!data) return null;
  const t = data.teams.find((x) => x.id === sel) ?? data.teams[0];
  return (
    <div className="split">
      <Panel title="Équipes adverses" actions={<button className="btn ghost" onClick={() => setEdit({})}>Ajouter</button>}>
        <div className="rows">{data.teams.map((x) => <div key={x.id} className="row click" style={x.id === t?.id ? { background: 'var(--hover)' } : null} onClick={() => setSel(x.id)}><span className="grow">{x.name}</span></div>)}
          {!data.teams.length && <div className="muted">Aucune équipe.</div>}</div>
      </Panel>
      {t && (
        <div className="stack">
          <Panel title={t.name} actions={<button className="btn ghost" onClick={() => setEdit(t)}>Modifier</button>}>
            <div className="kv"><span className="label">Tendances</span><span style={{ whiteSpace: 'pre-wrap' }}>{t.tendencies ?? '—'}</span><span className="label">Notes</span><span className="secondary" style={{ whiteSpace: 'pre-wrap' }}>{t.notes ?? '—'}</span></div>
          </Panel>
          <Players players={data.players.filter((p) => p.opponent_team_id === t.id)} fixed={{ opponent_team_id: t.id }} />
        </div>
      )}
      {edit && <EditModal table="opponent_team" title={edit.id ? 'Équipe adverse' : 'Nouvelle équipe adverse'} initial={edit} required={['name']} onClose={() => setEdit(null)} onSaved={(r) => setSel(r.id)}
        fields={[{ key: 'name', label: 'Nom', full: true }, { key: 'tendencies', label: 'Tendances notées', type: 'textarea' }, { key: 'notes', label: 'Notes', type: 'textarea' }]} />}
    </div>
  );
}

function TeamNotes() {
  const { data } = useLoad(() => window.api.crud.list('team_note', {}, 'created_at desc'), []);
  const [edit, setEdit] = useState(null);
  if (!data) return null;
  return (
    <Panel title="Notes de communication et de shotcall" actions={<button className="btn ghost" onClick={() => setEdit({ kind: 'communication' })}>Ajouter</button>}>
      <div className="rows">
        {data.map((n) => (
          <div key={n.id} className="row click" style={{ alignItems: 'flex-start' }} onClick={() => setEdit(n)}>
            <span className="tech" style={{ width: 100 }}>{n.kind}</span>
            <div className="wrap"><div>{n.title}</div><div className="secondary small" style={{ whiteSpace: 'pre-wrap' }}>{n.text}</div></div>
          </div>
        ))}
        {!data.length && <div className="muted">Calls, mots-clés, règles d'équipe.</div>}
      </div>
      {edit && <EditModal table="team_note" title="Note d'équipe" initial={edit} required={['title']} onClose={() => setEdit(null)}
        fields={[{ key: 'title', label: 'Titre', full: true }, { key: 'kind', label: 'Type', type: 'select', allowEmpty: false, options: [['communication', 'communication'], ['shotcall', 'shotcall']] }, { key: 'text', label: 'Texte', type: 'textarea', rows: 6 }]} />}
    </Panel>
  );
}
