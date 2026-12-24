// Emploi du temps : semaine à créneaux typés, validation (auto pour ranked), respect du planning, heures réelles, modèles.

import { useState } from 'react';
import { Page, Panel, Modal, EditModal, Empty, Tabs, Badge, Form } from '../components/ui.jsx';
import { useLoad, useAction } from '../lib/store.jsx';
import { DAYS, SLOT_TYPES, hhmm, weekStart, addDays, pct, num, dateTime } from '../lib/format.js';

const STATUS = { fait: 'fait', partiel: 'partiel', saute: 'sauté' };

export default function Planning() {
  const [week, setWeek] = useState(weekStart(Date.now()));
  const [tab, setTab] = useState('semaine');
  const act = useAction();
  const { data } = useLoad(async () => ({
    w: await window.api.sv('scheduleWeek', week),
    templates: await window.api.crud.list('schedule_template'),
    activeTpl: await window.api.settings.get('active_template_id', null),
    axes: await window.api.crud.list('axis'), subskills: await window.api.crud.list('subskill'),
    session: (await window.api.sv('dashboard')).session,
  }), [week]);
  const [slotOpen, setSlotOpen] = useState(null);
  const [eventEdit, setEventEdit] = useState(null);
  if (!data) return null;
  const { w } = data;
  const now = Date.now();
  const rate = w.stats.respectRate;

  return (
    <Page tech={`semaine · ${w.week}`} title="Planning" keyValue={pct(rate)} keyLabel="respect du planning · semaine" keyClass={rate == null ? 'muted' : 'accent'}>
      <Tabs value={tab} onChange={setTab} tabs={[['semaine', 'Semaine'], ['modeles', 'Modèles de semaine']]} />
      {tab === 'semaine' && <>
        <div className="toolbar">
          <button className="btn ghost" onClick={() => setWeek(addDays(week, -7))}>← Semaine précédente</button>
          <button className="btn ghost" onClick={() => setWeek(weekStart(Date.now()))}>Cette semaine</button>
          <button className="btn ghost" onClick={() => setWeek(addDays(week, 7))}>Semaine suivante →</button>
          <span style={{ marginLeft: 'auto' }} className="hstack">
            {data.session ? <><Badge>session en cours depuis {dateTime(data.session.started_at)}</Badge><button className="btn" onClick={() => act(() => window.api.session.end(), 'Session terminée')}>Terminer la session</button></> : null}
            <button className="btn" onClick={() => setEventEdit({ at: now, duration_min: 60, type: 'scrim' })}>Ajouter un évènement d'équipe</button>
          </span>
        </div>
        {!w.templateId && <Empty title="Crée ton modèle de semaine" text="Les créneaux typés (ranked, review, théorie…) servent à comparer le prévu au réel." action={<button className="btn primary" onClick={() => setTab('modeles')}>Ouvrir les modèles</button>} />}
        {w.slots.length > 0 && <WeekGrid w={w} now={now} onSlot={setSlotOpen} onEvent={setEventEdit} />}
        {w.slots.length > 0 && (
          <div className="hstack small secondary" style={{ flexWrap: 'wrap', gap: 14 }}>
            {Object.keys(SLOT_TYPES).filter((k) => w.slots.some((s) => s.type === k)).map((k) => <span key={k} className="hstack" style={{ gap: 6 }}><span className={`wk-slot t-${k}`} style={{ position: 'static', width: 14, height: 12, padding: 0 }} />{SLOT_TYPES[k]}</span>)}
          </div>
        )}
        <div className="panels">
          <Panel title="Heures réelles" info="semaine · phase">
            <div className="rows">
              {Object.keys(SLOT_TYPES).filter((k) => w.stats.hoursByType[k] || w.phaseStats?.hoursByType[k]).map((k) => (
                <div key={k} className="row"><span className="grow">{SLOT_TYPES[k]}</span><span className="mono">{num(w.stats.hoursByType[k] ?? 0, 1)} h</span><span className="mono muted">{w.phaseStats ? `${num(w.phaseStats.hoursByType[k] ?? 0, 1)} h` : ''}</span></div>
              ))}
            </div>
            <BalanceLine h={w.stats.hoursByType} />
          </Panel>
          <Panel title="Respect par type de créneau" info="semaine · phase">
            <div className="rows">
              {Object.entries(w.stats.respectByType).map(([k, v]) => (
                <div key={k} className="row"><span className="grow">{SLOT_TYPES[k]}</span><span className="mono">{pct(v)}</span><span className="mono muted">{w.phaseStats ? pct(w.phaseStats.respectByType[k]) : ''}</span></div>
              ))}
              {!Object.keys(w.stats.respectByType).length && <div className="muted">Aucun créneau passé cette semaine.</div>}
            </div>
          </Panel>
        </div>
      </>}
      {tab === 'modeles' && <Templates data={data} />}
      {slotOpen && <SlotModal s={slotOpen} week={w.week} session={data.session} onClose={() => setSlotOpen(null)} />}
      {eventEdit && <EventModal e={eventEdit} onClose={() => setEventEdit(null)} />}
    </Page>
  );
}

