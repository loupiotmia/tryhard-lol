// Palette de commandes (ctrl+k) : aller à un écran, ajouter une erreur, chercher partout (parties, erreurs, notes, ressources…).

import { useEffect, useState } from 'react';
import { useStore } from '../lib/store.jsx';
import { NAV, NAV_EXTRA } from './nav.js';
import { mmss, dateTime } from '../lib/format.js';

const KIND = { partie: 'partie', erreur: 'erreur', note: 'note', ressource: 'ressource', axe: 'axe', sous_competence: 'sous-compétence', matchup: 'matchup', champion: 'champion' };

export default function Palette({ onClose, onAddError }) {
  const { navigate } = useStore();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [results, setResults] = useState([]);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => window.api.sv('search', q).then((r) => alive && setResults(r)).catch(() => {}), 120);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);

  const lower = q.toLowerCase();
  const commands = [
    { label: 'Ajouter une erreur', hint: 'ctrl+e', run: onAddError },
    ...[...NAV, ...NAV_EXTRA].map(([k, label], i) => ({ label: `Aller à : ${label}`, hint: i < 8 ? `alt+${i + 1}` : '', run: () => navigate(k) })),
  ].filter((c) => c.label.toLowerCase().includes(lower));

  const open = (r) => {
    if (r.kind === 'partie') navigate('journal', { matchId: r.id });
    else if (['erreur', 'note'].includes(r.kind)) navigate('journal', { matchId: r.match_id });
    else if (r.kind === 'ressource') navigate('axes', { axisId: r.axis_id, tab: 'ressources' });
    else if (r.kind === 'axe') navigate('axes', { axisId: r.id });
    else if (r.kind === 'sous_competence') navigate('axes', { axisId: r.axis_id });
    else if (r.kind === 'matchup') navigate('review', { tab: 'matchups' });
    else if (r.kind === 'champion') navigate('champions', { id: r.id });
  };
  const items = [...commands, ...results.map((r) => ({ label: r.title ?? '—', detail: r.detail, hint: KIND[r.kind] + (r.t_ms != null ? ` · ${mmss(r.t_ms)}` : r.at ? ` · ${dateTime(r.at)}` : ''), run: () => open(r) }))];

  const key = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    if (e.key === 'Enter' && items[sel]) { items[sel].run(); onClose(); }
    if (e.key === 'Escape') onClose();
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal palette" role="dialog" aria-label="Palette de commandes">
        <input className="input" autoFocus placeholder="Chercher un écran, une partie, une erreur, une note… (#tag)" value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} onKeyDown={key} />
        <div className="rows" style={{ maxHeight: '55vh', overflow: 'auto' }}>
          {items.map((it, i) => (
            <div key={i} className={`row click ${i === sel ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => { it.run(); onClose(); }}>
              <span className="grow">{it.label}{it.detail ? <span className="muted"> — {it.detail}</span> : null}</span>
              <span className="tech faint">{it.hint}</span>
            </div>
          ))}
          {!items.length && <div className="row muted">Aucun résultat</div>}
        </div>
      </div>
    </div>
  );
}
