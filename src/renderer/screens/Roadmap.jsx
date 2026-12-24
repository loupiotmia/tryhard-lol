// Roadmap : phases ordonnées, critères (auto + manuels), focus, frise prévu/réel, clôture avec bilan.

import { useState } from 'react';
import { Page, Panel, Progress, Empty, EditModal, Modal, Badge, LineChart } from '../components/ui.jsx';
import { useLoad, useAction, useStore } from '../lib/store.jsx';
import { PHASE_STATUS, LEVELS, STAT_LABELS, num, pct, isoDate } from '../lib/format.js';

const TIERS = [['IRON', 'Fer'], ['BRONZE', 'Bronze'], ['SILVER', 'Argent'], ['GOLD', 'Or'], ['PLATINUM', 'Platine'], ['EMERALD', 'Émeraude'], ['DIAMOND', 'Diamant'], ['MASTER', 'Maître'], ['GRANDMASTER', 'Grand maître'], ['CHALLENGER', 'Challenger']];
const KINDS = { manuel: 'manuel (à cocher)', rang: 'rang atteint', parties: 'nombre de parties', niveau_axe: 'niveau d\'un axe', niveau_sous_comp: 'niveau d\'une sous-compétence', frequence_erreur: 'fréquence d\'une erreur', stat: 'stat chiffrée' };

