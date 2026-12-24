// Sélection des champions (hors partie) : le client LoL donne mon champion et les picks adverses ;
// l'app devine le jungler adverse probable et ouvre la fiche du matchup avec mes erreurs actives.

import { useEffect, useState } from 'react';
import { Page, Empty, Champ } from '../components/ui.jsx';
import { useLoad } from '../lib/store.jsx';
import { champ } from '../lib/format.js';
import { MatchupSheet } from './review/Matchups.jsx';

export default function ChampSelect({ champSel }) {
  const { data } = useLoad(async () => ({ matchups: await window.api.sv('matchupList', {}), history: await window.api.sv('journalList', {}) }), [JSON.stringify(champSel)]);
  const [opp, setOpp] = useState(null);
  useEffect(() => setOpp(null), [champSel?.myChampion]);
  if (!champSel) return <Page tech="lcu · en_attente" title="Sélection des champions"><Empty title="Pas de sélection en cours" text="Quand tu entres en sélection des champions, la fiche du matchup s'ouvre ici toute seule. Le client LoL doit être lancé." /></Page>;
  if (!data) return null;

  // Jungler adverse probable : Châtiment visible, sinon le champion le plus souvent affronté en jungle dans mon historique.
  const seen = new Map();
  for (const g of data.history) if (g.opp_champion) seen.set(g.opp_champion, (seen.get(g.opp_champion) ?? 0) + 1);
  const enemies = champSel.enemies;
  const guess = enemies.find((e) => e.smite)?.champion ?? [...enemies].sort((a, b) => (seen.get(b.champion) ?? 0) - (seen.get(a.champion) ?? 0))[0]?.champion ?? null;
  const target = opp ?? guess;
  const my = champSel.myChampion;
  const key = my && target ? `${my}>${target}` : null;
  const m = key && (data.matchups.find((x) => x.key === key) ?? { key, my_champion: my, opp_champion: target, games: 0, topErrors: [], activeErrors: [], sheet: null, winrate: null });

  return (
    <Page tech="lcu · champ_select" title="Sélection des champions" keyValue={my ? champ(my) : '—'} keyLabel="mon champion">
      <div className="toolbar">
        <span className="label">Jungler adverse probable</span>
        {enemies.map((e) => (
          <button key={e.champion} className={`btn ${e.champion === target ? '' : 'ghost'}`} onClick={() => setOpp(e.champion)}>
            <Champ id={e.champion} />{e.smite ? <span className="tech"> · châtiment</span> : null}
          </button>
        ))}
        {!enemies.length && <span className="muted">Picks adverses pas encore visibles.</span>}
      </div>
      {m ? <MatchupSheet m={m} /> : <div className="muted">Choisis ton champion pour ouvrir la fiche.</div>}
    </Page>
  );
}
