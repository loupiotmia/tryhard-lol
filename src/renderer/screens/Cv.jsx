// CV joueur en briques : chaque brique affiche un bloc de données de l'app, configurable. Plusieurs présets (mises en page),
// chacun modifiable et enregistré dans le réglage cv_layouts. Export en image (pour Discord) ou PDF, clips à part en mp4.

import { useRef, useState } from 'react';
import { Panel, Champ } from '../components/ui.jsx';
import { useLoad, useAction } from '../lib/store.jsx';
import { HeatMap } from './MapScreen.jsx';
import { pct, num, signed, mmss, rankColor, CHAMP_STATUS, DAYS, hhmm, dateTime } from '../lib/format.js';

const PERIODS = { 20: '20 dernières', '30j': '30 derniers jours', saison: 'saison' };
// Stats des petites cases. fmt : affichage de la valeur.
const STATS = {
  win: { label: 'Winrate soloQ', fmt: pct },
  lpDelta: { label: 'LP gagnés', fmt: (v) => signed(v) },
  games: { label: 'Parties jouées', fmt: (v) => num(v) },
  jgCs10: { label: 'CS jungle 10′', fmt: (v) => num(v) },
  jgCs15: { label: 'CS jungle 15′', fmt: (v) => num(v) },
  jgCsDiff15: { label: 'Écart CS jungle 15′', fmt: (v) => signed(v) },
  goldDiff10: { label: 'Écart or 10′', fmt: (v) => signed(v) },
  goldDiff15: { label: 'Écart or 15′', fmt: (v) => signed(v) },
  xpDiff15: { label: 'Écart XP 15′', fmt: (v) => signed(v) },
  kp15: { label: 'KP avant 15′', fmt: pct },
  deaths15: { label: 'Morts avant 15′', fmt: (v) => num(v, 1) },
  visionPerMin: { label: 'Vision / min', fmt: (v) => num(v, 2) },
  ganks: { label: 'Ganks avant 14′ / partie', fmt: (v) => num(v, 1) },
  gankKill: { label: 'Ganks réussis', fmt: pct },
  lv3: { label: 'Niveau 3 moyen', fmt: (v) => mmss(v) },
};

const BRICKS = {
  stats: { label: 'Petites cases (stats)', make: () => ({ tiles: [{ stat: 'win', period: 'saison' }, { stat: 'jgCs10', period: 'saison' }, { stat: 'goldDiff15', period: 'saison' }, { stat: 'kp15', period: 'saison' }] }) },
  pool: { label: 'Champion pool', make: () => ({}) },
  dispo: { label: 'Disponibilités', make: () => ({}) },
  jungle: { label: 'Profil de jungle', make: () => ({ period: 'saison' }) },
  heat: { label: 'Carte de présence', make: () => ({}) },
  strengths: { label: 'Comparaison au joueur de référence', make: () => ({}) },
  scrims: { label: 'Expérience en scrims', make: () => ({}) },
  clips: { label: 'Clips', make: () => ({}) },
  text: { label: 'Texte libre', make: () => ({ title: 'Langues et vocal', text: 'Langues parlées\nMicro, Discord' }) },
  links: { label: 'Liens', make: () => ({ extra: '' }) },
};

const b = (type, extra = {}) => ({ type, ...BRICKS[type].make(), ...extra });
// Présets : nombre et ordre des briques différents. wide : la brique prend toute la largeur.
const PRESETS = {
  court: { label: 'Court (premier contact)', bricks: () => [b('stats'), b('pool'), b('dispo'), b('links')] },
  detaille: { label: 'Détaillé (try-out)', bricks: () => [b('stats'), b('stats', { tiles: [{ stat: 'win', period: '30j' }, { stat: 'lpDelta', period: '30j' }, { stat: 'ganks', period: 'saison' }, { stat: 'gankKill', period: 'saison' }] }), b('pool'), b('jungle'), b('heat'), b('strengths'), b('scrims'), b('dispo'), b('text'), b('clips'), b('links')] },
  forme: { label: 'Forme du moment', bricks: () => [b('stats', { tiles: [{ stat: 'win', period: '30j' }, { stat: 'lpDelta', period: '30j' }, { stat: 'games', period: '30j' }, { stat: 'jgCs10', period: '30j' }] }), b('pool'), b('jungle', { period: '30j' }), b('dispo')] },
  discord: { label: 'Compact (image Discord)', bricks: () => [b('stats', { tiles: [{ stat: 'win', period: 'saison' }, { stat: 'jgCs10', period: 'saison' }, { stat: 'kp15', period: 'saison' }] }), b('pool'), b('clips')] },
};
const isWide = (br) => ['stats', 'heat', 'links', 'clips'].includes(br.type);