export default function Roadmap() {
  const act = useAction();
  const { navigate } = useStore();
  const { data } = useLoad(async () => {
    const phases = await window.api.crud.list('phase');
    return {
      phases, evals: Object.fromEntries(await Promise.all(phases.map(async (p) => [p.id, await window.api.sv('evaluatePhase', p.id)]))),
      axes: await window.api.crud.list('axis'), subskills: await window.api.crud.list('subskill'),
      types: await window.api.crud.list('error_type', { archived: 0 }, 'label'), templates: await window.api.crud.list('schedule_template'),
    };
  }, []);
  const [selId, setSelId] = useState(null);
  const [edit, setEdit] = useState(null);
  const [crit, setCrit] = useState(null);
  const [closing, setClosing] = useState(null);
  const [review, setReview] = useState(null);
  if (!data) return null;
  const { phases, evals } = data;
  const active = phases.find((p) => p.status === 'en_cours');
  const sel = phases.find((p) => p.id === selId) ?? active ?? phases[0];
  const ev = sel ? evals[sel.id] : null;

  const move = (i, d) => {
    const ids = phases.map((p) => p.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    act(() => window.api.crud.reorder('phase', ids));
  };
  const phaseFields = [
    { key: 'name', label: 'Nom', full: true }, { key: 'objective', label: 'Objectif principal en une phrase', full: true },
    { key: 'start_date', label: 'Début', type: 'date' }, { key: 'target_date', label: 'Date cible', type: 'date' },
    { key: 'template_id', label: 'Emploi du temps type', type: 'select', numeric: true, options: data.templates.map((t) => [t.id, t.name]) },
  ];

  return (
    <Page tech={`${phases.length}_phases`} title="Roadmap" keyValue={active ? `${evals[active.id].met}/${evals[active.id].total}` : null} keyLabel="critères · phase active"
      actions={<button className="btn" onClick={() => setEdit({ sort: phases.length })}>Ajouter une phase</button>}>
      {!phases.length && <Empty title="Ajoute ta première phase" text="Une phase = un objectif, des dates et des critères de validation. On passe à la suivante quand tout est validé." action={<button className="btn primary" onClick={() => setEdit({})}>Ajouter une phase</button>} />}

      {phases.length > 0 && <Frise phases={phases} evals={evals} onSelect={setSelId} />}

      {phases.length > 0 && (
        <div className="split">
          <Panel title="Phases" info="ordre">
            <div className="rows">
              {phases.map((p, i) => (
                <div key={p.id} className="row click" style={sel?.id === p.id ? { background: 'var(--hover)' } : null} onClick={() => setSelId(p.id)}>
                  <span className="tech">{i + 1}</span>
                  <span className="grow">{p.name}</span>
                  <span className={`tech ${p.status === 'en_cours' ? 'accent' : ''}`}>{PHASE_STATUS[p.status]}</span>
                  <button className="btn ghost" disabled={!i} onClick={(e) => { e.stopPropagation(); move(i, -1); }} aria-label="Monter">↑</button>
                  <button className="btn ghost" disabled={i === phases.length - 1} onClick={(e) => { e.stopPropagation(); move(i, 1); }} aria-label="Descendre">↓</button>
                </div>
              ))}
            </div>
          </Panel>

          {sel && ev && (
            <div className="stack">
              <Panel title={sel.name} info={`phase_${phases.indexOf(sel) + 1} · ${sel.status}`} actions={<>
                <button className="btn ghost" onClick={() => setEdit(sel)}>Modifier</button>
                {sel.status !== 'en_cours' && sel.status !== 'terminee' && <button className="btn" onClick={() => act(() => window.api.phase.activate(sel.id), 'Phase activée')}>Activer</button>}
                {sel.status === 'en_cours' && <button className="btn" onClick={() => setClosing(sel)}>Clôturer la phase</button>}
                {sel.status === 'terminee' && sel.review_json && <button className="btn" onClick={() => setReview({ ...JSON.parse(sel.review_json), worked: sel.review_worked, change: sel.review_change })}>Voir le bilan</button>}
              </>}>
                <div className="stack">
                  <div className="secondary">{sel.objective || 'Pas d\'objectif écrit.'}</div>
                  <div className="kv">
                    <span className="label">Dates</span><span className="mono">{sel.start_date ?? '—'} → {sel.target_date ?? '—'}{sel.end_date ? ` · fin ${sel.end_date}` : ''}</span>
                    {ev.daysLeft != null
                      ? <><span className="label">Jours restants</span><span className="mono">{ev.daysLeft}</span></>
                      : <><span className="label">Jours écoulés</span><span className="mono">{sel.start_date ? Math.floor((Date.now() - new Date(sel.start_date)) / 864e5) : '—'}</span></>}
                    <span className="label">Emploi du temps</span><span>{data.templates.find((t) => t.id === sel.template_id)?.name ?? '—'}</span>
                  </div>
                  <Progress value={ev.total ? ev.met / ev.total : 0} />
                  {sel.status === 'en_cours' && ev.total > 0 && ev.met === ev.total && <div className="win">Tous les critères sont validés. Clôture la phase pour passer à la suivante.</div>}
                </div>
              </Panel>

              <Panel title="Critères de validation" info={`${ev.met}/${ev.total}`} actions={<button className="btn ghost" onClick={() => setCrit({ phase_id: sel.id, kind: 'manuel', params: '{}' })}>Ajouter</button>}>
                <div className="rows">
                  {ev.criteria.map((c) => (
                    <div key={c.id} className="row">
                      {c.kind === 'manuel'
                        ? <input type="checkbox" aria-label="Fait" checked={!!c.done} onChange={(e) => act(() => window.api.crud.update('phase_criterion', c.id, { done: e.target.checked ? 1 : 0, achieved_at: e.target.checked ? Date.now() : null }))} />
                        : <span className={`mono ${c.met ? 'win' : 'muted'}`}>{c.met ? '✓' : '○'}</span>}
                      <span className="grow">{c.label}</span>
                      <span className="tech">{KINDS[c.kind].split(' ')[0]}</span>
                      <span className="mono small">{c.value}{c.target ? <span className="muted"> / {c.target}</span> : null}</span>
                      {c.achieved_at && <span className="mono muted small">{isoDate(c.achieved_at)}</span>}
                      <button className="btn ghost" onClick={() => setCrit(c)}>Modifier</button>
                    </div>
                  ))}
                  {!ev.criteria.length && <div className="muted">Aucun critère : la phase ne pourra pas être validée.</div>}
                </div>
              </Panel>

              <Panel title="Axes et sous-compétences prioritaires" actions={<FocusAdd phaseId={sel.id} axes={data.axes} subskills={data.subskills} />}>
                <div className="rows">
                  {ev.focus.map((f) => (
                    <div key={f.id} className="row">
                      <span className="grow click" onClick={() => navigate('axes', { axisId: f.axis_id })}>{f.subskill_name ? `${f.subskill_name}` : f.axis_name}</span>
                      <span className="tech">{f.subskill_level ? LEVELS[f.subskill_level] : 'axe entier'}</span>
                      <button className="btn ghost" onClick={() => act(() => window.api.crud.remove('phase_focus', f.id))}>Retirer</button>
                    </div>
                  ))}
                  {!ev.focus.length && <div className="muted">Rien de mis en avant.</div>}
                </div>
              </Panel>
            </div>
          )}
        </div>
      )}

      {edit && <EditModal table="phase" title={edit.id ? 'Modifier la phase' : 'Nouvelle phase'} fields={phaseFields} initial={edit} fixed={{ sort: phases.length, status: 'a_venir' }} required={['name']} onClose={() => setEdit(null)} />}
      {crit && <CriterionModal c={crit} data={data} onClose={() => setCrit(null)} />}
      {closing && <CloseModal phase={closing} onClose={() => setClosing(null)} onDone={(r) => { setClosing(null); setReview(r); }} />}
      {review && <ReviewModal r={review} onClose={() => setReview(null)} />}
    </Page>
  );
}

function FocusAdd({ phaseId, axes, subskills }) {
  const act = useAction();
  return (
    <select className="input" style={{ width: 200 }} value="" onChange={(e) => {
      const [k, id] = e.target.value.split(':');
      const s = subskills.find((x) => x.id === Number(id));
      act(() => window.api.crud.insert('phase_focus', k === 'a' ? { phase_id: phaseId, axis_id: Number(id) } : { phase_id: phaseId, axis_id: s.axis_id, subskill_id: s.id }));
    }}>
      <option value="">Ajouter…</option>
      {axes.map((a) => [
        <option key={`a${a.id}`} value={`a:${a.id}`}>{a.name} (axe entier)</option>,
        ...subskills.filter((s) => s.axis_id === a.id).map((s) => <option key={`s${s.id}`} value={`s:${s.id}`}>  {a.name} · {s.name}</option>),
      ])}
    </select>
  );
}

function CriterionModal({ c, data, onClose }) {
  const act = useAction();
  const [v, setV] = useState({ ...c, params: typeof c.params === 'string' ? JSON.parse(c.params || '{}') : c.params ?? {} });
  const p = v.params;
  const setP = (patch) => setV({ ...v, params: { ...p, ...patch } });
  const field = (label, el) => <label className="field"><span className="label">{label}</span>{el}</label>;
  const sel = (key, options, numeric) => (
    <select className="input" value={p[key] ?? ''} onChange={(e) => setP({ [key]: e.target.value === '' ? null : numeric ? Number(e.target.value) : e.target.value })}>
      <option value="">—</option>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
  const numIn = (key, step = 'any') => <input className="input mono" type="number" step={step} value={p[key] ?? ''} onChange={(e) => setP({ [key]: e.target.value === '' ? null : Number(e.target.value) })} />;
  const save = async () => {
    const row = { label: v.label, kind: v.kind, params: JSON.stringify(p), sort: v.sort ?? 0 };
    const r = await act(() => (c.id ? window.api.crud.update('phase_criterion', c.id, row) : window.api.crud.insert('phase_criterion', { ...row, phase_id: c.phase_id })), 'Critère enregistré');
    if (r) onClose();
  };
  return (
    <Modal title={c.id ? 'Modifier le critère' : 'Nouveau critère'} onClose={onClose} footer={<>
      {c.id && <button className="btn ghost danger" style={{ marginRight: 'auto' }} onClick={async () => { if (window.confirm('Supprimer ce critère ?')) { await act(() => window.api.crud.remove('phase_criterion', c.id)); onClose(); } }}>Supprimer</button>}
      <button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={!v.label} onClick={save}>Enregistrer</button>
    </>}>
      <div className="form">
        <label className="field full"><span className="label">Libellé</span><input className="input" value={v.label ?? ''} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="ex. Atteindre PLAT 4 en soloQ" /></label>
        <label className="field full"><span className="label">Type de vérification</span>
          <select className="input" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value, params: {} })}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        {v.kind === 'rang' && <>{field('File', sel('queue', [['solo', 'soloQ'], ['flex', 'flex']]))}{field('Rang visé', sel('tier', TIERS))}{field('Division', sel('division', [['IV', '4'], ['III', '3'], ['II', '2'], ['I', '1']]))}</>}
        {v.kind === 'parties' && <>{field('Nombre de parties', numIn('count', 1))}<label className="check"><input type="checkbox" checked={!!p.sincePhaseStart} onChange={(e) => setP({ sincePhaseStart: e.target.checked })} />Depuis le début de la phase</label></>}
        {v.kind === 'niveau_axe' && <>{field('Axe', sel('axis_id', data.axes.map((a) => [a.id, a.name]), true))}{field('Niveau minimum (%)', numIn('min', 1))}</>}
        {v.kind === 'niveau_sous_comp' && <>{field('Sous-compétence', sel('subskill_id', data.subskills.map((s) => [s.id, `${data.axes.find((a) => a.id === s.axis_id)?.name} · ${s.name}`]), true))}{field('Niveau minimum', sel('level', Object.entries(LEVELS)))}</>}
        {v.kind === 'frequence_erreur' && <>{field('Type d\'erreur', sel('error_type_id', data.types.map((t) => [t.id, `${t.code} · ${t.label}`]), true))}{field('Moins de … par partie', numIn('max'))}{field('Sur les N dernières parties', numIn('lastN', 1))}</>}
        {v.kind === 'stat' && <>
          {field('Stat', sel('stat', Object.entries(STAT_LABELS)))}
          {field('Comparaison', sel('op', [['>=', '≥'], ['<=', '≤'], ['>', '>'], ['<', '<']]))}
          {field('Valeur (KP et winrate en 0–1)', numIn('value'))}
          {field('Part des parties (0–1, vide = moyenne)', numIn('share'))}
          {field('Portée', sel('period', [['week', '7 derniers jours']]))}
          {field('ou N dernières parties', numIn('lastN', 1))}
        </>}
      </div>
    </Modal>
  );
}

