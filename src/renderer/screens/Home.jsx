// Accueil : phase active, 4 cartes, LP des 20 dernières, erreurs fréquentes, prochain créneau.

import { Page, Stat, Panel, Progress, MiniBars, Empty } from '../components/ui.jsx';
import { useLoad, useStore, useAction } from '../lib/store.jsx';
import { num, pct, signed, rankColor, hhmm, DAYS, champ, SLOT_TYPES, LEVELS, dateTime } from '../lib/format.js';

export default function Home({ openQuickError }) {
  const { navigate } = useStore();
  const act = useAction();
  const { data: d } = useLoad(() => window.api.sv('dashboard'), []);
  if (!d) return null;
  const ph = d.phase;
  const solo = d.rank.solo;
  const slot = d.nextSlot;
  const trend = (cur, prev, f = (x) => signed(x)) => (cur.value == null || cur.prev == null ? <span className="muted">{cur.n} parties</span> : <span className={cur.value - cur.prev >= 0 ? 'win' : 'loss'}>{f(cur.value - cur.prev)} / 20 préc.</span>);

  return (
    <Page tech={ph ? `phase_${ph.phase.sort + 1} · active` : 'aucune_phase'} title={ph?.phase.name ?? 'Accueil'}
      keyValue={ph ? `${ph.met}/${ph.total}` : null} keyLabel={ph ? `critères${ph.daysLeft != null ? ` · J${ph.daysLeft >= 0 ? '-' : '+'}${Math.abs(ph.daysLeft)}` : ''}` : null}>
      {ph ? <Progress value={ph.total ? ph.met / ph.total : 0} /> : (
        <Empty title="Ajoute ta première phase" text="Une phase porte ton objectif du moment et ses critères de validation." action={<button className="btn primary" onClick={() => navigate('roadmap')}>Ouvrir la roadmap</button>} />
      )}

      <div className="stat-grid">
        <Stat label="Rang soloQ" value={solo ? `${solo.text} · ${solo.lp} LP` : 'NON CLASSÉ'} valueStyle={{ color: rankColor(solo?.tier) }}
          ctx={d.lp7d == null ? (d.rank.flex ? `flex ${d.rank.flex.text}` : '—') : `${signed(d.lp7d)} LP / 7j`} ctxClass={d.lp7d == null ? 'muted' : d.lp7d >= 0 ? 'win' : 'loss'} />
        <Stat label="CS jungle 10'" value={num(d.jgCs10.value)} ctx={trend(d.jgCs10, d.jgCs10.prev)} ctxClass="" />
        <Stat label="KP avant 15'" value={pct(d.kp15.value)} ctx={trend(d.kp15, d.kp15.prev, (x) => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))} pts`)} ctxClass="" />
        <Stat label="Erreurs actives" value={d.errorsActive} valueClass={d.errorsActive ? 'loss' : ''} ctx={`${d.errorsResolved} réglée${d.errorsResolved > 1 ? 's' : ''}`} />
      </div>

      <div className="panels">
        <Panel title="LP · 20 dernières parties" info={`${d.lpGames.filter((g) => g.win).length}V ${d.lpGames.filter((g) => !g.win).length}D`}>
          {d.lpGames.length ? <MiniBars items={d.lpGames.map((g) => ({ value: g.delta, win: g.win, title: `${champ(g.champion)} ${g.delta != null ? signed(g.delta) + ' LP' : ''}` }))} /> : <div className="muted">Aucune partie classée synchronisée.</div>}
        </Panel>
        <Panel title="Erreurs fréquentes" info="par partie · 20 dern.">
          <div className="rows">
            {d.frequentErrors.map((e) => (
              <div key={e.id} className="row click" onClick={() => navigate('review', { tab: 'carnet', typeId: e.id })}>
                <span className="grow">{e.label}</span><span className="mono loss">×{e.total}</span><span className="mono muted">{num(e.freq20, 2)}</span>
              </div>
            ))}
            {!d.frequentErrors.length && <div className="muted">Aucune erreur active.</div>}
          </div>
        </Panel>
      </div>

      <div className="panels three">
        <Panel title="Sous-compétences prioritaires" info={ph ? `phase_${ph.phase.sort + 1}` : null}>
          <div className="rows">
            {(ph?.focus ?? []).map((f) => (
              <div key={f.id} className="row click" onClick={() => navigate('axes', { axisId: f.axis_id })}>
                <span className="grow">{f.subskill_name ?? f.axis_name}</span><span className="tech">{f.subskill_level ? LEVELS[f.subskill_level] : 'axe'}</span>
              </div>
            ))}
            {!ph?.focus?.length && <div className="muted">Choisis-les dans la roadmap.</div>}
          </div>
        </Panel>
        <Panel title="À faire">
          <div className="rows">
            <div className="row click" onClick={() => navigate('journal')}><span className="grow">Parties à compléter</span><span className={`mono ${d.pendingJournal ? 'loss' : 'muted'}`}>{d.pendingJournal}</span></div>
            <div className="row click" onClick={() => navigate('review', { tab: 'replays' })}><span className="grow">File de replays</span><span className="mono">{d.replayCount}</span></div>
            <div className="row"><span className="grow">Dernière synchro</span><span className="mono muted">{d.lastSyncAt ? dateTime(d.lastSyncAt) : '—'}</span></div>
          </div>
        </Panel>
        <Panel title="Critères de la phase">
          <div className="rows">
            {(ph?.criteria ?? []).map((c) => (
              <div key={c.id} className="row"><span className={`mono ${c.met ? 'win' : 'muted'}`}>{c.met ? '✓' : '○'}</span><span className="grow" title={c.label}>{c.label}</span><span className="mono muted small">{c.value}</span></div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="between">
        <div className="hstack">
          <span className="secondary">Prochain créneau ·</span>
          {slot ? <span className="mono">{slot.current ? 'maintenant' : `${DAYS[slot.weekday]} ${hhmm(slot.start_min)}`} {SLOT_TYPES[slot.type]}{slot.target_games ? ` ×${slot.target_games}` : ''}</span> : <span className="muted">aucun</span>}
          {slot?.type === 'ranked' && !d.session && <button className="btn" onClick={() => act(() => window.api.session.start(slot.id), 'Session démarrée')}>Démarrer la session</button>}
          {d.session && <><span className="badge">session en cours</span><button className="btn ghost" onClick={() => act(() => window.api.session.end(), 'Session terminée')}>Terminer</button></>}
        </div>
        <button className="btn primary" onClick={openQuickError} title="ctrl+e">Ajouter une erreur</button>
      </div>
    </Page>
  );
}
