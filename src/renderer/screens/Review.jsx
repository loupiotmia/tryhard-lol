// Review : file de replays, carnet d'erreurs récurrentes, matchups, vidéos, bibliothèque, études, stats.

import { useEffect, useState } from 'react';
import { Page, Panel, Tabs, Badge, SeverityBadge, Empty, EditModal } from '../components/ui.jsx';
import { useLoad, useAction, useStore } from '../lib/store.jsx';
import { mmss, dateTime, champ, num, TREND, PARTS } from '../lib/format.js';
import { Resources } from './Axes.jsx';
import Matchups from './review/Matchups.jsx';
import Videos from './review/Videos.jsx';
import Stats from './review/Stats.jsx';
import Studies from './review/Studies.jsx';

const TABS = [['replays', 'File de replays'], ['carnet', 'Carnet d\'erreurs'], ['matchups', 'Matchups'], ['videos', 'Vidéos'], ['stats', 'Stats'], ['ressources', 'Bibliothèque'], ['etudes', 'Joueurs plus forts']];

export default function Review({ params }) {
  const [tab, setTab] = useState(params?.tab ?? 'replays');
  useEffect(() => { if (params?.tab) setTab(params.tab); }, [params?.tab]);
  const { data: queue } = useLoad(() => window.api.sv('replayQueue'), []);
  return (
    <Page tech="review" title="Analyse et review" keyValue={queue?.length ?? '—'} keyLabel="moments à revoir" keyClass={queue?.length ? 'accent' : 'muted'}>
      <Tabs value={tab} onChange={setTab} tabs={TABS} />
      {tab === 'replays' && <ReplayQueue queue={queue ?? []} />}
      {tab === 'carnet' && <Carnet typeId={params?.typeId} />}
      {tab === 'matchups' && <Matchups focusKey={params?.key} />}
      {tab === 'videos' && <Videos matchId={params?.matchId} t={params?.t} />}
      {tab === 'stats' && <Stats />}
      {tab === 'ressources' && <Resources all />}
      {tab === 'etudes' && <Studies />}
    </Page>
  );
}

