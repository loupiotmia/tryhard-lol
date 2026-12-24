// Repères fixes de la Faille de l'invocateur, en coordonnées Riot (origine en bas à gauche, ~0 à 14 900).
// Les coordonnées sont dans src/shared/rift.json (partagé avec le process main).

import RIFT from '../../shared/rift.json';

export const SIZE = RIFT.size;
export const P = (v) => (v / SIZE) * 100; // coordonnée Riot → % du carré SVG
export const pt = (p) => ({ x: P(p.x), y: 100 - P(p.y) });

// Tours, inhibiteurs et nexus par équipe. kind : tour | inhib | nexus.
export const STRUCTURES = RIFT.structures.map(([team, kind, lane, x, y]) => ({ team, kind, lane, x, y, key: `${team}-${kind}-${lane}-${x}` }));
// Camps de jungle (repères discrets) et fosses des objectifs épiques.
export const CAMPS = RIFT.camps.map(([team, name, x, y]) => ({ team, name, x, y }));
export const PITS = RIFT.pits.map(([key, label, x, y]) => ({ key, label, x, y }));

export const MONSTER = {
  DRAGON: { short: 'D', label: 'Dragon' }, ELDER_DRAGON: { short: 'A', label: 'Dragon ancestral' },
  BARON_NASHOR: { short: 'N', label: 'Nashor' }, RIFTHERALD: { short: 'H', label: 'Héraut' },
  HORDE: { short: 'L', label: 'Larves du Néant' }, ATAKHAN: { short: 'K', label: 'Atakhan' },
};
export const DRAGON_FR = {
  FIRE_DRAGON: 'infernal', WATER_DRAGON: 'océan', EARTH_DRAGON: 'montagne', AIR_DRAGON: 'nuage',
  HEXTECH_DRAGON: 'hextech', CHEMTECH_DRAGON: 'chemtech', ELDER_DRAGON: 'ancestral',
};
export const monsterOf = (e) => (e.monsterSubType === 'ELDER_DRAGON' ? MONSTER.ELDER_DRAGON : MONSTER[e.monsterType] ?? { short: '?', label: e.monsterType });

/** Structure détruite par un événement BUILDING_KILL : la plus proche de la même équipe. */
export function structureOf(e) {
  let best = null;
  let d = Infinity;
  for (const s of STRUCTURES) {
    if (e.teamId && s.team !== e.teamId) continue;
    const k = (s.x - e.x) ** 2 + (s.y - e.y) ** 2;
    if (k < d) { d = k; best = s; }
  }
  return d < 2000 ** 2 ? best : null;
}
