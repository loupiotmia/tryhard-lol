// Carte : rejouer une partie minute par minute, carte des morts, heatmap de présence, position aux objectifs adverses.
// Une position par minute seulement : entre deux minutes, le trajet est deviné en ligne droite.

import { useEffect, useId, useMemo, useState } from 'react';
import { Page, Panel, Tabs, LineChart, Empty } from '../components/ui.jsx';
import { useLoad, useStore } from '../lib/store.jsx';
import ErrorForm from '../components/ErrorForm.jsx';
import { mmss, dateTime, champ, PARTS, signed, pct } from '../lib/format.js';
import { P, pt, STRUCTURES, CAMPS, PITS, monsterOf, structureOf, DRAGON_FR } from '../lib/rift.js';

/** Fond de carte + repères fixes (camps, fosses) ; `structures` : Set des structures détruites (absent = pas de tours). */
export function MapBase({ children, structures = null, allyTeam = 100 }) {
  const [img, setImg] = useState(true);
  return (
    <div className="map-wrap">
      {img ? <img src="media://map" alt="" style={{ width: '100%', height: '100%', opacity: 0.4, filter: 'grayscale(1)' }} onError={() => setImg(false)} /> : (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {/* Carte schématique si l'image Data Dragon n'est pas disponible hors ligne */}
          <path d="M6 94 L6 6 L94 6" fill="none" stroke="var(--border-strong)" strokeWidth="3" />
          <path d="M6 94 L94 94 L94 6" fill="none" stroke="var(--border-strong)" strokeWidth="3" />
          <path d="M6 94 L94 6" fill="none" stroke="var(--border-strong)" strokeWidth="3" />
          <path d="M12 12 L88 88" fill="none" stroke="var(--border)" strokeWidth="5" />
        </svg>
      )}
      <svg viewBox="0 0 100 100">
        {CAMPS.map((c, i) => <circle key={i} cx={pt(c).x} cy={pt(c).y} r="0.7" className="map-camp" />)}
        {PITS.map((p) => <circle key={p.key} cx={pt(p).x} cy={pt(p).y} r="2.6" className="map-pit"><title>{p.label}</title></circle>)}
        {structures && STRUCTURES.map((s) => <Structure key={s.key} s={s} down={structures.has(s.key)} ally={s.team === allyTeam} />)}
        {children}
      </svg>
    </div>
  );
}

function Structure({ s, down, ally }) {
  const { x, y } = pt(s);
  const r = s.kind === 'nexus' ? 1.6 : s.kind === 'inhib' ? 1.1 : 0.9;
  const cls = `map-struct ${ally ? 'ally' : 'enemy'} ${down ? 'down' : ''}`;
  const label = `${s.kind === 'tour' ? 'Tour' : s.kind === 'inhib' ? 'Inhibiteur' : 'Nexus'} ${s.lane !== 'nexus' ? s.lane : ''} · ${ally ? 'alliée' : 'ennemie'}${down ? ' · détruite' : ''}`;
  return s.kind === 'inhib'
    ? <rect x={x - r} y={y - r} width={r * 2} height={r * 2} transform={`rotate(45 ${x} ${y})`} className={cls}><title>{label}</title></rect>
    : <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx="0.3" className={cls}><title>{label}</title></rect>;
}

/** Portrait rond d'un champion sur la carte, cerclé selon l'équipe. */
function ChampToken({ id, champion, p, r, ring }) {
  const { x, y } = pt(p);
  return (
    <g className="map-token">
      <clipPath id={`clip-${id}`}><circle cx={x} cy={y} r={r} /></clipPath>
      <circle cx={x} cy={y} r={r} fill="var(--surface)" />
      {champion && <image href={`media://dd/champion/${encodeURIComponent(champion)}`} x={x - r} y={y - r} width={r * 2} height={r * 2} clipPath={`url(#clip-${id})`} />}
      <circle cx={x} cy={y} r={r} fill="none" stroke={ring} strokeWidth={r > 2.8 ? 0.6 : 0.45} />
      <title>{champ(champion)}</title>
    </g>
  );
}