function ReplayQueue({ queue }) {
  const act = useAction();
  const { navigate } = useStore();
  const [patch, setPatch] = useState(null);
  useEffect(() => { window.api.lcu.patch().then(setPatch).catch(() => {}); }, []);
  if (!queue.length) return <Empty title="Rien à revoir" text="Coche « à revoir en replay » sur une erreur du journal pour l'ajouter ici." />;
  const byGame = [];
  for (const e of queue) {
    let g = byGame.find((x) => x.match_id === e.match_id);
    if (!g) byGame.push((g = { ...e, errors: [] }));
    g.errors.push(e);
  }
  // Un replay n'est lisible que sur le patch où la partie a été jouée.
  const samePatch = (v) => !patch || !v || v.split('.').slice(0, 2).join('.') === String(patch).split('.').slice(0, 2).join('.');
  return (
    <div className="stack">
      {patch && <div className="tech">patch du client · {String(patch).split('.').slice(0, 2).join('.')}</div>}
      {byGame.map((g) => {
        const ok = samePatch(g.game_version) && g.replayDaysLeft > 0;
        return (
          <Panel key={g.match_id} title={`${champ(g.champion)} > ${champ(g.opp_champion)} · ${dateTime(g.game_start_ms)}`}
            info={ok ? `replay J-${g.replayDaysLeft}` : 'replay expiré'}
            actions={<>
              {ok && g.replay_state !== 'watch' && <button className="btn" onClick={() => act(() => window.api.replay.download(g.match_id), 'Téléchargement demandé au client')}>Télécharger le replay</button>}
              {ok && <button className="btn ghost" onClick={async () => { const st = await act(() => window.api.replay.state(g.match_id)); if (st === 'watch') act(() => window.api.replay.watch(g.match_id)); }}>Lancer le replay</button>}
              {g.video_path && <button className="btn ghost" onClick={() => navigate('review', { tab: 'videos', matchId: g.match_id })}>Vidéo</button>}
              <button className="btn ghost" onClick={() => navigate('journal', { matchId: g.match_id })}>Fiche</button>
            </>}>
            <div className="rows">
              {g.errors.map((e) => (
                <div key={e.id} className="row">
                  <span className="mono">{mmss(e.t_ms)}</span><span className="loss">{e.type_label}</span><span className="grow secondary">{e.comment}</span>
                  <SeverityBadge s={e.severity} />
                  <button className="btn ghost" onClick={() => act(() => window.api.crud.update('game_error', e.id, { reviewed: 1 }), 'Marqué comme revu')}>Revu</button>
                </div>
              ))}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}

function Carnet({ typeId }) {
  const act = useAction();
  const [f, setF] = useState({ champion: '', opp: '', part: '', from: '', to: '', phaseId: '' });
  const [sort, setSort] = useState('freq');
  const [edit, setEdit] = useState(null);
  const filter = { champion: f.champion || undefined, opp: f.opp || undefined, part: f.part || undefined, phaseId: f.phaseId ? Number(f.phaseId) : undefined, from: f.from ? new Date(f.from).getTime() : undefined, to: f.to ? new Date(f.to).getTime() + 86400000 : undefined };
  const { data } = useLoad(async () => ({
    cat: await window.api.sv('errorCatalog', filter),
    games: await window.api.sv('journalList', {}),
    phases: await window.api.crud.list('phase'),
    axes: await window.api.crud.list('axis'), subs: await window.api.crud.list('subskill'),
    threshold: await window.api.settings.get('resolved_threshold', 10),
  }), [JSON.stringify(f)]);
  if (!data) return null;
  const champs = [...new Set(data.games.map((g) => g.champion))].sort();
  const opps = [...new Set(data.games.map((g) => g.opp_champion).filter(Boolean))].sort();
  const list = data.cat.filter((c) => !c.archived || c.total).sort((a, b) => (sort === 'cost' ? b.cost - a.cost : (b.freq20 ?? 0) - (a.freq20 ?? 0) || b.total - a.total));
  return (
    <div className="stack">
      <div className="toolbar">
        <select className="input" value={f.champion} onChange={(e) => setF({ ...f, champion: e.target.value })}><option value="">Tous mes champions</option>{champs.map((c) => <option key={c} value={c}>{champ(c)}</option>)}</select>
        <select className="input" value={f.opp} onChange={(e) => setF({ ...f, opp: e.target.value })}><option value="">Tous les junglers adverses</option>{opps.map((c) => <option key={c} value={c}>{champ(c)}</option>)}</select>
        <select className="input" value={f.part} onChange={(e) => setF({ ...f, part: e.target.value })}><option value="">Toute la partie</option>{Object.entries(PARTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="input" value={f.phaseId} onChange={(e) => setF({ ...f, phaseId: e.target.value })}><option value="">Toutes les phases</option>{data.phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <input className="input mono" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} title="du" />
        <input className="input mono" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} title="au" />
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value)}><option value="freq">Plus fréquentes</option><option value="cost">Plus coûteuses</option></select>
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setEdit({})}>Ajouter un type</button>
      </div>
      <div className="tech">réglée = aucune occurrence depuis {data.threshold} parties · early = jusqu'à 1′ après la 1re tourelle · late &gt; 28′</div>
      <Panel>
        <table className="grid">
          <thead><tr><th>Type</th><th>Axe</th><th>Occ.</th><th>/partie 10</th><th>/20</th><th>/50</th><th>Tendance</th><th>Coût</th><th>Série</th><th>Record</th><th>Statut</th><th /></tr></thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.id} style={c.id === typeId ? { background: 'var(--hover)' } : null}>
                <td><span className="mono muted">{c.code}</span> {c.label}{c.team ? <span className="tech"> · équipe</span> : null}{c.archived ? <span className="tech"> · archivé</span> : null}</td>
                <td className="secondary small">{c.axis_name}{c.subskill_name ? ` · ${c.subskill_name}` : ''}</td>
                <td className={`mono ${c.total ? 'loss' : 'muted'}`}>×{c.total}</td>
                <td className="mono">{num(c.freq10, 2)}</td><td className="mono">{num(c.freq20, 2)}</td><td className="mono">{num(c.freq50, 2)}</td>
                <td className={`mono small ${c.trend === 'hausse' ? 'loss' : c.trend === 'baisse' ? 'win' : 'muted'}`}>{c.trend ? TREND[c.trend] : '—'}</td>
                <td className="mono">{c.cost}</td>
                <td className="mono" title="parties d'affilée sans cette erreur">{c.streak}</td>
                <td className="mono muted">{c.record}</td>
                <td>{c.status === 'reglee' ? <Badge kind="win">réglée</Badge> : c.status === 'active' ? <Badge kind="loss">active</Badge> : <span className="tech">jamais vue</span>}</td>
                <td><button className="btn ghost" onClick={() => setEdit(c)}>Modifier</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      {edit && <EditModal table="error_type" title={edit.id ? 'Modifier le type' : 'Nouveau type d\'erreur'} initial={edit} required={['label', 'code', 'axis_id']}
        fields={[
          { key: 'label', label: 'Libellé', full: true }, { key: 'code', label: 'Code court (export IA)', mono: true },
          { key: 'axis_id', label: 'Axe', type: 'select', numeric: true, options: data.axes.map((a) => [a.id, a.name]) },
          { key: 'subskill_id', label: 'Sous-compétence par défaut', type: 'select', numeric: true, options: data.subs.map((s) => [s.id, `${data.axes.find((a) => a.id === s.axis_id)?.name} · ${s.name}`]) },
          { key: 'team', label: 'Erreur d\'équipe (scrims)', type: 'check' },
          { key: 'description', label: 'Quand utiliser ce type', type: 'textarea' },
        ]}
        onClose={() => setEdit(null)} onDelete={() => act(async () => {})} />}
    </div>
  );
}