export default function Cv() {
  const act = useAction();
  const ref = useRef(null);
  const [edit, setEdit] = useState(false);
  const { data, reload } = useLoad(async () => {
    const tpl = await window.api.settings.get('active_template_id', null);
    return {
      profile: await window.api.profile.get(), rank: await window.api.sv('rankNow'),
      pool: await window.api.crud.list('champion'), season: await window.api.sv('seasonOverview'), cv: await window.api.sv('cvData'),
      heat: await window.api.sv('mapHeat', { from: 1.5, to: 8 }),
      seasonStart: await window.api.settings.get('season_start', '2026-01-08'),
      avail: await window.api.settings.get('cv_availability', null),
      layouts: await window.api.settings.get('cv_layouts', null), clips: await window.api.settings.get('cv_clips', []),
      slots: tpl ? await window.api.crud.list('schedule_slot', { template_id: tpl }, 'weekday,start_min') : [],
    };
  }, []);
  if (!data) return null;
  const { profile, rank, season } = data;
  const lay = data.layouts ?? { active: 'court', layouts: {} };
  const bricks = lay.layouts[lay.active] ?? PRESETS[lay.active].bricks();
  const saveLayouts = (next) => act(() => window.api.settings.set('cv_layouts', next)).then(reload);
  const setBricks = (list) => saveLayouts({ ...lay, layouts: { ...lay.layouts, [lay.active]: list } });
  const setBrick = (i, br) => setBricks(bricks.map((x, j) => (j === i ? br : x)));
  const move = (i, d) => { const l = [...bricks]; [l[i], l[i + d]] = [l[i + d], l[i]]; setBricks(l); };
  const rect = () => { const r = ref.current.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
  const name = `cv-${profile?.game_name ?? 'joueur'}`;
  const queueBlock = (label, r, q) => (
    <div style={{ textAlign: 'right' }}>
      <div className="mono" style={{ fontSize: 18, color: rankColor(r?.tier) }}>{r ? `${r.text} ${r.lp} LP` : 'NON CLASSÉ'}</div>
      <div className="label">{label}{r?.wins != null ? <> · <span className="mono">{r.wins}V {r.losses}D · {pct(r.wins / Math.max(1, r.wins + r.losses))}</span></> : q.games ? <> · <span className="mono">{q.games} parties · {pct(q.wins / q.games)}</span></> : null}</div>
    </div>
  );
  const ctx = { ...data, edit, setBrick, reload, act };
  return (
    <div className="stack">
      <div className="toolbar no-print">
        <select className="input" style={{ width: 220 }} value={lay.active} onChange={(e) => saveLayouts({ ...lay, active: e.target.value })} aria-label="Préset">
          {Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
        </select>
        <button className={`btn ${edit ? 'primary' : ''}`} onClick={() => setEdit(!edit)}>{edit ? 'Terminer' : 'Modifier les briques'}</button>
        {edit && lay.layouts[lay.active] && <button className="btn ghost" onClick={() => saveLayouts({ ...lay, layouts: { ...lay.layouts, [lay.active]: undefined } })}>Remettre le préset d'origine</button>}
        <span style={{ marginLeft: 'auto' }} className="hstack">
          <span className="label">Saison depuis</span>
          <input className="input mono" type="date" style={{ width: 150 }} value={data.seasonStart} onChange={(e) => e.target.value && act(() => window.api.settings.set('season_start', e.target.value)).then(reload)} />
          <button className="btn" title="Toutes tes parties classées de la saison (1 requête par partie la première fois)" onClick={() => act(() => window.api.riot.syncSeason(), 'Saison chargée').then(reload)}>Charger la saison</button>
          <button className="btn" onClick={() => act(() => window.api.exportTo.png(rect(), name), 'Image enregistrée')}>Exporter en image</button>
          <button className="btn primary" onClick={() => act(() => window.api.exportTo.pdf(name), 'PDF enregistré')}>Exporter en PDF</button>
        </span>
      </div>
      <div ref={ref} className="card stack" style={{ padding: 24, maxWidth: 820, background: 'var(--bg)' }}>
        <div className="between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="tech">cv_joueur · {profile?.region ?? 'EUW'}</div>
            <h1 style={{ fontSize: 22 }} className="mono">{profile ? `${profile.game_name}#${profile.tag_line}` : '—'}</h1>
            <div className="secondary">{profile?.role_main ?? '—'}{profile?.role_secondary ? ` · ${profile.role_secondary}` : ''}</div>
          </div>
          <div className="hstack" style={{ gap: 28, alignItems: 'flex-start' }}>
            {queueBlock('soloQ', rank.solo, season.solo)}
            {(rank.flex || season.flex.games > 0) && queueBlock('flex', rank.flex, season.flex)}
          </div>
        </div>
        <div className="label">
          {profile?.peak_rank && <>peak <span className="mono">{profile.peak_rank}</span></>}
          {data.cv.peak.solo && <> · meilleur rang relevé cette saison : <span className="mono">soloQ {data.cv.peak.solo}{data.cv.peak.flex ? ` · flex ${data.cv.peak.flex}` : ''}</span></>}
        </div>
        {profile?.context && <div className="secondary">{profile.context}</div>}
        <div className="cv-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {bricks.map((br, i) => (
            <div key={i} style={{ gridColumn: isWide(br) ? '1 / -1' : undefined, position: 'relative' }}>
              {edit && (
                <div className="hstack no-print" style={{ justifyContent: 'flex-end', marginBottom: 4 }}>
                  <span className="tech" style={{ marginRight: 'auto' }}>{BRICKS[br.type].label}</span>
                  <button className="btn ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Monter">↑</button>
                  <button className="btn ghost" disabled={i === bricks.length - 1} onClick={() => move(i, 1)} aria-label="Descendre">↓</button>
                  <button className="btn ghost" onClick={() => setBricks(bricks.filter((_, j) => j !== i))}>Retirer</button>
                </div>
              )}
              <Brick br={br} i={i} ctx={ctx} />
            </div>
          ))}
        </div>
        {edit && (
          <div className="hstack no-print">
            <span className="label">Ajouter une brique</span>
            <select className="input" style={{ width: 260 }} value="" onChange={(e) => e.target.value && setBricks([...bricks, b(e.target.value)])} aria-label="Ajouter une brique">
              <option value="">—</option>
              {Object.entries(BRICKS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}
            </select>
          </div>
        )}
      </div>
    </div>
  );
}

// Winrate de la saison : bilan Riot de la file (toutes les parties), pas seulement celles du journal.
function statValue(cv, { stat, period }, rank) {
  const p = cv.periods[period];
  const r = rank.solo;
  if (stat === 'win' && period === 'saison' && r?.wins != null) return { v: r.wins / Math.max(1, r.wins + r.losses), n: r.wins + r.losses };
  if (stat === 'win') return { v: p.n ? p.wins / p.n : null, n: p.n };
  if (stat === 'lpDelta') return { v: p.lpDelta, n: p.n };
  if (stat === 'games') return { v: p.n, n: p.n };
  if (stat === 'ganks') return { v: p.reading.ganksPerGame, n: p.reading.n };
  if (stat === 'gankKill') return { v: p.reading.gankKill, n: p.reading.n };
  if (stat === 'lv3') return { v: p.reading.lv3Ms, n: p.reading.n };
  return { v: p.stats[stat], n: p.n };
}

const PeriodSelect = ({ value, onChange }) => (
  <select className="input no-print" style={{ width: 150 }} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Période">
    {Object.entries(PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
  </select>
);

function Brick({ br, i, ctx }) {
  const { edit, setBrick, cv } = ctx;
  const set = (patch) => setBrick(i, { ...br, ...patch });
  switch (br.type) {
    case 'stats':
      return (
        <div className="stat-grid">
          {br.tiles.map((t, k) => {
            const { v, n } = statValue(cv, t, ctx.rank);
            const setTile = (patch) => set({ tiles: br.tiles.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
            return (
              <div key={k} className="card stat">
                {edit ? (
                  <div className="stack no-print" style={{ gap: 4 }}>
                    <select className="input" value={t.stat} onChange={(e) => setTile({ stat: e.target.value })} aria-label="Stat">{Object.entries(STATS).map(([s, x]) => <option key={s} value={s}>{x.label}</option>)}</select>
                    <PeriodSelect value={t.period} onChange={(period) => setTile({ period })} />
                    <button className="btn ghost" onClick={() => set({ tiles: br.tiles.filter((_, j) => j !== k) })}>Retirer la case</button>
                  </div>
                ) : <div className="label">{STATS[t.stat].label}</div>}
                <div className="value">{v == null ? '—' : STATS[t.stat].fmt(v)}</div>
                <div className="ctx muted">{PERIODS[t.period]} · {n} parties</div>
              </div>
            );
          })}
          {edit && br.tiles.length < 6 && <button className="btn ghost no-print" onClick={() => set({ tiles: [...br.tiles, { stat: 'jgCs15', period: 'saison' }] })}>+ case</button>}
        </div>
      );
    case 'pool': {
      const picked = ctx.pool.filter((c) => c.status !== 'abandonne');
      const st = (k) => ctx.season.solo.champions.find((x) => x.key === k);
      const rows = picked.length
        ? picked.map((c) => ({ key: c.name, status: c.status, st: st(c.name) })).sort((a, b) => (b.st?.games ?? 0) - (a.st?.games ?? 0))
        : ctx.season.solo.champions.slice(0, 4).map((x) => ({ key: x.key, st: x }));
      return (
        <Panel title="Champion pool" info={`soloQ · ${ctx.season.firstMs ? `depuis le ${dateTime(ctx.season.firstMs).slice(0, 5)}` : 'saison'}`}>
          <div className="rows">{rows.map((c) => (
            <div key={c.key} className="row"><span className="grow"><Champ id={c.key} /></span>
              {c.status && <span className="tech">{CHAMP_STATUS[c.status]}</span>}
              <span className="mono small">{c.st ? `${pct(c.st.winrate)} · ${c.st.games} p.` : '—'}</span>
            </div>))}
          </div>
        </Panel>
      );
    }
    case 'dispo': return <Dispo ctx={ctx} />;
    case 'jungle': {
      const r = cv.periods[br.period].reading;
      const side = r.starts ? Object.entries(r.starts).filter(([k]) => ['bleu', 'rouge'].includes(k)).sort((a, b) => b[1] - a[1])[0] : null;
      const line = (label, v) => <div className="row"><span className="grow">{label}</span><span className="mono">{v}</span></div>;
      return (
        <Panel title="Profil de jungle" info={`${PERIODS[br.period]} · ${r.n} parties`} actions={edit && <PeriodSelect value={br.period} onChange={(period) => set({ period })} />}>
          {r.n ? (
            <div className="rows">
              {side && line('Départ le plus fréquent', `buff ${side[0]} · ${pct(side[1])}`)}
              {line('Niveau 3 en moyenne', mmss(r.lv3Ms))}
              {line('Invades niveau 1', pct(r.invade))}
              {line('Ganks avant 14′ par partie', num(r.ganksPerGame, 1))}
              {line('Ganks avec kill', pct(r.gankKill))}
              {line('Objectifs préparés (présent 1 min avant)', pct(r.objPrepared))}
            </div>
          ) : <div className="muted">Pas de partie analysée sur la période.</div>}
        </Panel>
      );
    }
    case 'heat':
      return <Panel title="Présence sur la carte" info="1:30–8:00 · côté rouge retourné"><div style={{ maxWidth: 360, margin: '0 auto' }}><HeatMap data={ctx.heat} title="Où je suis en début de partie" /></div></Panel>;
    case 'strengths':
      return (
        <Panel title={`Comparé à ${cv.refName ?? 'la référence'}`} info="saison · mes 3 meilleurs écarts">
          {cv.strengths.length ? (
            <div className="rows">{cv.strengths.map((s) => (
              <div key={s.key} className="row"><span className="grow">{s.label}</span><span className="mono">{num(s.me, 1)}</span><span className="mono muted small">réf. {num(s.ref, 1)}</span></div>
            ))}</div>
          ) : <div className="muted">Ajoute un joueur de référence (Review → Référence).</div>}
        </Panel>
      );
    case 'scrims': {
      const s = cv.scrims;
      return (
        <Panel title="Scrims" info={`${s.n} scrims`}>
          {s.n ? <div className="stack"><div className="mono">{s.wins}V {s.losses}D</div>{s.opponents.length > 0 && <div className="secondary">Contre : {s.opponents.join(', ')}</div>}</div>
            : <div className="muted">Aucun scrim dans le journal.</div>}
        </Panel>
      );
    }
    case 'clips': return <Clips ctx={ctx} />;
    case 'text':
      return (
        <Panel title={edit ? <input className="input" value={br.title} onChange={(e) => set({ title: e.target.value })} aria-label="Titre" /> : br.title}>
          {edit ? <textarea className="input" rows={4} defaultValue={br.text} onBlur={(e) => set({ text: e.target.value })} aria-label="Texte" />
            : <div style={{ whiteSpace: 'pre-wrap' }}>{br.text}</div>}
        </Panel>
      );
    case 'links': {
      const p = ctx.profile;
      const id = p ? encodeURIComponent(`${p.game_name}-${p.tag_line}`) : null;
      const region = (p?.region ?? 'EUW').toLowerCase();
      const auto = id ? [`op.gg/lol/summoners/${region}/${id}`, `dpm.lol/${id}`] : [];
      return (
        <Panel title="Liens">
          <div className="rows mono small">{[...auto, ...br.extra.split('\n').filter(Boolean)].map((l) => <div key={l} className="row">{l}</div>)}</div>
          {edit && <textarea className="input no-print" rows={2} defaultValue={br.extra} placeholder="Une ligne par lien (Twitch, X…)" onBlur={(e) => set({ extra: e.target.value })} aria-label="Liens en plus" />}
        </Panel>
      );
    }
    default: return null;
  }
}

/** Créneaux : ceux du planning, ou une liste modifiée à la main (réglage cv_availability), affichée au même format. */
function Dispo({ ctx }) {
  const [rows, setRows] = useState(null);
  const auto = ctx.slots.filter((s) => ['ranked', 'scrim'].includes(s.type)).map((s) => ({ day: DAYS[s.weekday], time: `${hhmm(s.start_min)}–${hhmm(s.start_min + s.duration_min)}` }));
  const list = Array.isArray(ctx.avail) ? ctx.avail : auto;
  const save = (v) => ctx.act(() => window.api.settings.set('cv_availability', v), 'Disponibilités enregistrées').then(() => { setRows(null); ctx.reload(); });
  const setRow = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Panel title="Disponibilités" info={Array.isArray(ctx.avail) ? '' : 'semaine type'} actions={rows == null && <button className="btn ghost no-print" onClick={() => setRows(list)}>Modifier</button>}>
      {rows != null ? (
        <div className="stack">
          {rows.map((r, i) => (
            <div key={i} className="hstack">
              <input className="input mono" style={{ width: 70 }} value={r.day} onChange={(e) => setRow(i, { day: e.target.value })} aria-label="Jour" />
              <input className="input mono" style={{ width: 160 }} value={r.time} onChange={(e) => setRow(i, { time: e.target.value })} aria-label="Créneau" />
              <button className="btn ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Retirer</button>
            </div>
          ))}
          <div className="hstack">
            <button className="btn ghost" onClick={() => setRows([...rows, { day: '', time: '' }])}>+ créneau</button>
            <button className="btn primary" onClick={() => save(rows.filter((r) => r.day || r.time))}>Enregistrer</button>
            <button className="btn ghost" onClick={() => setRows(null)}>Annuler</button>
            {Array.isArray(ctx.avail) && <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={() => save(null)}>Reprendre le planning</button>}
          </div>
        </div>
      ) : (
        <div className="rows">{list.map((s, i) => <div key={i} className="row"><span className="mono" style={{ width: 40 }}>{s.day}</span><span className="mono">{s.time}</span></div>)}
          {!list.length && <div className="muted">Aucun créneau.</div>}</div>
      )}
    </Panel>
  );
}

/** Moments choisis dans le lecteur vidéo (bouton « Au CV ») ; exportés en mp4 < 10 Mo pour s'afficher directement dans Discord. */
function Clips({ ctx }) {
  const setClips = (v) => ctx.act(() => window.api.settings.set('cv_clips', v)).then(ctx.reload);
  return (
    <Panel title="Clips" info={`${ctx.clips.length} joints`} actions={<button className="btn ghost no-print" onClick={() => ctx.act(() => window.api.cv.exportClips(), 'Clips exportés')}>Exporter les clips</button>}>
      <div className="rows">
        {ctx.clips.map((c, i) => (
          <div key={i} className="row">
            <span className="mono" style={{ width: 24 }}>{i + 1}.</span>
            {ctx.edit ? <input className="input grow" defaultValue={c.label} onBlur={(e) => setClips(ctx.clips.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Légende" /> : <span className="grow">{c.label}</span>}
            {ctx.edit && <button className="btn ghost no-print" onClick={() => setClips(ctx.clips.filter((_, j) => j !== i))}>Retirer</button>}
          </div>
        ))}
        {!ctx.clips.length && <div className="muted no-print">Ajoute un moment depuis le lecteur vidéo (bouton « Au CV »).</div>}
      </div>
    </Panel>
  );
}
