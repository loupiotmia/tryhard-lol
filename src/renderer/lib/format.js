// Formats d'affichage (côté interface). Les calculs restent dans le process main.

const pad = (n) => String(n).padStart(2, '0');

// Négatif (décalage d'une vidéo qui démarre après la partie) : « -01:31 ».
export const mmss = (ms) => (ms == null ? '—' : `${ms < 0 ? '-' : ''}${pad(Math.floor(Math.abs(ms) / 60000))}:${pad(Math.floor(Math.abs(ms) / 1000) % 60)}`);

export function parseMmss(text) {
  const m = String(text ?? '').trim().match(/^(-?)(\d{1,3})[:'.h ]?(\d{2})$/);
  return m && Number(m[3]) < 60 ? (m[1] ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 1000 : null;
}

export const num = (v, d = 0) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(d).replace('.', ','));
export const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
export const signed = (v, d = 0) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d).replace('.', ',')}`);
export const sign = (v) => (v == null || v === 0 ? '' : v > 0 ? 'win' : 'loss');

export const shortDate = (ms) => { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
export const dateTime = (ms) => { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const hhmm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
export const isoDate = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
export function weekStart(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return isoDate(x);
}
export const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return isoDate(new Date(y, m - 1, d + n)); };

export const DAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
/** Serveurs acceptés (mêmes clés que REGIONS dans riot/sync.js). */
export const SERVERS = ['EUW', 'EUNE', 'TR', 'RU', 'ME', 'NA', 'BR', 'LAN', 'LAS', 'KR', 'JP', 'OCE', 'SEA', 'TW', 'VN'];
export const QUEUES = { 420: 'solo', 440: 'flex', 400: 'normale', 490: 'rapide', 0: 'perso', 700: 'clash', 450: 'aram' };
export const LEVELS = { non_acquis: 'non acquis', en_cours: 'en cours', acquis: 'acquis', automatique: 'automatique' };
export const SEVERITY = { mineure: 'mineure', couteuse: 'coûteuse', a_perdu: 'a perdu la partie' };
export const SLOT_TYPES = { ranked: 'ranked', entrainement: 'outil d\'entraînement', review: 'review de replays', theorie: 'théorie', scrim: 'scrims / matchs', repos: 'repos', sport: 'sport', autre: 'autre' };
export const CHAMP_STATUS = { main: 'main', secondaire: 'secondaire', pocket: 'pocket', apprentissage: 'en apprentissage', abandonne: 'abandonné' };
export const PHASE_STATUS = { a_venir: 'à venir', en_cours: 'en cours', terminee: 'terminée' };
export const RES_STATUS = { a_regarder: 'à regarder', vu: 'vu', applique: 'appliqué en partie' };
export const STRUCT_STATUS = { reperee: 'repérée', contactee: 'contactée', tryout_prevu: 'try-out prévu', refus: 'refus', acceptee: 'acceptée' };
export const TREND = { hausse: '↑ en hausse', baisse: '↓ en baisse', stable: '= stable' };
export const PARTS = { early: 'early', mid: 'mid', late: 'late' };

const TIER_COLOR = { IRON: 'iron', BRONZE: 'bronze', SILVER: 'silver', GOLD: 'gold', PLATINUM: 'platinum', EMERALD: 'emerald', DIAMOND: 'diamond', MASTER: 'master', GRANDMASTER: 'master', CHALLENGER: 'master' };
export const rankColor = (tier) => (TIER_COLOR[tier] ? `var(--rank-${TIER_COLOR[tier]})` : 'var(--text)');

/** Noms Riot sans espaces ni apostrophes (« Belveth ») → nom affiché si connu. */
let champNames = {};
export const setChampNames = (m) => { champNames = m ?? {}; };
export const champ = (id) => (id ? champNames[id] ?? id : '—');
/** « Bel'Veth », « belveth », « Wukong » → identifiant Riot (« Belveth », « MonkeyKing ») si connu, sinon le texte nettoyé. */
export function resolveChamp(text) {
  const norm = (x) => String(x).normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
  const n = norm(text);
  return Object.keys(champNames).find((id) => norm(id) === n || norm(champNames[id]) === n) ?? String(text).replace(/[\s'.]/g, '');
}
export const champIds = () => Object.keys(champNames).sort((a, b) => champ(a).localeCompare(champ(b)));

export const STAT_LABELS = {
  win: 'Winrate', jgCs10: 'CS jungle 10\'', jgCs15: 'CS jungle 15\'', jgCsDiff10: 'Écart CS jungle 10\'', jgCsDiff15: 'Écart CS jungle 15\'',
  goldDiff10: 'Écart or 10\'', goldDiff15: 'Écart or 15\'', xpDiff15: 'Écart XP 15\'', levelDiff15: 'Écart niveau 15\'', kp15: 'KP avant 15\'',
  deaths15: 'Morts avant 15\'', visionPerMin: 'Vision / min',
};
export function fmtStat(key, v) {
  if (v == null) return '—';
  if (key === 'win' || key === 'kp15') return pct(v);
  if (key === 'visionPerMin') return num(v, 2);
  if (key.includes('Diff')) return signed(v);
  return num(v, key === 'deaths15' ? 1 : 0);
}
export const LOWER_IS_BETTER = new Set(['deaths15']);
