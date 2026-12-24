// Composants de base. Pas d'ombre, pas de dégradé, couleurs uniquement par tokens.

import { useEffect, useState } from 'react';
import { useAction } from '../lib/store.jsx';
import { champ } from '../lib/format.js';

/** Portrait + nom d'un champion (identifiant Riot). Le portrait disparaît s'il ne charge pas (hors ligne, nom inconnu). */
export function Champ({ id, size = 20, className = '' }) {
  const [broken, setBroken] = useState(false);
  if (!id) return <span className={className}>—</span>;
  return (
    <span className={`champ ${className}`}>
      {!broken && <img src={`media://dd/champion/${encodeURIComponent(id)}`} alt="" width={size} height={size} onError={() => setBroken(true)} />}
      {champ(id)}
    </span>
  );
}

export function Page({ tech, title, keyValue, keyLabel, keyClass = 'accent', actions, children }) {
  return (
    <div className="page">
      <div className="page-header">
        <div>
          {tech && <div className="tech">{tech}</div>}
          <h1>{title}</h1>
        </div>
        <div className="hstack">
          {actions}
          {keyValue != null && (
            <div className="key">
              <div className={`mono ${keyClass}`}>{keyValue}</div>
              {keyLabel && <div className="label">{keyLabel}</div>}
            </div>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

export function Stat({ label, value, ctx, valueClass = '', ctxClass = 'muted', valueStyle }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className={`value ${valueClass}`} style={valueStyle}>{value}</div>
      <div className={`ctx ${ctxClass}`}>{ctx ?? ' '}</div>
    </div>
  );
}

export function Panel({ title, info, actions, children, className = '' }) {
  return (
    <section className={`panel ${className}`}>
      {(title || info || actions) && (
        <div className="panel-head">
          <h3>{title}</h3>
          <div className="hstack">{info != null && <span className="tech">{info}</span>}{actions}</div>
        </div>
      )}
      {children}
    </section>
  );
}

export const Progress = ({ value }) => (
  <div className="progress"><div style={{ width: `${Math.max(0, Math.min(1, value || 0)) * 100}%` }} /></div>
);

export const Badge = ({ children, kind = '' }) => <span className={`badge ${kind}`}>{children}</span>;

export function SeverityBadge({ s }) {
  const t = { mineure: 'mineure', couteuse: 'coûteuse', a_perdu: 'a perdu la partie' }[s] ?? s;
  return <Badge kind={s === 'a_perdu' ? 'lost' : ''}>{t}</Badge>;
}

export function Empty({ title, text, action }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {text && <div className="secondary">{text}</div>}
      {action}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs">
      {tabs.map(([k, label]) => <button key={k} className={`tab ${value === k ? 'active' : ''}`} onClick={() => onChange(k)}>{label}</button>)}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <div className="between"><h3 style={{ fontSize: 13 }}>{title}</h3><button className="btn ghost" onClick={onClose} aria-label="Fermer">esc</button></div>
        {children}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Barres collées : hauteur = |valeur|, vert victoire / rouge défaite. */
export function MiniBars({ items, height = 64 }) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value ?? 0)));
  return (
    <div className="bars" style={{ height }}>
      {items.map((i, k) => (
        <div key={k} className={i.win ? 'w' : 'l'} title={i.title} style={{ height: `${Math.max(6, (Math.abs(i.value ?? max * 0.3) / max) * 100)}%` }} />
      ))}
    </div>
  );
}

/** Courbe simple : grille --border, chiffres Mono, pas de légende pour une série. */
export function LineChart({ points, height = 140, color = 'var(--text-secondary)', yFmt = (v) => Math.round(v), xFmt, refLine }) {
  if (points.length < 2) return <div className="muted small">Pas assez de données</div>;
  const w = 600;
  const pad = { l: 40, r: 8, t: 8, b: 18 };
  const ys = points.map((p) => p.y).filter((v) => v != null);
  const xs = points.map((p) => p.x);
  let [y0, y1] = [Math.min(...ys, refLine ?? Infinity), Math.max(...ys, refLine ?? -Infinity)];
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const X = (x) => pad.l + ((x - x0) / (x1 - x0 || 1)) * (w - pad.l - pad.r);
  const Y = (y) => pad.t + (1 - (y - y0) / (y1 - y0)) * (height - pad.t - pad.b);
  const d = points.filter((p) => p.y != null).map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const ticks = [y0, (y0 + y1) / 2, y1];
  return (
    <svg className="chart" viewBox={`0 0 ${w} ${height}`} width="100%" preserveAspectRatio="none" style={{ height }}>
      {ticks.map((t, i) => <g key={i}><line className="grid" x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} /><text x={pad.l - 4} y={Y(t) + 4} textAnchor="end">{yFmt(t)}</text></g>)}
      {refLine != null && <line x1={pad.l} x2={w - pad.r} y1={Y(refLine)} y2={Y(refLine)} stroke="var(--text-faint)" strokeDasharray="3 3" />}
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      {xFmt && <><text x={pad.l} y={height - 4}>{xFmt(x0)}</text><text x={w - pad.r} y={height - 4} textAnchor="end">{xFmt(x1)}</text></>}
    </svg>
  );
}