export default function MapScreen({ params }) {
  const [tab, setTab] = useState('partie');
  return (
    <Page tech="timeline · 1 position / min" title="Carte">
      <Tabs value={tab} onChange={setTab} tabs={[['partie', 'Rejouer une partie'], ['morts', 'Carte de mes morts'], ['presence', 'Carte de présence'], ['objectifs', 'Position aux objectifs']]} />
      {tab === 'partie' && <GameReplay matchId0={params?.matchId} t0={params?.t} />}
      {tab === 'morts' && <Deaths />}
      {tab === 'presence' && <Presence />}
      {tab === 'objectifs' && <Objectives />}
    </Page>
  );
}

function useFilterOptions() {
  return useLoad(async () => {
    const games = await window.api.sv('journalList', {});
    return { games, champs: [...new Set(games.map((g) => g.champion))].sort(), opps: [...new Set(games.map((g) => g.opp_champion).filter(Boolean))].sort() };
  }, []).data;
}

// Près d'une minute ronde (positions exactes de la timeline), le curseur s'y colle.
const SNAP = 6000;
const snapMinute = (t) => (Math.abs(t - Math.round(t / 60000) * 60000) <= SNAP ? Math.round(t / 60000) * 60000 : t);

/** Position sur un tracé : ligne droite entre les deux points connus qui encadrent t (copie de trackAt, src/main/core/analysis.js). */
function trackAt(track, t) {
  if (!track?.length) return null;
  let i = 0;
  while (i < track.length - 1 && track[i + 1].t <= t) i++;
  const a = track[i];
  const b = track[i + 1];
  if (!b || t <= a.t) return { x: a.x, y: a.y };
  const k = (t - a.t) / (b.t - a.t || 1);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** Carte compacte d'une partie à l'instant t (lecteur vidéo) : 10 joueurs, tours détruites, objectifs de la dernière minute. */
export function LiveMap({ matchId, t }) {
  const { data } = useLoad(() => window.api.sv('mapGame', matchId), [matchId]);
  if (!data?.tracks || !Object.keys(data.tracks).length) return <div className="muted small">Pas de timeline pour cette partie.</div>;
  const s = data.game.stats;
  const me = String(s.participantId);
  const opp = s.oppParticipantId ? String(s.oppParticipantId) : null;
  const allyTeam = s.teamId ?? 100;
  const champOf = (id) => s.champions.find((c) => String(c.participantId) === id)?.champion;
  const past = data.events.filter((e) => e.t <= t);
  const down = new Set(past.filter((e) => e.type === 'BUILDING_KILL' && e.x != null).map(structureOf).filter(Boolean).map((x) => x.key));
  const ring = (id) => (id === me ? 'var(--accent)' : (Number(id) <= 5 ? 100 : 200) === allyTeam ? 'var(--text-secondary)' : 'var(--loss)');
  const ids = Object.keys(data.tracks).sort((a, b) => (a === me || a === opp) - (b === me || b === opp));
  return (
    <MapBase structures={down} allyTeam={allyTeam}>
      {past.filter((e) => e.type === 'ELITE_MONSTER_KILL' && e.x != null && e.t > t - 60000).map((e, i) => (
        <circle key={`m${i}`} cx={P(e.x)} cy={100 - P(e.y)} r="2.4" className={e.killerTeamId === allyTeam ? 'ev-win' : 'ev-loss'}><title>{monsterOf(e).label}</title></circle>
      ))}
      {ids.map((id) => { const p = trackAt(data.tracks[id], t); return p && <ChampToken key={id} id={`live-${id}`} champion={champOf(id)} p={p} r={id === me || id === opp ? 4 : 3.2} ring={ring(id)} />; })}
    </MapBase>
  );
}

function GameReplay({ matchId0, t0 }) {
  const opts = useFilterOptions();
  const [matchId, setMatchId] = useState(matchId0 ?? null);
  useEffect(() => { if (!matchId && opts?.games?.length) setMatchId(opts.games[0].match_id); }, [opts, matchId]);
  const { data } = useLoad(() => (matchId ? window.api.sv('mapGame', matchId) : Promise.resolve(null)), [matchId]);
  const [t, setT] = useState(t0 ?? 0);
  const [play, setPlay] = useState(false);
  const [err, setErr] = useState(null);
  const { navigate } = useStore();
  const maxT = data?.frames?.at(-1)?.t ?? 0;
  useEffect(() => {
    if (!play) return undefined;
    const id = setInterval(() => setT((x) => (x + 10000 > maxT ? (setPlay(false), maxT) : x + 10000)), 250);
    return () => clearInterval(id);
  }, [play, maxT]);

  // Tracés : positions de chaque minute + morts, achats (passage à la base) et kills (calculés par tracks() côté main).
  const pos = useMemo(() => Object.fromEntries(Object.entries(data?.tracks ?? {}).map(([id, tr]) => [id, trackAt(tr, t)]).filter(([, p]) => p)), [data, t]);

  if (!opts) return null;
  if (!opts.games.length) return <Empty title="Aucune partie" text="Les parties synchronisées apparaissent ici avec leur timeline." />;
  const s = data?.game?.stats;
  const me = s ? String(s.participantId) : null;
  const opp = s?.oppParticipantId ? String(s.oppParticipantId) : null;
  const allyTeam = s?.teamId ?? 100;
  const teamOf = (id) => (Number(id) <= 5 ? 100 : 200);
  const champOf = (id) => s?.champions.find((c) => String(c.participantId) === id)?.champion;
  const past = (data?.events ?? []).filter((e) => e.t <= t);
  const recent = past.filter((e) => e.t > t - 60000);
  const down = new Set(past.filter((e) => e.type === 'BUILDING_KILL' && e.x != null).map(structureOf).filter(Boolean).map((x) => x.key));
  const path = (id) => [...(data?.tracks?.[id] ?? []).filter((p) => p.t < t), pos[id]].filter(Boolean).map((p, i) => `${i ? 'L' : 'M'}${P(p.x)},${100 - P(p.y)}`).join(' ');
  const diffSeries = (field) => (data?.frames ?? []).map((f, i) => ({ x: i, y: f.p[me] && opp && f.p[opp] ? f.p[me][field] - f.p[opp][field] : null }));
  const ring = (id) => (id === me ? 'var(--accent)' : teamOf(id) === allyTeam ? 'var(--text-secondary)' : 'var(--loss)');
  // Les autres d'abord, moi et le jungler adverse au-dessus.
  const order = Object.keys(pos).sort((a, b) => (a === me || a === opp) - (b === me || b === opp));

  return (
    <div className="stack">
      <div className="toolbar">
        <select className="input" value={matchId ?? ''} onChange={(e) => { setMatchId(e.target.value); setT(0); }}>
          {opts.games.map((g) => <option key={g.match_id} value={g.match_id}>{dateTime(g.game_start_ms)} · {champ(g.champion)} &gt; {champ(g.opp_champion)} · {g.win ? 'V' : 'D'}</option>)}
        </select>
        <button className="btn" onClick={() => setPlay(!play)}>{play ? 'Pause' : 'Lecture'}</button>
        <span className="mono">{mmss(t)}</span>
        <input type="range" min={0} max={maxT} step={1000} value={t} onChange={(e) => setT(snapMinute(Number(e.target.value)))} style={{ flex: 1, accentColor: 'var(--accent)' }} aria-label="Moment" />
        <button className="btn ghost" onClick={() => setErr({ t_ms: Math.round(t / 1000) * 1000 })}>Erreur à {mmss(t)}</button>
        <button className="btn ghost" onClick={() => navigate('journal', { matchId })}>Fiche</button>
      </div>
      {data && !data.frames.length && <div className="muted">Pas de timeline pour cette partie.</div>}
      {data?.frames?.length > 0 && (
        <div className="split" style={{ gridTemplateColumns: 'minmax(0, 600px) minmax(0, 1fr)' }}>
          <div className="stack">
            <MapBase structures={down} allyTeam={allyTeam}>
              {t <= 8 * 60000 && <>
                <path d={path(me)} fill="none" stroke="var(--accent)" strokeWidth="0.5" strokeDasharray="1.5 1" />
                {opp && <path d={path(opp)} fill="none" stroke="var(--loss)" strokeWidth="0.5" strokeDasharray="1.5 1" />}
              </>}
              {recent.filter((e) => e.type === 'ELITE_MONSTER_KILL' && e.x != null).map((e, i) => {
                const m = monsterOf(e);
                const ours = e.killerTeamId === allyTeam;
                return (
                  <g key={`m${i}`} className="map-event">
                    <circle cx={P(e.x)} cy={100 - P(e.y)} r="2.4" className={ours ? 'ev-win' : 'ev-loss'} />
                    <text x={P(e.x)} y={100 - P(e.y) + 1} fontSize="2.8" textAnchor="middle" className="ev-text">{m.short}</text>
                    <title>{mmss(e.t)} · {m.label}{e.monsterType === 'DRAGON' && DRAGON_FR[e.monsterSubType] ? ` ${DRAGON_FR[e.monsterSubType]}` : ''} · {ours ? 'pris par nous' : 'pris par eux'}</title>
                  </g>
                );
              })}
              {order.map((id) => <ChampToken key={id} id={id} champion={champOf(id)} p={pos[id]} r={id === me || id === opp ? 3 : 2.3} ring={ring(id)} />)}
              {recent.filter((e) => e.type === 'CHAMPION_KILL' && e.x != null).map((e, i) => (
                <text key={`k${i}`} x={P(e.x)} y={100 - P(e.y) + 1.3} fontSize="4" textAnchor="middle" className={teamOf(String(e.victimId)) === allyTeam ? 'ev-kill-loss' : 'ev-kill-win'}>
                  ×<title>{mmss(e.t)} · {champ(champOf(String(e.killerId)))} tue {champ(champOf(String(e.victimId)))}</title>
                </text>
              ))}
              {data.errors.filter((e) => Math.abs(e.t_ms - t) < 30000 && pos[me]).map((e) => <circle key={e.id} cx={pt(pos[me]).x} cy={pt(pos[me]).y} r="4.5" className="dot-err" />)}
            </MapBase>
            <div className="map-legend">
              <span><i className="lg-ring me" />moi</span><span><i className="lg-ring ally" />alliés</span><span><i className="lg-ring enemy" />ennemis</span>
              <span><i className="lg-struct" />tour · <i className="lg-struct inhib" />inhibiteur · vide = détruit</span>
              <span>× kill · D N H L K objectifs (60 s)</span>
            </div>
          </div>
          <div className="stack">
            <Scoreboard events={past} allyTeam={allyTeam} t={t} />
            <Panel title="Frise" info="erreurs · objectifs">
              <div className="timeline">
                {(data.events ?? []).filter((e) => e.type === 'ELITE_MONSTER_KILL').map((e, i) => <div key={`o${i}`} className={`mark obj ${e.killerTeamId === allyTeam ? 'win' : ''}`} style={{ left: `${(e.t / maxT) * 100}%` }} title={`${mmss(e.t)} ${monsterOf(e).label}`} onClick={() => setT(e.t)} />)}
                {data.errors.map((e) => <div key={e.id} className="mark" style={{ left: `${(e.t_ms / maxT) * 100}%` }} title={`${mmss(e.t_ms)} ${e.type_label}`} onClick={() => setT(e.t_ms)} />)}
                <div style={{ position: 'absolute', left: `${(t / maxT) * 100}%`, top: 0, bottom: 0, borderLeft: '1px solid var(--accent)' }} />
              </div>
              <div className="rows">
                {data.errors.map((e) => <div key={e.id} className="row click" onClick={() => setT(e.t_ms)} onDoubleClick={() => setErr(e)}><span className="mono">{mmss(e.t_ms)}</span><span className="loss grow">{e.type_label}</span><span className="tech">double-clic : ouvrir</span></div>)}
              </div>
            </Panel>
            <Panel title="Écarts avec le jungler adverse" info={`à ${mmss(Math.floor(t / 60000) * 60000)} · or ${signed(diffSeries('gold')[Math.floor(t / 60000)]?.y)}`}>
              <div className="stack">
                <div className="label">Or</div><LineChart height={70} points={diffSeries('gold')} refLine={0} yFmt={(v) => signed(v)} />
                <div className="label">XP</div><LineChart height={70} points={diffSeries('xp')} refLine={0} yFmt={(v) => signed(v)} />
                <div className="label">CS de jungle</div><LineChart height={70} points={diffSeries('jg')} refLine={0} yFmt={(v) => signed(v)} />
              </div>
            </Panel>
          </div>
        </div>
      )}
      {err && <ErrorForm matchId={matchId} initial={err.id ? err : { t_ms: err.t_ms }} onClose={() => setErr(null)} />}
    </div>
  );
}

/** Objectifs, tours et kills de chaque équipe jusqu'au moment affiché. */
function Scoreboard({ events, allyTeam, t }) {
  const side = (ours) => {
    const mon = events.filter((e) => e.type === 'ELITE_MONSTER_KILL' && (e.killerTeamId === allyTeam) === ours);
    const builds = events.filter((e) => e.type === 'BUILDING_KILL' && (e.teamId !== allyTeam) === ours);
    const kills = events.filter((e) => e.type === 'CHAMPION_KILL' && ((Number(e.victimId) <= 5 ? 100 : 200) !== allyTeam) === ours);
    const n = (type) => mon.filter((e) => e.monsterType === type).length;
    return {
      kills: kills.length,
      dragons: mon.filter((e) => e.monsterType === 'DRAGON').map((e) => DRAGON_FR[e.monsterSubType] ?? 'dragon'),
      baron: n('BARON_NASHOR'), herald: n('RIFTHERALD'), horde: n('HORDE'), atakhan: n('ATAKHAN'),
      towers: builds.filter((e) => e.buildingType === 'TOWER_BUILDING').length,
      inhibs: builds.filter((e) => e.buildingType === 'INHIBITOR_BUILDING').length,
    };
  };
  const a = side(true);
  const b = side(false);
  const row = (label, x, y) => (
    <tr><td className="label">{label}</td><td className={`mono ${x > y ? 'win' : ''}`}>{x}</td><td className={`mono ${y > x ? 'loss' : ''}`}>{y}</td></tr>
  );
  return (
    <Panel title="Score" info={`à ${mmss(t)}`}>
      <table className="score">
        <thead><tr><th /><th>nous</th><th>eux</th></tr></thead>
        <tbody>
          {row('Kills', a.kills, b.kills)}
          {row('Dragons', a.dragons.length, b.dragons.length)}
          {row('Larves', a.horde, b.horde)}
          {row('Héraut', a.herald, b.herald)}
          {row('Nashor', a.baron, b.baron)}
          {row('Atakhan', a.atakhan, b.atakhan)}
          {row('Tours', a.towers, b.towers)}
          {row('Inhibiteurs', a.inhibs, b.inhibs)}
        </tbody>
      </table>
      {(a.dragons.length > 0 || b.dragons.length > 0) && <div className="tech" style={{ marginTop: 6 }}>dragons · nous : {a.dragons.join(', ') || '—'} · eux : {b.dragons.join(', ') || '—'}</div>}
    </Panel>
  );
}

function Filters({ f, setF, opts, extra }) {
  return (
    <div className="toolbar">
      <select className="input" value={f.champion ?? ''} onChange={(e) => setF({ ...f, champion: e.target.value || undefined })}><option value="">Tous mes champions</option>{opts.champs.map((c) => <option key={c} value={c}>{champ(c)}</option>)}</select>
      <select className="input" value={f.opp ?? ''} onChange={(e) => setF({ ...f, opp: e.target.value || undefined })}><option value="">Tous les matchups</option>{opts.opps.map((c) => <option key={c} value={c}>vs {champ(c)}</option>)}</select>
      <select className="input" value={f.lastN ?? ''} onChange={(e) => setF({ ...f, lastN: e.target.value ? Number(e.target.value) : undefined })}><option value="">Toutes les parties</option>{[20, 50, 100].map((n) => <option key={n} value={n}>{n} dernières</option>)}</select>
      {extra}
    </div>
  );
}

function Deaths() {
  const opts = useFilterOptions();
  const [f, setF] = useState({ lastN: 50 });
  const { data } = useLoad(() => window.api.sv('mapDeaths', f), [JSON.stringify(f)]);
  if (!opts) return null;
  return (
    <div className="stack">
      <Filters f={f} setF={setF} opts={opts} extra={<select className="input" value={f.part ?? ''} onChange={(e) => setF({ ...f, part: e.target.value || undefined })}><option value="">Toute la partie</option>{Object.entries(PARTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>} />
      <div className="split" style={{ gridTemplateColumns: 'minmax(0, 600px) minmax(0, 1fr)' }}>
        <MapBase>{(data ?? []).map((d, i) => <circle key={i} cx={pt(d).x} cy={pt(d).y} r="1.3" className="dot-death" opacity="0.75"><title>{mmss(d.t)} · {champ(d.champion)} vs {champ(d.opp)}</title></circle>)}</MapBase>
        <Panel title="Mes morts" info={`${data?.length ?? 0}`}>
          <div className="rows">{Object.entries(PARTS).map(([k, l]) => <div key={k} className="row"><span className="grow">{l}</span><span className="mono loss">{(data ?? []).filter((d) => d.part === k).length}</span></div>)}</div>
        </Panel>
      </div>
    </div>
  );
}

const MINUTES = [1.5, 2, 3, 4, 5, 6, 8, 10, 12, 14, 20, 25, 30];

/** Heatmap de présence : une seule teinte (ambre), du transparent (rare) à l'opaque (fréquent). */
/** Heatmap de présence sur la carte (une case = part du temps). Chaque carte a sa propre échelle. */
export function HeatMap({ data, title }) {
  const [hover, setHover] = useState(null);
  const blur = useId().replace(/:/g, '');
  const max = Math.max(0, ...(data?.cells ?? []).map((c) => c[2]));
  const cell = data ? 100 / data.grid : 0;
  // Racine carrée : les zones peu visitées restent visibles à côté des quelques cases très fréquentes.
  const alpha = (v) => (max ? 0.1 + 0.85 * Math.sqrt(v / max) : 0);
  return (
    <div className="stack">
      {<div className="hstack"><span className="label">{title ?? 'Case survolée'}</span>{title && <span className="tech">{data?.n ?? 0} parties</span>}<span className="mono small muted" style={{ marginLeft: 'auto' }}>{hover ? `${pct(hover[2])} du temps` : '—'}</span></div>}
      <MapBase>
        <defs><filter id={blur} x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="0.9" /></filter></defs>
        <g filter={`url(#${blur})`}>
          {(data?.cells ?? []).map(([c, r, v]) => <rect key={`${c},${r}`} x={c * cell} y={r * cell} width={cell} height={cell} fill="var(--accent)" fillOpacity={alpha(v)} />)}
        </g>
        {(data?.cells ?? []).map(([c, r, v]) => (
          <rect key={`h${c},${r}`} x={c * cell} y={r * cell} width={cell} height={cell} fill="transparent" stroke={hover?.[0] === c && hover?.[1] === r ? 'var(--text)' : 'none'} strokeWidth="0.25"
            onMouseEnter={() => setHover([c, r, v])} onMouseLeave={() => setHover(null)} />
        ))}
      </MapBase>
      <div className="heat-legend">
        <span className="tech">rare</span>
        <div className="heat-bar" />
        <span className="tech">fréquent · {pct(max)} du temps par case</span>
      </div>
    </div>
  );
}

function Presence() {
  const opts = useFilterOptions();
  const [f, setF] = useState({ lastN: 50, from: 1.5, to: 8, who: 'me' });
  const [cmp, setCmp] = useState('');
  const { data: refs } = useLoad(() => window.api.crud.list('ref_player', {}, 'riot_id'), []);
  const { data } = useLoad(async () => {
    if (!cmp) return { a: await window.api.sv('mapHeat', f) };
    if (cmp === 'wl') return { a: await window.api.sv('mapHeat', { ...f, win: true }), b: await window.api.sv('mapHeat', { ...f, win: false }), la: 'Mes victoires', lb: 'Mes défaites' };
    const ref = refs?.find((r) => r.id === Number(cmp));
    const { opp, ...mine } = f;
    return { a: await window.api.sv('mapHeat', mine), b: await window.api.sv('mapHeat', { ...mine, refId: Number(cmp), lastN: f.lastN }), la: 'Moi', lb: ref?.riot_id ?? 'Référence' };
  }, [JSON.stringify(f), cmp, refs?.length]);
  if (!opts) return null;
  const minuteSel = (key, list) => <select className="input" value={f[key]} onChange={(e) => setF({ ...f, [key]: Number(e.target.value) })} aria-label={key === 'from' ? 'De la minute' : 'À la minute'}>{list.map((m) => <option key={m} value={m}>{mmss(m * 60000)}</option>)}</select>;
  return (
    <div className="stack">
      <Filters f={f} setF={setF} opts={opts} extra={<>
        <select className="input" value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })}><option value="me">Moi</option><option value="opp">Le jungler adverse</option></select>
        <select className="input" value={f.side ?? ''} onChange={(e) => setF({ ...f, side: e.target.value || undefined })}><option value="">Les deux côtés</option><option value="bleu">Côté bleu</option><option value="rouge">Côté rouge</option></select>
        <span className="label">de</span>{minuteSel('from', MINUTES.filter((m) => m < f.to))}
        <span className="label">à</span>{minuteSel('to', MINUTES.filter((m) => m > f.from))}
        <select className="input" value={cmp} onChange={(e) => setCmp(e.target.value)} aria-label="Comparer">
          <option value="">Sans comparaison</option><option value="wl">Victoires / défaites</option>
          {(refs ?? []).map((r) => <option key={r.id} value={r.id}>vs {r.riot_id}</option>)}
        </select>
      </>} />
      {cmp && data?.b ? (
        <div className="panels" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          <HeatMap data={data.a} title={data.la} />
          <HeatMap data={data.b} title={data.lb} />
        </div>
      ) : (
        <div className="split" style={{ gridTemplateColumns: 'minmax(0, 600px) minmax(0, 1fr)' }}>
          <HeatMap data={data?.a} />
          <Panel title={`${f.who === 'opp' ? 'Jungler adverse' : 'Ma présence'} · ${mmss(f.from * 60000)} → ${mmss(f.to * 60000)}`} info={`${data?.a?.n ?? 0} parties`}>
            <div className="stack">
              <div className="secondary small">Position toutes les 30 s, comptée sur une grille de {data?.a?.grid ?? 40} × {data?.a?.grid ?? 40}. Les parties côté rouge sont retournées : tout se lit comme si tu jouais côté bleu (ta base en bas à gauche). Survole une case pour voir la part du temps passée.</div>
              <div className="kv"><span className="label">Échantillons</span><span className="mono">{data?.a?.samples ?? 0}</span></div>
              {!data?.a?.n && <div className="muted">Aucune position pour ces filtres.</div>}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}

function Objectives() {
  const opts = useFilterOptions();
  const [f, setF] = useState({ lastN: 50, team: 'eux' });
  const { data } = useLoad(() => window.api.sv('mapObjectives', f), [JSON.stringify(f)]);
  if (!opts) return null;
  const dist = (o) => (o.obj ? Math.hypot(o.obj.x - o.me.x, o.obj.y - o.me.y) : null);
  const far = (data ?? []).filter((o) => dist(o) > 4000).length;
  // Préparé : à moins de 3 000 unités de la fosse une minute avant la prise.
  const ready = (o) => o.obj && o.me60 && Math.hypot(o.obj.x - o.me60.x, o.obj.y - o.me60.y) < 3000;
  const types = [...new Set((data ?? []).map((o) => monsterOf(o).label))].map((label) => {
    const list = data.filter((o) => monsterOf(o).label === label);
    const d = list.map(dist).filter((x) => x != null);
    return { label, n: list.length, ours: list.filter((o) => o.ours).length, ready: list.filter(ready).length, far: list.filter((o) => dist(o) > 4000).length, avg: d.length ? d.reduce((a, b) => a + b, 0) / d.length : null };
  }).sort((a, b) => b.n - a.n);
  const title = { eux: "Objectifs pris par l'ennemi", nous: 'Objectifs pris par ton équipe', '': 'Tous les objectifs' }[f.team ?? ''];
  return (
    <div className="stack">
      <Filters f={f} setF={setF} opts={opts} extra={<><select className="input" value={f.team ?? ''} onChange={(e) => setF({ ...f, team: e.target.value || undefined })}><option value="eux">pris par l'ennemi</option><option value="nous">pris par nous</option><option value="">les deux équipes</option></select><select className="input" value={f.monster ?? ''} onChange={(e) => setF({ ...f, monster: e.target.value || undefined })}><option value="">Tous les objectifs</option><option value="DRAGON">dragons</option><option value="BARON_NASHOR">Nashor</option><option value="RIFTHERALD">Héraut</option><option value="HORDE">larves</option><option value="ATAKHAN">Atakhan</option></select></>} />
      <div className="split" style={{ gridTemplateColumns: 'minmax(0, 600px) minmax(0, 1fr)' }}>
        <MapBase>
          {(data ?? []).map((o, i) => <g key={i}>
            {o.obj && <line x1={P(o.obj.x)} y1={100 - P(o.obj.y)} x2={P(o.me.x)} y2={100 - P(o.me.y)} stroke={dist(o) > 4000 ? 'var(--loss)' : 'var(--text-muted)'} strokeOpacity="0.45" strokeWidth="0.2" />}
            <circle cx={pt(o.me).x} cy={pt(o.me).y} r="1" className="dot-me" style={f.team ? undefined : { fill: o.ours ? 'var(--win)' : 'var(--loss)' }} opacity="0.85"><title>{mmss(o.t)} · {monsterOf(o).label} · {o.ours ? 'pris par nous' : "pris par l'ennemi"} · à {Math.round(dist(o) ?? 0)} unités</title></circle>
          </g>)}
        </MapBase>
        <Panel title={title} info={`${data?.length ?? 0}`}>
          <div className="stack">
            <div className="secondary small">Chaque point : où tu étais (estimé) au moment de la prise{f.team ? '' : ' (vert : nous, rouge : eux)'}. Trait rouge : plus de 4 000 unités, trop loin pour contester. « Préparé » : à moins de 3 000 unités de la fosse une minute avant.</div>
            <table className="score">
              <thead><tr><th style={{ textAlign: 'left' }}>Objectif</th><th>total</th>{!f.team && <th>par nous</th>}<th>préparé</th><th>trop loin</th><th>distance moy.</th></tr></thead>
              <tbody>
                {types.map((x) => <tr key={x.label}><td className="label">{x.label}</td><td className="mono">{x.n}</td>{!f.team && <td className="mono">{x.ours}</td>}<td className="mono">{x.ready}</td><td className={`mono ${x.far ? 'loss' : ''}`}>{x.far}</td><td className="mono">{x.avg == null ? '—' : Math.round(x.avg)}</td></tr>)}
                <tr><td className="label">Total</td><td className="mono">{data?.length ?? 0}</td>{!f.team && <td className="mono">{(data ?? []).filter((o) => o.ours).length}</td>}<td className="mono">{(data ?? []).filter(ready).length}</td><td className="mono loss">{far}</td><td /></tr>
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}