/** Frise : barres prévues (bordure) et réelles (ambre pour la phase active, gris sinon). */
function Frise({ phases, evals, onSelect }) {
  const t = (d) => (d ? new Date(d).getTime() : null);
  const all = phases.flatMap((p) => [t(p.start_date), t(p.target_date), t(p.end_date)]).filter(Boolean);
  if (!all.length) return null;
  const now = Date.now();
  const [a, b] = [Math.min(...all, now), Math.max(...all, now)];
  const X = (v) => `${((v - a) / (b - a || 1)) * 100}%`;
  return (
    <Panel title="Frise" info="prévu · réel">
      <div className="stack">
        {phases.map((p) => {
          const s = t(p.start_date);
          const target = t(p.target_date);
          const end = p.status === 'terminee' ? t(p.end_date) : p.status === 'en_cours' ? now : null;
          return (
            <div key={p.id} className="hstack click" style={{ flexWrap: 'nowrap' }} onClick={() => onSelect(p.id)}>
              <span className="small" style={{ width: 180, flex: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
              <div style={{ position: 'relative', height: 14, flex: 1 }}>
                {s && target && <div title="prévu" style={{ position: 'absolute', left: X(s), width: `calc(${X(target)} - ${X(s)})`, top: 2, height: 10, border: '1px solid var(--border-strong)', borderRadius: 2 }} />}
                {s && end && <div title="réel" style={{ position: 'absolute', left: X(s), width: `calc(${X(end)} - ${X(s)})`, top: 5, height: 4, borderRadius: 2, background: p.status === 'en_cours' ? 'var(--accent)' : 'var(--text-muted)' }} />}
                <div style={{ position: 'absolute', left: X(now), top: 0, bottom: 0, borderLeft: '1px dashed var(--text-faint)' }} />
              </div>
              <span className="mono small muted" style={{ width: 40, textAlign: 'right' }}>{evals[p.id].met}/{evals[p.id].total}</span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function CloseModal({ phase, onClose, onDone }) {
  const act = useAction();
  const [v, setV] = useState({ worked: '', change: '' });
  return (
    <Modal title={`Clôturer « ${phase.name} »`} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Annuler</button>
      <button className="btn primary" onClick={async () => { const r = await act(() => window.api.phase.close(phase.id, v), 'Phase clôturée, bilan enregistré'); if (r) onDone({ ...r, ...v }); }}>Clôturer et générer le bilan</button>
    </>}>
      <div className="secondary">Le bilan chiffré est généré par l'app. La phase suivante devient active.</div>
      <label className="field"><span className="label">Ce qui a marché dans la méthode</span><textarea className="input" rows={4} value={v.worked} onChange={(e) => setV({ ...v, worked: e.target.value })} /></label>
      <label className="field"><span className="label">Ce qu'il faut changer pour la phase suivante</span><textarea className="input" rows={4} value={v.change} onChange={(e) => setV({ ...v, change: e.target.value })} /></label>
    </Modal>
  );
}

export function ReviewModal({ r, onClose }) {
  const fmtStat = (k, x) => (x == null ? '—' : k === 'kp15' || k === 'win' ? pct(x) : num(x, k === 'visionPerMin' ? 2 : 0));
  return (
    <Modal wide title={`Bilan · ${r.phase.name}`} onClose={onClose}>
      <div className="stat-grid">
        <div className="card stat"><div className="label">Durée réelle / prévue</div><div className="value">{r.actualDays ?? '—'} / {r.plannedDays ?? '—'} j</div></div>
        <div className="card stat"><div className="label">Rang soloQ</div><div className="value small">{r.rank[0].start} → {r.rank[0].end}</div></div>
        <div className="card stat"><div className="label">Parties · winrate</div><div className="value">{r.games} · {pct(r.winrate)}</div></div>
        <div className="card stat"><div className="label">Respect du planning</div><div className="value">{pct(r.respectRate)}</div></div>
      </div>
      {r.lpCurve?.length > 1 && <Panel title="Courbe de LP"><LineChart points={r.lpCurve.map((p) => ({ x: p.at, y: p.value }))} color="var(--rank-platinum)" yFmt={(v) => Math.round(v)} /></Panel>}
      <div className="panels">
        <Panel title="Heures par type">
          <div className="rows">{Object.entries(r.hoursByType).map(([k, h]) => <div key={k} className="row"><span className="grow">{k}</span><span className="mono">{num(h, 1)} h</span></div>)}</div>
        </Panel>
        <Panel title="Stats avant / après" info="20 parties">
          <div className="rows">{r.stats.map((s) => <div key={s.key} className="row"><span className="grow">{s.label}</span><span className="mono muted">{fmtStat(s.key, s.before)}</span><span className="mono">{fmtStat(s.key, s.after)}</span></div>)}</div>
        </Panel>
        <Panel title="Sous-compétences" info="avant → après">
          <div className="rows">{r.subskills.filter((s) => s.before !== s.after).map((s, i) => <div key={i} className="row"><span className="grow">{s.axis} · {s.name}</span><span className="tech">{LEVELS[s.before]} → {LEVELS[s.after]}</span></div>)}
            {!r.subskills.some((s) => s.before !== s.after) && <div className="muted">Aucun changement de niveau.</div>}</div>
        </Panel>
        <Panel title="Erreurs">
          <div className="stack">
            <div><span className="label">Réglées</span> <span className="win">{r.errorsResolved.join(', ') || '—'}</span></div>
            <div><span className="label">Encore actives</span> <span className="loss">{r.errorsActive.join(', ') || '—'}</span></div>
            <div><span className="label">Nouvelles</span> <span className="loss">{r.errorsNew.join(', ') || '—'}</span></div>
          </div>
        </Panel>
      </div>
      <Panel title="Critères">
        <div className="rows">{r.criteria.map((c, i) => <div key={i} className="row"><span className={`mono ${c.met ? 'win' : 'muted'}`}>{c.met ? '✓' : '○'}</span><span className="grow">{c.label}</span><span className="mono muted">{c.achieved_at ? isoDate(c.achieved_at) : '—'}</span></div>)}</div>
      </Panel>
      {(r.worked || r.change) && <div className="panels"><Panel title="Ce qui a marché"><div className="secondary" style={{ whiteSpace: 'pre-wrap' }}>{r.worked || '—'}</div></Panel><Panel title="À changer"><div className="secondary" style={{ whiteSpace: 'pre-wrap' }}>{r.change || '—'}</div></Panel></div>}
      <div><Badge>bilan figé le {r.phase.end_date ?? '—'}</Badge></div>
    </Modal>
  );
}