const PX = 0.9; // hauteur d'une minute dans la grille (px)
const minutesOf = (ms) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };

/** Semaine en grille horaire : un créneau = un bloc placé à son heure, coloré par type ; trait « maintenant » dans le jour courant. */
function WeekGrid({ w, now, onSlot, onEvent }) {
  const ends = w.slots.map((s) => s.start_min + s.duration_min);
  const from = Math.floor(Math.min(...w.slots.map((s) => s.start_min)) / 60) * 60;
  const to = Math.ceil(Math.max(...ends) / 60) * 60;
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  const today = weekStart(now) === w.week ? (new Date(now).getDay() + 6) % 7 : -1;
  const nowMin = minutesOf(now);
  const top = (m) => (m - from) * PX;
  return (
    <div className="wk">
      <div className="wk-head" />
      {DAYS.map((d, i) => <div key={d} className={`wk-head ${i === today ? 'today' : ''}`}><span className="tech">{d}</span> <span className="mono small">{addDays(w.week, i).slice(5).split('-').reverse().join('/')}</span></div>)}
      <div className="wk-hours" style={{ height: top(to) }}>
        {hours.map((h) => <span key={h} className="mono" style={{ top: top(h) }}>{hhmm(h)}</span>)}
      </div>
      {DAYS.map((d, i) => (
        <div key={d} className={`wk-day ${i === today ? 'today' : ''}`} style={{ height: top(to), backgroundSize: `100% ${60 * PX}px`, backgroundPosition: `0 ${-top(from) % (60 * PX)}px` }}>
          {w.slots.filter((s) => s.weekday === i).map((s) => {
            const h = s.duration_min * PX;
            const name = s.subskill_name ?? s.axis_name ?? s.label ?? SLOT_TYPES[s.type];
            const status = s.status ? `${STATUS[s.status]}${s.auto && s.games != null ? ` · ${s.games}/${s.target_games || 1}` : ''}` : null;
            return (
              <div key={s.id} className={`wk-slot t-${s.type} ${s.start <= now && now < s.end ? 'now' : ''} ${s.status ? `st-${s.status}` : ''}`} style={{ top: top(s.start_min), height: h - 2 }}
                title={`${hhmm(s.start_min)} – ${hhmm(s.start_min + s.duration_min)} · ${SLOT_TYPES[s.type]} · ${name}${status ? ` · ${status}` : ''}`} onClick={() => onSlot(s)}>
                <span className="wk-name">{name}{s.target_games ? <span className="mono"> ×{s.target_games}</span> : null}</span>
                {h >= 34 && <span className="mono wk-time">{hhmm(s.start_min)} – {hhmm(s.start_min + s.duration_min)}</span>}
                {status && h >= 50 && <span className={`mono wk-time ${s.status === 'fait' ? 'win' : s.status === 'saute' ? 'loss' : ''}`}>{status}</span>}
              </div>
            );
          })}
          {w.events.filter((e) => (new Date(e.at).getDay() + 6) % 7 === i).map((e) => (
            <div key={`e${e.id}`} className="wk-slot t-scrim" style={{ top: top(minutesOf(e.at)), height: Math.max(18, e.duration_min * PX - 2) }} title={`${e.type} · ${e.title}`} onClick={() => onEvent(e)}>
              <span className="wk-name">{e.title}</span><span className="mono wk-time">{dateTime(e.at).slice(6)} · équipe</span>
            </div>
          ))}
          {i === today && nowMin >= from && nowMin <= to && <div className="wk-now" style={{ top: top(nowMin) }} />}
        </div>
      ))}
    </div>
  );
}

/** Équilibre jeu / analyse : heures de ranked contre heures de review + théorie. */
function BalanceLine({ h }) {
  const play = h.ranked ?? 0;
  const study = (h.review ?? 0) + (h.theorie ?? 0);
  return <div className="tech" style={{ marginTop: 8 }}>jeu {num(play, 1)} h · analyse {num(study, 1)} h · ratio {study ? num(play / study, 1) : '—'}:1</div>;
}