/** Champ de formulaire selon son type. */
export function Input({ f, value, onChange }) {
  const set = (v) => onChange(f.key, v);
  const cls = `input ${f.mono ? 'mono' : ''}`;
  switch (f.type) {
    case 'textarea': return <textarea className={cls} value={value ?? ''} rows={f.rows ?? 3} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />;
    case 'select': return (
      <select className={cls} value={value ?? ''} onChange={(e) => set(e.target.value === '' ? null : (f.numeric ? Number(e.target.value) : e.target.value))}>
        {f.allowEmpty !== false && <option value="">—</option>}
        {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    );
    case 'number': return <input className="input mono" type="number" step={f.step ?? 'any'} value={value ?? ''} onChange={(e) => set(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'date': return <input className="input mono" type="date" value={value ?? ''} onChange={(e) => set(e.target.value || null)} />;
    case 'check': return <label className="check"><input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked ? 1 : 0)} />{f.checkLabel ?? ''}</label>;
    default: return <input className={cls} value={value ?? ''} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} />;
  }
}

export function Form({ fields, value, onChange }) {
  return (
    <div className="form">
      {fields.map((f) => (
        <label key={f.key} className={`field ${f.full || f.type === 'textarea' ? 'full' : ''}`}>
          <span className="label">{f.label}</span>
          <Input f={f} value={value[f.key]} onChange={(k, v) => onChange({ ...value, [k]: v })} />
        </label>
      ))}
    </div>
  );
}

/**
 * Fenêtre de création/modification d'une ligne d'une table (CRUD générique).
 * `fixed` : colonnes imposées (ex. axis_id). `required` : clés obligatoires.
 */
export function EditModal({ table, title, fields, initial = {}, fixed = {}, required = [], onClose, onSaved, onDelete }) {
  // Liste sans option vide : elle affiche sa première option, donc c'est la valeur par défaut (sinon null part en base).
  const [v, setV] = useState(() => ({ ...Object.fromEntries(fields.filter((f) => f.type === 'select' && f.allowEmpty === false && f.options.length).map((f) => [f.key, f.options[0][0]])), ...initial }));
  const act = useAction();
  const missing = required.filter((k) => v[k] == null || v[k] === '');
  const save = async () => {
    const row = Object.fromEntries(fields.map((f) => [f.key, v[f.key] === undefined ? null : v[f.key]]));
    const r = await act(() => (initial.id ? window.api.crud.update(table, initial.id, row) : window.api.crud.insert(table, { ...row, ...fixed })), 'Enregistré');
    if (r) { onSaved?.(r); onClose(); }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<>
      {initial.id && onDelete !== false && <button className="btn ghost danger" style={{ marginRight: 'auto' }} onClick={async () => {
        if (!window.confirm('Supprimer définitivement ?')) return;
        const r = await act(() => window.api.crud.remove(table, initial.id), 'Supprimé');
        if (r !== undefined) { onDelete?.(); onClose(); }
      }}>Supprimer</button>}
      <button className="btn" onClick={onClose}>Annuler</button>
      <button className="btn primary" disabled={missing.length > 0} onClick={save}>Enregistrer</button>
    </>}>
      <Form fields={fields} value={v} onChange={setV} />
    </Modal>
  );
}

export const Trend = ({ value, prev, lowerIsBetter, fmt = (d) => (d > 0 ? `+${Math.round(d)}` : `${Math.round(d)}`), suffix = '' }) => {
  if (value == null || prev == null) return <span className="muted">—</span>;
  const d = value - prev;
  const good = lowerIsBetter ? d < 0 : d > 0;
  return <span className={d === 0 ? 'muted' : good ? 'win' : 'loss'}>{fmt(d)}{suffix}</span>;
};
