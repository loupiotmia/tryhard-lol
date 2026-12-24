// Saisie d'une erreur : moment, type du catalogue (qui pré-remplit axe et sous-compétence), gravité, commentaire, « à revoir ».

import { useEffect, useState } from 'react';
import { Modal } from './ui.jsx';
import { useAction, useLoad } from '../lib/store.jsx';
import { mmss, parseMmss, SEVERITY, champ, dateTime } from '../lib/format.js';

export default function ErrorForm({ matchId, scrimId, initial, onClose, onSaved, pickGame, team }) {
  const act = useAction();
  const ref = useLoad(async () => ({
    types: (await window.api.crud.list('error_type', { archived: 0 }, 'label')).filter((t) => (team ? true : !t.team)),
    axes: await window.api.crud.list('axis'),
    subskills: await window.api.crud.list('subskill'),
    games: pickGame ? (await window.api.sv('journalList', { lastN: 15 })) : [],
  }), []);
  const [v, setV] = useState({ t: initial?.t_ms != null ? mmss(initial.t_ms) : '', error_type_id: null, axis_id: null, subskill_id: null, severity: 'couteuse', comment: '', to_review: 0, tags: '', ...initial, match_id: matchId ?? initial?.match_id ?? null });
  const [newType, setNewType] = useState(null);
  const set = (patch) => setV((x) => ({ ...x, ...patch }));

  useEffect(() => {
    if (pickGame && !v.match_id && ref.data?.games?.length) set({ match_id: ref.data.games[0].match_id });
  }, [ref.data, pickGame, v.match_id]);

  if (!ref.data) return null;
  const { types, axes, subskills, games } = ref.data;
  const t = parseMmss(v.t);
  const ok = t != null && v.error_type_id && v.axis_id && v.severity && (v.match_id || scrimId);

  const chooseType = (id) => {
    const ty = types.find((x) => x.id === Number(id));
    set({ error_type_id: ty?.id ?? null, axis_id: ty?.axis_id ?? v.axis_id, subskill_id: ty?.subskill_id ?? null });
  };

  const save = async () => {
    const row = { t_ms: t, error_type_id: v.error_type_id, axis_id: v.axis_id, subskill_id: v.subskill_id, severity: v.severity, comment: v.comment || null, to_review: v.to_review ? 1 : 0, tags: v.tags || null };
    const r = await act(() => (initial?.id ? window.api.crud.update('game_error', initial.id, row) : window.api.crud.insert('game_error', { ...row, match_id: scrimId ? null : v.match_id, scrim_id: scrimId ?? null })), 'Erreur enregistrée');
    if (r) { onSaved?.(r); onClose(); }
  };

  const createType = async () => {
    const r = await act(() => window.api.crud.insert('error_type', { label: newType.label.trim(), code: newType.code.trim().toUpperCase(), axis_id: v.axis_id, subskill_id: v.subskill_id, team: team ? 1 : 0 }), 'Type ajouté au catalogue');
    if (r) { setNewType(null); await ref.reload(); set({ error_type_id: r.id }); }
  };

  return (
    <Modal title={initial?.id ? 'Modifier l\'erreur' : 'Ajouter une erreur'} onClose={onClose} footer={<>
      <span className="tech" style={{ marginRight: 'auto' }}>ctrl+entrée  enregistrer</span>
      <button className="btn" onClick={onClose}>Annuler</button>
      <button className="btn primary" disabled={!ok} onClick={save}>Enregistrer</button>
    </>}>
      <div className="form" onKeyDown={(e) => e.ctrlKey && e.key === 'Enter' && ok && save()}>
        {pickGame && (
          <label className="field full"><span className="label">Partie</span>
            <select className="input" value={v.match_id ?? ''} onChange={(e) => set({ match_id: e.target.value })}>
              {games.map((g) => <option key={g.match_id} value={g.match_id}>{dateTime(g.game_start_ms)} · {champ(g.champion)} &gt; {champ(g.opp_champion)} · {g.win ? 'V' : 'D'}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span className="label">Moment (mm:ss)</span>
          <input className="input mono" autoFocus value={v.t} placeholder="12:34" onChange={(e) => set({ t: e.target.value })} />
        </label>
        <label className="field"><span className="label">Gravité</span>
          <select className="input" value={v.severity} onChange={(e) => set({ severity: e.target.value })}>
            {Object.entries(SEVERITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="field full"><span className="label">Type d'erreur (catalogue)</span>
          <div className="hstack" style={{ flexWrap: 'nowrap' }}>
            <select className="input" value={v.error_type_id ?? ''} onChange={(e) => chooseType(e.target.value)}>
              <option value="">—</option>
              {types.map((ty) => <option key={ty.id} value={ty.id}>{ty.code} · {ty.label}</option>)}
            </select>
            <button className="btn" onClick={() => setNewType({ label: '', code: '' })}>Nouveau type</button>
          </div>
        </label>
        {newType && (
          <div className="full card stack">
            <div className="label">Nouveau type : il sera compté à part. Vérifie qu'il n'existe pas déjà sous un autre nom.</div>
            <div className="form">
              <input className="input" placeholder="Libellé (ex. Mort sans vision)" value={newType.label} onChange={(e) => setNewType({ ...newType, label: e.target.value })} />
              <input className="input mono" placeholder="Code (ex. MSV)" maxLength={5} value={newType.code} onChange={(e) => setNewType({ ...newType, code: e.target.value })} />
            </div>
            <div className="hstack"><button className="btn" disabled={!newType.label.trim() || !newType.code.trim() || !v.axis_id} onClick={createType}>Ajouter au catalogue</button>{!v.axis_id && <span className="muted small">Choisis d'abord un axe ci-dessous.</span>}</div>
          </div>
        )}
        <label className="field"><span className="label">Axe</span>
          <select className="input" value={v.axis_id ?? ''} onChange={(e) => set({ axis_id: Number(e.target.value) || null, subskill_id: null })}>
            <option value="">—</option>
            {axes.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="field"><span className="label">Sous-compétence</span>
          <select className="input" value={v.subskill_id ?? ''} onChange={(e) => set({ subskill_id: Number(e.target.value) || null })}>
            <option value="">—</option>
            {subskills.filter((s) => s.axis_id === v.axis_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="field full"><span className="label">Ce qui s'est passé, ce qu'il fallait faire</span>
          <textarea className="input" rows={3} value={v.comment ?? ''} onChange={(e) => set({ comment: e.target.value })} />
        </label>
        <label className="field"><span className="label">Tags</span>
          <input className="input" placeholder="ex. invade, lvl2" value={v.tags ?? ''} onChange={(e) => set({ tags: e.target.value })} />
        </label>
        <label className="check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={!!v.to_review} onChange={(e) => set({ to_review: e.target.checked ? 1 : 0 })} />À revoir en replay</label>
      </div>
    </Modal>
  );
}
