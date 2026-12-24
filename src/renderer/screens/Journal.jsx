// Journal : liste des parties, fiche pré-remplie depuis l'API, erreurs placées à un moment précis.

import { useEffect, useState } from 'react';
import { Page, Panel, Empty, Badge, SeverityBadge, Champ } from '../components/ui.jsx';
import { useLoad, useAction, useStore } from '../lib/store.jsx';
import ErrorForm from '../components/ErrorForm.jsx';
import { ReviewNotes } from './review/Videos.jsx';
import { mmss, parseMmss, dateTime, champ, QUEUES, signed, pct, num, sign, hhmm, DAYS, SLOT_TYPES, PARTS } from '../lib/format.js';

export default function Journal({ params }) {
  const { navigate } = useStore();
  const [filter, setFilter] = useState({ pending: false, queue: '', champion: '' });
  const [sel, setSel] = useState(params?.matchId ?? null);
  useEffect(() => { if (params?.matchId) setSel(params.matchId); }, [params?.matchId]);
  const { data: loaded } = useLoad(async () => ({ list: await window.api.sv('journalList', {}), pending: await window.api.sv('pendingJournal'), since: await window.api.settings.get('journal_since', 0) }), []);
  if (!loaded) return null;
  const data = loaded.list;
  const list = data.filter((g) => (!filter.pending || (!g.journal_done && !g.remake && g.game_start_ms >= loaded.since)) && (!filter.queue || g.queue_id === Number(filter.queue)) && (!filter.champion || g.champion === filter.champion));
  const { pending } = loaded;
  const champs = [...new Set(data.map((g) => g.champion))].sort();

  if (sel) return <GameSheet matchId={sel} focusT={params?.t} onBack={() => { setSel(null); navigate('journal'); }} />;

  return (
    <Page tech={`${data.length}_parties`} title="Journal" keyValue={pending} keyClass={pending ? 'loss' : 'muted'} keyLabel="fiches à compléter">
      <div className="toolbar">
        <label className="check"><input type="checkbox" checked={filter.pending} onChange={(e) => setFilter({ ...filter, pending: e.target.checked })} />À compléter seulement</label>
        <select className="input" value={filter.queue} onChange={(e) => setFilter({ ...filter, queue: e.target.value })}><option value="">Toutes les files</option>{Object.entries(QUEUES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="input" value={filter.champion} onChange={(e) => setFilter({ ...filter, champion: e.target.value })}><option value="">Tous les champions</option>{champs.map((c) => <option key={c} value={c}>{champ(c)}</option>)}</select>
      </div>
      {!data.length && <Empty title="Aucune partie synchronisée" text="Renseigne ton Riot ID et ta clé API dans les réglages : tes parties arrivent toutes seules." action={<button className="btn primary" onClick={() => navigate('settings')}>Ouvrir les réglages</button>} />}
      <Panel>
        <div className="rows">
          {list.map((g) => (
            <div key={g.match_id} className="row click" onClick={() => setSel(g.match_id)}>
              <span className="mono muted small" style={{ width: 86 }}>{dateTime(g.game_start_ms)}</span>
              <span className={g.queue_id === 0 ? 'badge accent' : 'tech'} style={{ width: 52, textAlign: 'center' }} title={g.queue_id === 0 ? 'Partie personnalisée (scrim), comptée avec la soloQ' : undefined}>{QUEUES[g.queue_id] ?? g.queue_id}</span>
              <span className={`mono ${g.remake ? 'muted' : g.win ? 'win' : 'loss'}`} style={{ width: 16 }}>{g.remake ? 'R' : g.win ? 'V' : 'D'}</span>
              <span className="grow"><Champ id={g.champion} /> <span className="muted">&gt; <Champ id={g.opp_champion} /></span></span>
              <span className="mono small" style={{ width: 70 }}>{g.stats.kills}/{g.stats.deaths}/{g.stats.assists}</span>
              <span className="mono small muted" style={{ width: 54 }} title="CS jungle 10'">{num(g.stats.jgCs10)} cs</span>
              <span className={`mono small ${sign(g.stats.goldDiff15)}`} style={{ width: 54 }} title="écart d'or à 15'">{signed(g.stats.goldDiff15)}</span>
              <span className={`mono small ${sign(g.lp?.delta)}`} style={{ width: 54 }}>{g.lp ? `${g.lp.shared > 1 ? '≈' : ''}${signed(g.lp.delta)} LP` : ''}</span>
              <span className={`mono ${g.errorCount ? 'loss' : 'muted'}`} style={{ width: 30, textAlign: 'right' }}>×{g.errorCount}</span>
              <span style={{ width: 70, textAlign: 'right' }}>{g.journal_done ? <span className="tech">complétée</span> : g.remake ? <span className="tech">remake</span> : <span className="tech loss">à compléter</span>}</span>
            </div>
          ))}
        </div>
      </Panel>
    </Page>
  );
}

function GameSheet({ matchId, focusT, onBack }) {
  const act = useAction();
  const { navigate } = useStore();
  const { data } = useLoad(() => window.api.sv('gameDetail', matchId), [matchId]);
  const [err, setErr] = useState(null);
  const [comment, setComment] = useState(null);
  const [tags, setTags] = useState(null);
  if (!data) return null;
  const { game: g, lp, errors, session, slot, matchup } = data;
  const s = g.stats;
  const dur = g.duration_s * 1000;
  const allies = s.champions.filter((c) => c.teamId === s.teamId);
  const enemies = s.champions.filter((c) => c.teamId !== s.teamId);
  const objectives = (s.objectives ?? []).map((o) => ({ ...o, mine: o.killerTeamId === s.teamId }));
  const cmt = comment ?? g.comment ?? '';
  const tg = tags ?? g.tags ?? '';

  const gapRow = (label, k10, k15, fmt = signed) => (
    <div className="row"><span className="grow">{label}</span><span className={`mono ${sign(s[k10])}`} style={{ width: 70, textAlign: 'right' }}>{fmt(s[k10])}</span><span className={`mono ${sign(s[k15])}`} style={{ width: 70, textAlign: 'right' }}>{fmt(s[k15])}</span></div>
  );

  return (
    <Page tech={`${g.match_id} · ${QUEUES[g.queue_id] ?? g.queue_id}`} title={<><Champ id={g.champion} size={26} /> <span className="muted">&gt;</span> <Champ id={g.opp_champion} size={26} /></>}
      keyValue={g.remake ? 'REMAKE' : g.win ? 'VICTOIRE' : 'DÉFAITE'} keyClass={g.remake ? 'muted' : g.win ? 'win' : 'loss'} keyLabel={`${dateTime(g.game_start_ms)} · ${mmss(dur)}`}
      actions={<button className="btn ghost" onClick={onBack}>← Journal</button>}>
      <div className="stat-grid">
        <div className="card stat"><div className="label">KDA</div><div className="value">{s.kills}/{s.deaths}/{s.assists}</div><div className="ctx muted">KP 15′ {pct(s.kp15)} · morts 15′ {s.deaths15 ?? '—'}</div></div>
        <div className="card stat"><div className="label">CS jungle 10′ / 15′</div><div className="value">{num(s.jgCs10)} / {num(s.jgCs15)}</div><div className="ctx muted">full clear ≈ {s.fullClearMs ? mmss(s.fullClearMs) : '—'}</div></div>
        <div className="card stat"><div className="label">Or · dégâts · vision</div><div className="value">{num(s.gold / 1000, 1)}k · {num(s.damage / 1000, 1)}k</div><div className="ctx muted">vision {s.visionScore} · {num(s.visionPerMin, 2)}/min</div></div>
        <div className="card stat"><div className="label">LP</div><div className={`value ${sign(lp?.delta)}`}>{lp ? `${lp.shared > 1 ? '≈' : ''}${signed(lp.delta)} LP` : '—'}</div><div className="ctx muted">{lp ? `${lp.before} → ${lp.after}${lp.shared > 1 ? ` · réparti sur ${lp.shared} parties` : ''}` : 'pas de relevé encadrant'}</div></div>
      </div>

      <Panel title="Erreurs" info={`${errors.length}`} actions={<button className="btn primary" onClick={() => setErr({ t_ms: focusT ?? null })} title="ctrl+e">Ajouter une erreur</button>}>
        <div className="timeline" title="frise de la partie">
          {errors.map((e) => <div key={e.id} className="mark" style={{ left: `${(e.t_ms / dur) * 100}%` }} title={`${mmss(e.t_ms)} ${e.type_label}`} onClick={() => setErr(e)} />)}
          {objectives.map((o, i) => <div key={i} className="tech" style={{ position: 'absolute', top: 4, left: `${(o.t_ms / dur) * 100}%`, transform: 'translateX(-50%)', fontSize: 9 }} title={`${mmss(o.t_ms)} ${o.monsterType}`}>{o.mine ? '▲' : '▽'}</div>)}
        </div>
        <div className="rows">
          {errors.map((e) => (
            <div key={e.id} className="row click" onClick={() => setErr(e)}>
              <span className="mono">{mmss(e.t_ms)}</span>
              <span className="loss">{e.type_label}</span>
              <span className="tech">{e.axis_name}{e.subskill_name ? ` · ${e.subskill_name}` : ''}</span>
              <span className="grow secondary">{e.comment}</span>
              {e.to_review ? <Badge>à revoir</Badge> : null}
              <SeverityBadge s={e.severity} />
              <button className="btn ghost" onClick={(ev) => { ev.stopPropagation(); navigate('map', { matchId: g.match_id, t: e.t_ms }); }}>Carte</button>
            </div>
          ))}
          {!errors.length && <div className="muted">Zéro, une ou dix : note chaque erreur au moment où elle arrive.</div>}
        </div>
      </Panel>

      <Suggestions list={data.suggestions} matchId={g.match_id} video={g.video_path ? { path: g.video_path, offset: g.video_offset_ms } : null} onAccept={(x) => setErr({ t_ms: x.t_ms, comment: x.reason, suggestionKey: x.key, ...(x.type ? { error_type_id: x.type.id, axis_id: x.type.axis_id, subskill_id: x.type.subskill_id } : {}) })} />

      {s.an && <GameReading an={s.an} onMap={(t) => navigate('map', { matchId: g.match_id, t })} />}

      <div className="panels">
        <Panel title="Écarts avec le jungler adverse" info={`vs ${champ(g.opp_champion)}`}>
          <div className="rows">
            <div className="row" style={{ minHeight: 0 }}><span className="grow" /><span className="label" style={{ width: 70, textAlign: 'right' }}>10′</span><span className="label" style={{ width: 70, textAlign: 'right' }}>15′</span></div>
            {gapRow('CS de jungle', 'jgCsDiff10', 'jgCsDiff15')}
            {gapRow('Or', 'goldDiff10', 'goldDiff15')}
            {gapRow('XP', 'xpDiff10', 'xpDiff15')}
            {gapRow('Niveau', 'levelDiff10', 'levelDiff15')}
          </div>
        </Panel>
        <Panel title="Objectifs neutres" info={`${objectives.filter((o) => o.mine).length} pris · ${objectives.filter((o) => !o.mine).length} cédés`}>
          <div className="rows">
            {objectives.map((o, i) => (
              <div key={i} className="row"><span className="mono">{mmss(o.t_ms)}</span><span className="grow">{o.monsterSubType ?? o.monsterType}</span><span className={`tech ${o.mine ? 'win' : 'loss'}`}>{o.mine ? 'nous' : 'eux'}</span></div>
            ))}
            {!objectives.length && <div className="muted">Aucun objectif neutre, ou timeline absente.</div>}
          </div>
        </Panel>
        <Panel title="Composition">
          <div className="panels">
            <div className="rows">{allies.map((c) => <div key={c.participantId} className="row"><span className="tech" style={{ width: 54 }}>{(c.position ?? '').toLowerCase()}</span><Champ id={c.champion} className={c.participantId === s.participantId ? 'accent' : ''} /></div>)}</div>
            <div className="rows">{enemies.map((c) => <div key={c.participantId} className="row"><span className="tech" style={{ width: 54 }}>{(c.position ?? '').toLowerCase()}</span><Champ id={c.champion} /></div>)}</div>
          </div>
        </Panel>
        <Panel title="Build">
          <div className="kv">
            <span className="label">Objets</span><Icons kind="item" ids={s.items} />
            <span className="label">Sorts</span><Icons kind="spell" ids={s.spells} />
            <span className="label">Runes</span><Icons kind="rune" ids={s.runes.flat()} />
            <span className="label">Session</span><span className="small">{session ? `démarrée ${dateTime(session.started_at)}` : '—'}</span>
            <span className="label">Créneau</span><span className="small">{slot ? `${DAYS[slot.weekday]} ${hhmm(slot.start_min)} · ${SLOT_TYPES[slot.type]}` : '—'}</span>
          </div>
        </Panel>
      </div>

      <ReviewSheet matchId={g.match_id} notes={data.notes} onToError={(n) => setErr({ t_ms: n.t_ms ?? 0, comment: n.text, noteId: n.id })} />

      <Panel title="Commentaire de partie" info="facultatif">
        <div className="stack">
          <textarea className="input" rows={3} placeholder="Contexte : draft, plan de jeu, ce qui a décidé la partie." value={cmt} onChange={(e) => setComment(e.target.value)} />
          <input className="input" placeholder="Tags (séparés par des virgules)" value={tg} onChange={(e) => setTags(e.target.value)} />
          <div className="hstack">
            <button className="btn" disabled={cmt === (g.comment ?? '') && tg === (g.tags ?? '')} onClick={() => act(() => window.api.crud.update('game', g.match_id, { comment: cmt || null, tags: tg || null }), 'Commentaire enregistré')}>Enregistrer</button>
            {!g.journal_done
              ? <button className="btn" onClick={() => act(() => window.api.crud.update('game', g.match_id, { journal_done: 1, comment: cmt || null, tags: tg || null }), 'Fiche complétée')}>Marquer la fiche comme complétée</button>
              : <button className="btn ghost" onClick={() => act(() => window.api.crud.update('game', g.match_id, { journal_done: 0 }))}>Rouvrir la fiche</button>}
            <span style={{ marginLeft: 'auto' }} className="hstack">
              <button className="btn ghost" onClick={() => navigate('map', { matchId: g.match_id })}>Voir sur la carte</button>
              {!g.video_path && <button className="btn ghost" onClick={() => act(() => window.api.video.link(g.match_id), 'Vidéo reliée')}>Relier la vidéo</button>}
              {g.video_path && <button className="btn ghost" onClick={() => navigate('review', { tab: 'videos', matchId: g.match_id })}>Revoir la vidéo</button>}
              {matchup ? <button className="btn ghost" onClick={() => navigate('review', { tab: 'matchups', key: `${g.champion}>${g.opp_champion}` })}>Fiche matchup</button> : g.opp_champion && <button className="btn ghost" onClick={() => navigate('review', { tab: 'matchups', key: `${g.champion}>${g.opp_champion}` })}>Créer la fiche matchup</button>}
            </span>
          </div>
        </div>
      </Panel>
      {err && <ErrorForm matchId={g.match_id} initial={err.id ? err : { t_ms: err.t_ms, comment: err.comment, error_type_id: err.error_type_id, axis_id: err.axis_id, subskill_id: err.subskill_id }} onClose={() => setErr(null)}
        onSaved={(e) => { if (err.noteId) window.api.crud.update('review_note', err.noteId, { error_id: e.id }); if (err.suggestionKey) act(() => window.api.suggestion.decide(g.match_id, err.suggestionKey, 'accepte')); }} />}
    </Page>
  );
}

/** Erreurs probables détectées dans la timeline : rien n'est enregistré sans un clic. */
// Mini clip d'une erreur proposée : 20 s avant le moment, 10 s après. Seulement sur la vidéo compressée (review plus tard, à froid).
const CLIP_BEFORE = 20;
const CLIP_AFTER = 10;

export function Suggestions({ list, matchId, onAccept, video = null }) {
  const act = useAction();
  const [open, setOpen] = useState(null);
  if (!list?.length) return null;
  const ready = video?.path?.endsWith('.review.mp4');
  const clipSrc = (x) => {
    const start = Math.max(0, ((video.offset ?? 0) + x.t_ms) / 1000 - CLIP_BEFORE);
    return `media://video/${encodeURIComponent(video.path)}#t=${start.toFixed(1)},${(start + CLIP_BEFORE + CLIP_AFTER).toFixed(1)}`;
  };
  return (
    <Panel title="Erreurs proposées" info={`${list.length} · détectées dans la timeline, à confirmer`}>
      <div className="rows">
        {list.map((x) => (
          <div key={x.key} className="stack" style={{ gap: 6 }}>
            <div className="row">
              <span className="mono">{mmss(x.t_ms)}</span>
              <span className="loss" style={{ minWidth: 150 }}>{x.type?.label ?? 'À qualifier'}</span>
              <span className="grow secondary small">{x.reason}</span>
              {ready
                ? <button className="btn ghost" onClick={() => setOpen(open === x.key ? null : x.key)}>{open === x.key ? 'Fermer le clip' : 'Voir le clip'}</button>
                : video?.path && <span className="tech muted" title="Le clip est disponible une fois la vidéo compressée">clip après compression</span>}
              <button className="btn" onClick={() => onAccept(x)}>Ajouter</button>
              <button className="btn ghost" onClick={() => act(() => window.api.suggestion.decide(matchId, x.key, 'rejete'))}>Pas une erreur</button>
            </div>
            {open === x.key && <video key={x.key} src={clipSrc(x)} controls autoPlay style={{ width: '100%', maxWidth: 720, borderRadius: 6 }} />}
          </div>
        ))}
      </div>
    </Panel>
  );
}

const RESULT = { kill: ['win', 'kill'], 'kill+mort': ['', 'kill + mort'], mort: ['loss', 'mort'], rien: ['muted', 'rien'] };
const MONSTER_FR = { DRAGON: 'Dragon', BARON_NASHOR: 'Nashor', RIFTHERALD: 'Héraut', HORDE: 'Larves', ATAKHAN: 'Atakhan', ELDER_DRAGON: 'Ancestral' };

/** Lecture de la partie depuis la timeline (positions à la minute : approximatif). */
function GameReading({ an, onMap }) {
  const fc = an.firstClear;
  const prepared = an.objectives.filter((o) => o.dist60 >= 0 && o.dist60 < 3000).length;
  return (
    <div className="panels">
      <Panel title="Premier clear" info="estimé, une position par minute">
        <div className="kv">
          <span className="label">Départ</span><span>{fc.start ?? '—'}{fc.invade ? <span className="loss"> · invade</span> : null}</span>
          <span className="label">Camps vus</span><span className="small">{fc.camps.join(' → ') || '—'}</span>
          <span className="label">Niveau 3</span><span className="mono">{fc.lv3Ms ? mmss(fc.lv3Ms) : '—'}</span>
          <span className="label">Première action</span><span>{fc.firstAction ? `${fc.firstAction} à ${mmss(fc.firstActionMs)}` : '—'}</span>
        </div>
      </Panel>
      <Panel title="Ganks avant 14′" info={`${an.ganks.filter((g) => g.result.startsWith('kill')).length}/${an.ganks.length} avec kill`}>
        <div className="rows">
          {an.ganks.map((g) => <div key={g.t} className="row click" onClick={() => onMap(g.t)}><span className="mono">{mmss(g.t)}</span><span className="grow">lane {g.lane}</span><span className={`tech ${RESULT[g.result][0]}`}>{RESULT[g.result][1]}</span></div>)}
          {!an.ganks.length && <div className="muted">Aucun passage en lane détecté.</div>}
        </div>
      </Panel>
      <Panel title="Retours à la base" info={`${an.backs.length}`}>
        <div className="rows">
          {an.backs.map((b) => (
            <div key={b.t} className="row"><span className="mono">{mmss(b.t)}</span><span className="grow"><Icons kind="item" ids={b.items} /></span>
              <span className={`tech ${b.beforeEnemyObjective ? 'loss' : b.reason === 'mort' ? 'muted' : ''}`}>{b.beforeEnemyObjective ? `avant ${MONSTER_FR[b.beforeEnemyObjective] ?? b.beforeEnemyObjective} adverse` : b.reason}</span></div>
          ))}
        </div>
      </Panel>
      <Panel title="Morts" info={`${an.deaths.length}`}>
        <div className="rows">
          {an.deaths.map((d) => (
            <div key={d.t} className="row click" onClick={() => onMap(d.t)}><span className="mono">{mmss(d.t)}</span><span className="grow">{d.zone}</span>
              <span className="tech" title="ennemis impliqués / alliés à moins de 2 000 unités">{d.enemies} vs {d.alliesNear + 1}</span>{d.junglerInvolved && <span className="tech loss">jungler</span>}</div>
          ))}
          {!an.deaths.length && <div className="muted">Aucune mort.</div>}
        </div>
      </Panel>
      <Panel title="Objectifs" info={`préparé (< 3 000 u. une minute avant) : ${prepared}/${an.objectives.length}`}>
        <div className="rows">
          {an.objectives.map((o) => (
            <div key={o.t} className="row click" onClick={() => onMap(o.t)}><span className="mono">{mmss(o.t)}</span><span className="grow">{MONSTER_FR[o.monsterType] ?? o.monsterType}</span>
              <span className="mono small muted" title="ta distance une minute avant → au moment de la prise">{o.dist60} → {o.dist} u.</span><span className={`tech ${o.ours ? 'win' : 'loss'}`}>{o.ours ? 'nous' : 'eux'}</span></div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

/** Fiche de review : notes horodatées par phase de jeu ; une note peut devenir une erreur du journal. */
function ReviewSheet({ matchId, notes, onToError }) {
  const act = useAction();
  const [v, setV] = useState({ part: 'early', t: '', text: '' });
  const add = async () => {
    await act(() => window.api.crud.insert('review_note', { match_id: matchId, part: v.part, t_ms: parseMmss(v.t), text: v.text, source: 'review' }), 'Note ajoutée');
    setV({ ...v, t: '', text: '' });
  };
  return (
    <Panel title="Fiche de review" info="early · mid · late">
      <div className="stack">
        <div className="hstack" style={{ flexWrap: 'nowrap' }}>
          <select className="input" style={{ width: 90 }} value={v.part} onChange={(e) => setV({ ...v, part: e.target.value })}>{Object.entries(PARTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className="input mono" style={{ width: 80 }} placeholder="12:34" value={v.t} onChange={(e) => setV({ ...v, t: e.target.value })} />
          <input className="input" placeholder="Note de review" value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && v.text && add()} />
          <button className="btn" disabled={!v.text} onClick={add}>Ajouter</button>
        </div>
        <ReviewNotes notes={notes} onToError={onToError} />
        {!notes.length && <div className="muted">Pendant la review du replay, note ce que tu vois. Une note peut devenir une erreur.</div>}
      </div>
    </Panel>
  );
}

/** Icônes Data Dragon avec le nom au survol ; le numéro Riot si le nom est inconnu. */
let namesCache = null;
function Icons({ kind, ids }) {
  const [names, setNames] = useState(namesCache);
  useEffect(() => { if (!namesCache) window.api.ddragon.names().then((n) => { namesCache = n; setNames(n); }).catch(() => {}); }, []);
  const list = (ids ?? []).filter((id) => id);
  if (!list.length) return <span>—</span>;
  const map = { item: 'items', spell: 'spells', rune: 'runes' }[kind];
  return (
    <span className="hstack" style={{ gap: 4 }}>
      {list.map((id, i) => {
        const name = names?.[map]?.[id]?.name;
        return name
          ? <img key={`${id}-${i}`} src={`media://dd/${kind}/${id}`} alt={name} title={name} width={22} height={22} style={{ borderRadius: 4 }} />
          : <span key={`${id}-${i}`} className="mono small muted">{id}</span>;
      })}
    </span>
  );
}
