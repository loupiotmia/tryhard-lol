// Enregistrements vidéo : lecteur intégré synchronisé sur l'horloge de la partie, notes de review horodatées, espace disque.

import { useEffect, useRef, useState } from 'react';
import { Panel, Empty, Badge, SeverityBadge, Champ } from '../../components/ui.jsx';
import { useLoad, useAction, useStore } from '../../lib/store.jsx';
import ErrorForm from '../../components/ErrorForm.jsx';
import { mmss, parseMmss, dateTime, champ, num, PARTS } from '../../lib/format.js';
import { LiveMap } from '../MapScreen.jsx';

export default function Videos({ matchId, t }) {
  const act = useAction();
  const { navigate } = useStore();
  const { data } = useLoad(async () => ({
    folder: await window.api.settings.get('video_folder', null),
    games: (await window.api.sv('journalList', {})).filter((g) => g.video_path),
    cleanup: await window.api.video.cleanup(),
  }), []);
  const [sel, setSel] = useState(matchId ?? null);
  const [showClean, setShowClean] = useState(false);
  const [showClips, setShowClips] = useState(false);
  useEffect(() => { if (matchId) setSel(matchId); }, [matchId]);
  if (!data) return null;
  const gb = (b) => `${num(b / 1e9, 1)} Go`;
  return (
    <div className="stack">
      <div className="toolbar">
        {data.folder
          ? <><span className="tech">{data.folder}</span><button className="btn ghost" onClick={() => act(() => window.api.video.scan(), 'Dossier analysé')}>Associer par l'heure</button></>
          : <span className="muted small">Relie une vidéo depuis la fiche de partie, ou à la fin d'une partie quand l'app te le propose.</span>}
        <span style={{ marginLeft: 'auto' }} className="hstack">
          <span className="mono small">{data.cleanup.count} vidéos · {gb(data.cleanup.totalBytes)}</span>
          <button className="btn" onClick={() => setShowClips(!showClips)}>Extraits par erreur</button>
          <button className="btn" onClick={() => setShowClean(!showClean)}>Libérer de l'espace</button>
        </span>
      </div>
      {showClean && <Cleanup c={data.cleanup} />}
      {showClips && <Clips />}
      <Compression />
      <div className="split">
        <Panel title="Parties enregistrées" info={`${data.games.length}`}>
          <div className="rows" style={{ maxHeight: '60vh', overflow: 'auto' }}>
            {data.games.map((g) => (
              <div key={g.match_id} className="row click" style={g.match_id === sel ? { background: 'var(--hover)' } : null} onClick={() => setSel(g.match_id)}>
                <span className="mono small muted">{dateTime(g.game_start_ms)}</span>
                <span className="grow"><Champ id={g.champion} /> <span className="muted">&gt; <Champ id={g.opp_champion} /></span></span>
                <span className={`mono ${g.errorCount ? 'loss' : 'muted'}`}>×{g.errorCount}</span>
              </div>
            ))}
            {!data.games.length && <div className="muted">Aucune vidéo associée pour l'instant.</div>}
          </div>
        </Panel>
        {sel ? <Player matchId={sel} t0={t} onOpenSheet={() => navigate('journal', { matchId: sel })} /> : <div className="muted">Choisis une partie.</div>}
      </div>
    </div>
  );
}

function Player({ matchId, t0, onOpenSheet }) {
  const act = useAction();
  const ref = useRef(null);
  const { data } = useLoad(() => window.api.sv('gameDetail', matchId), [matchId]);
  const [gameT, setGameT] = useState(0);
  const [note, setNote] = useState({ text: '', part: 'early' });
  const [offset, setOffset] = useState(null);
  const [toError, setToError] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [track, setTrack] = useState(0);
  const [rate, setRate] = useState(1);
  // Carte synchronisée à côté de la vidéo : optionnelle, choix gardé d'une session à l'autre.
  const [showMap, setShowMap] = useState(() => localStorage.getItem('video-map') === '1');
  const toggleMap = (v) => { setShowMap(v); localStorage.setItem('video-map', v ? '1' : '0'); };
  // Une seule piste audio jouée à la fois (jeu, bureau, voix selon l'ordre d'OBS).
  const pickTrack = (i) => { [...(ref.current?.audioTracks ?? [])].forEach((t, k) => { t.enabled = k === i; }); setTrack(i); };
  const g = data?.game;
  const off = offset ?? g?.video_offset_ms ?? 0;
  // Temps vidéo = décalage + moment dans la partie.
  const seek = (tMs) => { if (ref.current) ref.current.currentTime = Math.max(0, (off + tMs) / 1000); };
  useEffect(() => { if (g && t0 != null) setTimeout(() => seek(t0), 300); }, [g?.match_id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const src = `media://video/${encodeURIComponent(g.video_path)}`;
  const addNote = () => act(() => window.api.crud.insert('review_note', { match_id: matchId, part: note.part, t_ms: Math.round(gameT), text: note.text, source: 'video' }), 'Note ajoutée').then(() => setNote({ ...note, text: '' }));
  return (
    <div className="stack">
      <div style={showMap ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 280px', gap: 8, alignItems: 'start' } : null}>
      <video ref={ref} src={src} controls style={{ width: '100%' }} onRateChange={(e) => setRate(e.target.playbackRate)} onTimeUpdate={(e) => setGameT(e.target.currentTime * 1000 - off)} onLoadedMetadata={() => setTracks([...(ref.current?.audioTracks ?? [])].map((t, i) => t.label || `Piste ${i + 1}`))} />
      {showMap && <LiveMap matchId={matchId} t={Math.max(0, gameT)} />}
      </div>
      <div className="toolbar">
        <span className="mono">{mmss(Math.max(0, gameT))}</span><span className="tech">temps de jeu</span>
        <span className="label" style={{ marginLeft: 12 }}>Décalage vidéo/partie</span>
        <input className="input mono" style={{ width: 90 }} value={mmss(off)} onChange={(e) => { const v = parseMmss(e.target.value); if (v != null) setOffset(v); }} />
        <button className="btn ghost" title="La vidéo est en ce moment à 00:00 de jeu" onClick={() => setOffset(Math.round((ref.current?.currentTime ?? 0) * 1000))}>Caler 00:00 ici</button>
        {offset != null && offset !== g.video_offset_ms && <button className="btn" onClick={() => act(() => window.api.crud.update('game', matchId, { video_offset_ms: offset }), 'Décalage enregistré')}>Enregistrer le décalage</button>}
        {tracks.length > 1 && <select className="input" style={{ width: 130 }} value={track} onChange={(e) => pickTrack(Number(e.target.value))} aria-label="Piste audio">{tracks.map((l, i) => <option key={i} value={i}>{l}</option>)}</select>}
        <label className="hstack click small" style={{ marginLeft: 'auto', gap: 5 }}><input type="checkbox" checked={showMap} onChange={(e) => toggleMap(e.target.checked)} />Carte</label>
        <button className="btn ghost" title="Ajoute ce moment aux clips du CV (10 s avant, 30 s au total)" onClick={() => act(async () => {
          const clips = await window.api.settings.get('cv_clips', []);
          await window.api.settings.set('cv_clips', [...clips, { matchId, t: Math.max(0, Math.round(gameT)), label: `${champ(g.champion)} · ${mmss(Math.max(0, gameT))}` }]);
        }, 'Ajouté aux clips du CV')}>Au CV</button>
        <button className="btn ghost" onClick={onOpenSheet}>Fiche</button>
      </div>
      <Markers data={data} gameT={gameT} seek={seek} rate={rate} setRate={(r) => { if (ref.current) ref.current.playbackRate = r; }} />
      <Panel title="Erreurs de la partie">
        <div className="rows">
          {data.errors.map((e) => (
            <div key={e.id} className="row click" onClick={() => seek(e.t_ms)}>
              <span className="mono">{mmss(e.t_ms)}</span><span className="loss">{e.type_label}</span><span className="grow secondary">{e.comment}</span><SeverityBadge s={e.severity} />
              <ExportButton id={e.id} />
            </div>
          ))}
          {!data.errors.length && <div className="muted">Aucune erreur notée.</div>}
        </div>
      </Panel>
      <Panel title="Notes de review" info="early · mid · late">
        <div className="stack">
          <div className="hstack" style={{ flexWrap: 'nowrap' }}>
            <select className="input" style={{ width: 90 }} value={note.part} onChange={(e) => setNote({ ...note, part: e.target.value })}>{Object.entries(PARTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <input className="input" placeholder={`Note à ${mmss(Math.max(0, gameT))}`} value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && note.text && addNote()} />
            <button className="btn" disabled={!note.text} onClick={addNote}>Ajouter</button>
          </div>
          <ReviewNotes notes={data.notes} onSeek={seek} onToError={setToError} />
        </div>
      </Panel>
      {toError && <ErrorForm matchId={matchId} initial={{ t_ms: toError.t_ms ?? 0, comment: toError.text }} onClose={() => setToError(null)}
        onSaved={(e) => window.api.crud.update('review_note', toError.id, { error_id: e.id })} />}
    </div>
  );
}

// Chapitres du lecteur : un type = une couleur, filtrables. lead = secondes de recul avant le moment au clic.
const MARK_TYPES = {
  erreur: { label: 'erreurs', color: 'var(--loss)', h: 18 },
  note: { label: 'notes', color: 'var(--text-secondary)', h: 14 },
  mort: { label: 'morts', color: '#ff9b6b', h: 12 },
  kill: { label: 'kills', color: 'var(--win)', h: 10 },
  gank: { label: 'ganks', color: '#3d8ef0', h: 12 },
  retour: { label: 'retours base', color: '#a07cf0', h: 8 },
  objectif: { label: 'objectifs', color: 'var(--accent)', h: 12 },
  tour: { label: 'tours', color: '#3aaba0', h: 8 },
  etape: { label: 'clear · niv. 6', color: '#e86fb0', h: 8 },
};
const MARKS_KEY = 'video-marks-hidden';

/** Barre de chapitres sous le lecteur. Clic = aller au moment (5 s avant) ; ‹ › = repère visible précédent / suivant. */
function Markers({ data, gameT, seek, rate, setRate }) {
  const g = data.game;
  const an = g.stats.an;
  const dur = g.duration_s * 1000;
  const [hidden, setHidden] = useState(() => new Set(JSON.parse(localStorage.getItem(MARKS_KEY) ?? '[]')));
  const toggle = (k) => { const s = new Set(hidden); s.has(k) ? s.delete(k) : s.add(k); setHidden(s); localStorage.setItem(MARKS_KEY, JSON.stringify([...s])); };
  const all = [
    ...data.errors.map((e) => ({ t: e.t_ms, type: 'erreur', label: `erreur · ${e.type_label}` })),
    ...data.notes.filter((n) => n.t_ms != null).map((n) => ({ t: n.t_ms, type: 'note', label: `note · ${n.text}` })),
    ...(an?.deaths ?? []).map((d) => ({ t: d.t, type: 'mort', label: `mort · ${d.zone} · ${d.enemies} ennemi${d.enemies > 1 ? 's' : ''}` })),
    ...(an?.kills ?? []).map((k) => ({ t: k.t, type: 'kill', label: k.killer ? 'kill' : 'assist' })),
    ...(an?.ganks ?? []).map((x) => ({ t: x.t, type: 'gank', label: `gank ${x.lane} · ${x.result}` })),
    ...(an?.backs ?? []).map((b) => ({ t: b.t, type: 'retour', label: b.reason === 'mort' ? 'achat après mort' : 'retour base' })),
    ...(an?.objectives ?? []).map((o) => ({ t: o.t, type: 'objectif', dim: !o.ours, label: `${o.monsterType} · ${o.ours ? 'nous' : 'eux'}` })),
    ...(an?.towers ?? []).map((x) => ({ t: x.t, type: 'tour', dim: !x.ours, label: `tour ${x.lane ?? ''} · ${x.ours ? 'prise' : 'perdue'}` })),
    ...(g.stats.fullClearMs ? [{ t: g.stats.fullClearMs, type: 'etape', label: 'fin du premier clear' }] : []),
    ...(an?.level6Ms ? [{ t: an.level6Ms, type: 'etape', label: 'niveau 6' }] : []),
  ].filter((m) => m.t != null).sort((a, b) => a.t - b.t);
  const marks = all.filter((m) => !hidden.has(m.type));
  const prev = [...marks].reverse().find((m) => m.t < gameT - 2000);
  const next = marks.find((m) => m.t > gameT + 1000);
  const present = Object.keys(MARK_TYPES).filter((k) => all.some((m) => m.type === k));
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="hstack" style={{ flexWrap: 'nowrap' }}>
        <button className="btn ghost" disabled={!prev} onClick={() => seek(prev.t - 5000)} aria-label="Repère précédent">‹</button>
        <div className="timeline" style={{ flex: 1, minWidth: 0, cursor: 'pointer', height: 26 }} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * dur); }}>
          {marks.map((m, i) => <div key={i} title={`${mmss(m.t)} ${m.label}`} onClick={(e) => { e.stopPropagation(); seek(m.t - 5000); }}
            style={{ position: 'absolute', left: `${(m.t / dur) * 100}%`, bottom: 0, width: 4, height: MARK_TYPES[m.type].h, background: MARK_TYPES[m.type].color, opacity: m.dim ? 0.4 : 1, borderRadius: 2, transform: 'translateX(-50%)' }} />)}
          <div style={{ position: 'absolute', left: `${Math.max(0, Math.min(1, gameT / dur)) * 100}%`, top: 0, bottom: 0, width: 1, background: 'var(--text)' }} />
        </div>
        <button className="btn ghost" disabled={!next} onClick={() => seek(next.t - 5000)} aria-label="Repère suivant">›</button>
        <select className="input" style={{ width: 70 }} value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Vitesse">{[1, 1.5, 2].map((r) => <option key={r} value={r}>x{r}</option>)}</select>
      </div>
      <div className="hstack small" style={{ flexWrap: 'wrap', gap: 10 }}>
        {present.map((k) => (
          <label key={k} className="hstack click" style={{ gap: 5, opacity: hidden.has(k) ? 0.45 : 1 }}>
            <input type="checkbox" checked={!hidden.has(k)} onChange={() => toggle(k)} />
            <span style={{ width: 10, height: 10, borderRadius: 2, background: MARK_TYPES[k].color }} />{MARK_TYPES[k].label}
          </label>
        ))}
        <span className="tech muted">pâle = adverse</span>
      </div>
    </div>
  );
}

/** Extraits d'un même type d'erreur à la suite : les répétitions sautent aux yeux. */
function Clips() {
  const { data } = useLoad(() => window.api.clips.list(), []);
  const [type, setType] = useState('');
  const [i, setI] = useState(0);
  if (!data) return null;
  const types = [...new Map(data.map((c) => [c.type_id, c.type_label])).entries()];
  const list = data.filter((c) => !type || c.type_id === Number(type));
  const cur = list[i];
  return (
    <Panel title="Extraits par erreur" info={`${data.length} · coupés automatiquement dans les vidéos compressées`}>
      {!data.length ? <div className="muted">Aucun extrait : il en faut une vidéo reliée et compressée, et des erreurs placées à un moment précis.</div> : (
        <div className="split">
          <div className="stack">
            <select className="input" value={type} onChange={(e) => { setType(e.target.value); setI(0); }}>
              <option value="">Tous les types ({data.length})</option>
              {types.map(([id, label]) => <option key={id} value={id}>{label} ({data.filter((c) => c.type_id === id).length})</option>)}
            </select>
            <div className="rows" style={{ maxHeight: '40vh', overflow: 'auto' }}>
              {list.map((c, k) => (
                <div key={c.file} className="row click" style={k === i ? { background: 'var(--hover)' } : null} onClick={() => setI(k)}>
                  <span className="mono small muted">{dateTime(c.game_start_ms)}</span><span className="mono">{mmss(c.t_ms)}</span>
                  <span className="grow small"><Champ id={c.champion} /> {c.comment ? <span className="secondary">· {c.comment}</span> : null}</span><SeverityBadge s={c.severity} />
                </div>
              ))}
            </div>
          </div>
          {cur && <div className="stack">
            <video key={cur.file} src={`media://clip/${cur.file}`} controls autoPlay onEnded={() => setI((k) => (k + 1 < list.length ? k + 1 : k))} />
            <div className="hstack"><span className="loss">{cur.type_label}</span><span className="tech">{i + 1}/{list.length} · lecture enchaînée</span><span style={{ marginLeft: 'auto' }}><ExportButton id={cur.id} /></span></div>
          </div>}
        </div>
      )}
    </Panel>
  );
}

/** Exporte l'extrait d'une erreur en mp4 partageable (libellé et temps de jeu incrustés). */
function ExportButton({ id }) {
  const act = useAction();
  const [busy, setBusy] = useState(false);
  return (
    <button className="btn ghost" disabled={busy} title="mp4 de 30 s avec le libellé et le temps de jeu, son du jeu seulement"
      onClick={(e) => { e.stopPropagation(); setBusy(true); act(() => window.api.clips.export(id), 'Extrait exporté').finally(() => setBusy(false)); }}>
      {busy ? 'Export…' : 'Exporter'}
    </button>
  );
}

export function ReviewNotes({ notes, onSeek, onToError }) {
  const act = useAction();
  return (
    <div className="stack">
      {['early', 'mid', 'late'].map((part) => {
        const list = notes.filter((n) => n.part === part);
        if (!list.length) return null;
        return (
          <div key={part}>
            <div className="tech">{part}</div>
            <div className="rows">
              {list.map((n) => (
                <div key={n.id} className="row">
                  <span className="mono click" onClick={() => n.t_ms != null && onSeek?.(n.t_ms)}>{mmss(n.t_ms)}</span>
                  <span className="grow">{n.text}</span>
                  {n.error_id ? <Badge>erreur créée</Badge> : <button className="btn ghost" onClick={() => onToError(n)}>Transformer en erreur</button>}
                  <button className="btn ghost" onClick={() => act(() => window.api.crud.remove('review_note', n.id))} aria-label="Supprimer">×</button>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Cleanup({ c }) {
  const act = useAction();
  const [picked, setPicked] = useState(() => new Set(c.candidates.map((v) => v.path)));
  const bytes = c.candidates.filter((v) => picked.has(v.path)).reduce((a, v) => a + v.size, 0);
  return (
    <Panel title="Vidéos à supprimer" info={`${num(bytes / 1e9, 1)} Go sélectionnés · délai ×1,5 si la partie a une erreur`} actions={
      <button className="btn danger" disabled={!picked.size} onClick={() => {
        if (window.confirm(`Supprimer définitivement ${picked.size} vidéo(s) ? Elles ne passent pas par la corbeille.`)) act(() => window.api.video.trash([...picked]), 'Vidéos supprimées');
      }}>Supprimer définitivement</button>}>
      <div className="rows">
        {c.candidates.map((v) => (
          <label key={v.path} className="row click">
            <input type="checkbox" checked={picked.has(v.path)} onChange={(e) => { const s = new Set(picked); e.target.checked ? s.add(v.path) : s.delete(v.path); setPicked(s); }} />
            <span className="grow">{v.name}</span><span className="mono small muted">{dateTime(v.endMs)}</span><span className="mono small">{num(v.size / 1e9, 2)} Go</span>
          </label>
        ))}
        {!c.candidates.length && <div className="muted">Rien à supprimer.</div>}
      </div>
    </Panel>
  );
}

/** File de compression des enregistrements OBS : progression, gain de place, échecs à relancer. */
function Compression() {
  const act = useAction();
  const { data, reload } = useLoad(async () => ({ ...(await window.api.video.jobs()), deletes: await window.api.settings.get('video_delete_original', false) }), []);
  const [live, setLive] = useState(null);
  useEffect(() => window.api.on('video:job', (j) => { setLive(j.status === 'en_cours' ? j : null); if (j.status !== 'en_cours' || !j.progress) reload(); }), [reload]);
  if (!data?.jobs.length) return null;
  const done = data.jobs.filter((j) => j.status === 'fait');
  const saved = done.reduce((a, j) => a + (j.src_bytes ?? 0) - (j.out_bytes ?? 0), 0);
  const waiting = data.jobs.filter((j) => j.status === 'attente').length;
  const failed = data.jobs.filter((j) => j.status === 'echec' || (j.status === 'fait' && j.error));
  return (
    <Panel title="Compression des vidéos" info={`720p 30 i/s · ${data.deletes ? `${num(saved / 1e9, 1)} Go gagnés` : 'originaux gardés'}`}>
      <div className="rows">
        {live && <div className="row"><span className="grow">En cours · <span className="mono small">{live.src_path.split(/[\/]/).pop()}</span></span><span className="mono">{Math.round((live.progress ?? 0) * 100)} %</span></div>}
        {!live && waiting > 0 && <div className="row muted">{waiting} en attente · reprise quand aucune partie n'est en cours</div>}
        {failed.map((j) => (
          <div key={j.id} className="row">
            <span className="grow small"><span className="loss">{j.status === 'echec' ? 'Échec' : 'À vérifier'}</span> · {j.error}</span>
            {j.status === 'echec' && <button className="btn ghost" onClick={() => act(() => window.api.video.retry(j.id), 'Relancée')}>Relancer</button>}
          </div>
        ))}
        {!live && !waiting && !failed.length && <div className="row muted">{done.length} vidéo{done.length > 1 ? 's' : ''} compressée{done.length > 1 ? 's' : ''}.</div>}
      </div>
    </Panel>
  );
}