function SlotModal({ s, week, session, onClose }) {
  const act = useAction();
  const [v, setV] = useState({ status: s.status ?? 'fait', reason: s.reason ?? '', actual_min: s.actual_min ?? null });
  const save = async () => {
    const existing = (await window.api.crud.list('slot_log', { slot_id: s.id, week_start: week }))[0];
    const row = { status: v.status, reason: v.status === 'saute' ? v.reason || null : v.reason || null, actual_min: v.actual_min };
    await act(() => (existing ? window.api.crud.update('slot_log', existing.id, row) : window.api.crud.insert('slot_log', { ...row, slot_id: s.id, week_start: week })), 'Créneau mis à jour');
    onClose();
  };
  return (
    <Modal title={`${SLOT_TYPES[s.type]} · ${DAYS[s.weekday]} ${hhmm(s.start_min)}`} onClose={onClose} footer={s.auto ? <button className="btn" onClick={onClose}>Fermer</button> : <><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={v.status === 'partiel' && v.actual_min == null} onClick={save}>Enregistrer</button></>}>
      {(s.subskill_name || s.axis_name) && <div className="secondary">Cible : {s.subskill_name ?? s.axis_name}</div>}
      {s.auto ? (
        <div className="stack">
          <div>Validé automatiquement depuis l'API : <span className="mono">{s.games}</span> partie{s.games > 1 ? 's' : ''} classée{s.games > 1 ? 's' : ''} commencée{s.games > 1 ? 's' : ''} pendant le créneau (objectif <span className="mono">{s.target_games || 1}</span>).</div>
          {!session && s.end > Date.now() && <div><button className="btn" onClick={() => { act(() => window.api.session.start(s.id), 'Session démarrée : les prochaines parties y seront rattachées'); onClose(); }}>Démarrer la session</button></div>}
        </div>
      ) : (
        <div className="form">
          <label className="field"><span className="label">Statut</span>
            <select className="input" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label className="field"><span className="label">{v.status === 'partiel' ? 'Minutes réellement faites' : 'Minutes réelles (vide = durée prévue)'}</span>
            <input className="input mono" type="number" value={v.actual_min ?? ''} onChange={(e) => setV({ ...v, actual_min: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <label className="field full"><span className="label">{v.status === 'saute' ? 'Raison' : 'Note'}</span><input className="input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></label>
        </div>
      )}
    </Modal>
  );
}

function EventModal({ e, onClose }) {
  const d = new Date(e.at);
  const pad = (n) => String(n).padStart(2, '0');
  const [v, setV] = useState({ ...e, date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` });
  const act = useAction();
  const save = async () => {
    const [y, m, dd] = v.date.split('-').map(Number);
    const [hh, mm] = v.time.split(':').map(Number);
    const row = { at: new Date(y, m - 1, dd, hh, mm).getTime(), duration_min: v.duration_min, type: v.type, title: v.title, notes: v.notes ?? null };
    const r = await act(() => (e.id ? window.api.crud.update('team_event', e.id, row) : window.api.crud.insert('team_event', row)), 'Évènement enregistré');
    if (r) onClose();
  };
  return (
    <Modal title={e.id ? 'Évènement d\'équipe' : 'Nouvel évènement d\'équipe'} onClose={onClose} footer={<>
      {e.id && <button className="btn ghost danger" style={{ marginRight: 'auto' }} onClick={async () => { if (window.confirm('Supprimer ?')) { await act(() => window.api.crud.remove('team_event', e.id)); onClose(); } }}>Supprimer</button>}
      <button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={!v.title} onClick={save}>Enregistrer</button>
    </>}>
      <div className="form">
        <label className="field full"><span className="label">Titre</span><input className="input" value={v.title ?? ''} onChange={(x) => setV({ ...v, title: x.target.value })} /></label>
        <label className="field"><span className="label">Type</span><select className="input" value={v.type} onChange={(x) => setV({ ...v, type: x.target.value })}><option value="scrim">scrim</option><option value="match">match</option><option value="review">review</option></select></label>
        <label className="field"><span className="label">Durée (min)</span><input className="input mono" type="number" value={v.duration_min} onChange={(x) => setV({ ...v, duration_min: Number(x.target.value) })} /></label>
        <label className="field"><span className="label">Date</span><input className="input mono" type="date" value={v.date} onChange={(x) => setV({ ...v, date: x.target.value })} /></label>
        <label className="field"><span className="label">Heure</span><input className="input mono" type="time" value={v.time} onChange={(x) => setV({ ...v, time: x.target.value })} /></label>
        <label className="field full"><span className="label">Notes</span><textarea className="input" value={v.notes ?? ''} onChange={(x) => setV({ ...v, notes: x.target.value })} /></label>
      </div>
    </Modal>
  );
}

function Templates({ data }) {
  const act = useAction();
  const [tplId, setTplId] = useState(data.activeTpl ?? data.templates[0]?.id ?? null);
  const slots = useLoad(() => (tplId ? window.api.crud.list('schedule_slot', { template_id: tplId }, 'weekday,start_min') : Promise.resolve([])), [tplId]);
  const [edit, setEdit] = useState(null);
  const [tplEdit, setTplEdit] = useState(null);
  const tpl = data.templates.find((t) => t.id === tplId);
  const fields = [
    { key: 'weekday', label: 'Jour', type: 'select', numeric: true, allowEmpty: false, options: DAYS.map((d, i) => [i, d]) },
    { key: 'hhmm', label: 'Début (HH:MM)', mono: true },
    { key: 'duration_min', label: 'Durée (min)', type: 'number' },
    { key: 'type', label: 'Type', type: 'select', allowEmpty: false, options: Object.entries(SLOT_TYPES) },
    { key: 'target_games', label: 'Parties visées (ranked)', type: 'number' },
    { key: 'label', label: 'Libellé' },
    { key: 'axis_id', label: 'Axe ciblé', type: 'select', numeric: true, options: data.axes.map((a) => [a.id, a.name]) },
    { key: 'subskill_id', label: 'Sous-compétence ciblée', type: 'select', numeric: true, options: data.subskills.map((s) => [s.id, s.name]) },
  ];
  return (
    <div className="split">
      <Panel title="Modèles" actions={<button className="btn ghost" onClick={() => setTplEdit({})}>Ajouter</button>}>
        <div className="rows">
          {data.templates.map((t) => (
            <div key={t.id} className="row click" style={t.id === tplId ? { background: 'var(--hover)' } : null} onClick={() => setTplId(t.id)}>
              <span className="grow">{t.name}</span>
              {data.activeTpl === t.id ? <span className="tech accent">actif</span> : <button className="btn ghost" onClick={(e) => { e.stopPropagation(); act(() => window.api.settings.set('active_template_id', t.id), 'Modèle activé'); }}>Activer</button>}
              <button className="btn ghost" onClick={(e) => { e.stopPropagation(); setTplEdit(t); }}>Renommer</button>
            </div>
          ))}
        </div>
        <div className="tech" style={{ marginTop: 8 }}>un modèle lié à la phase active a priorité</div>
      </Panel>
      {tpl && (
        <Panel title={tpl.name} actions={<button className="btn" onClick={() => setEdit({ template_id: tpl.id, weekday: 0, hhmm: '20:30', duration_min: 60, type: 'ranked' })}>Ajouter un créneau</button>}>
          <div className="rows">
            {(slots.data ?? []).map((s) => (
              <div key={s.id} className="row click" onClick={() => setEdit({ ...s, hhmm: hhmm(s.start_min) })}>
                <span className="mono" style={{ width: 40 }}>{DAYS[s.weekday]}</span><span className="mono">{hhmm(s.start_min)}</span><span className="mono muted">{s.duration_min}′</span>
                <span className="grow">{SLOT_TYPES[s.type]}{s.target_games ? <span className="mono"> ×{s.target_games}</span> : ''} <span className="secondary">{s.label ?? ''}</span></span>
              </div>
            ))}
          </div>
        </Panel>
      )}
      {edit && <SlotEdit edit={edit} fields={fields} onClose={() => setEdit(null)} />}
      {tplEdit && <EditModal table="schedule_template" title={tplEdit.id ? 'Renommer le modèle' : 'Nouveau modèle'} initial={tplEdit} fields={[{ key: 'name', label: 'Nom', full: true }]} required={['name']} onClose={() => setTplEdit(null)} onSaved={(r) => setTplId(r.id)} />}
    </div>
  );
}

/** Créneau : l'heure se saisit en HH:MM, stockée en minutes depuis minuit. */
function SlotEdit({ edit, fields, onClose }) {
  const act = useAction();
  const [v, setV] = useState(edit);
  const m = String(v.hhmm ?? '').match(/^(\d{1,2}):(\d{2})$/);
  const ok = m && v.duration_min > 0 && v.type;
  const save = async () => {
    const row = { weekday: v.weekday, start_min: Number(m[1]) * 60 + Number(m[2]), duration_min: v.duration_min, type: v.type, target_games: v.target_games ?? null, label: v.label || null, axis_id: v.axis_id ?? null, subskill_id: v.subskill_id ?? null };
    const r = await act(() => (edit.id ? window.api.crud.update('schedule_slot', edit.id, row) : window.api.crud.insert('schedule_slot', { ...row, template_id: edit.template_id })), 'Créneau enregistré');
    if (r) onClose();
  };
  return (
    <Modal title={edit.id ? 'Modifier le créneau' : 'Nouveau créneau'} onClose={onClose} footer={<>
      {edit.id && <button className="btn ghost danger" style={{ marginRight: 'auto' }} onClick={async () => { if (window.confirm('Supprimer ce créneau ?')) { await act(() => window.api.crud.remove('schedule_slot', edit.id)); onClose(); } }}>Supprimer</button>}
      <button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={!ok} onClick={save}>Enregistrer</button>
    </>}>
      <Form fields={fields} value={v} onChange={setV} />
    </Modal>
  );
}
