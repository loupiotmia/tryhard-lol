// Rangs : conversion en valeur numérique pour comparer, et affichage façon jeu (« PLAT 4 »).

const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const DIVS = ['IV', 'III', 'II', 'I'];
const SHORT = { IRON: 'FER', BRONZE: 'BRONZE', SILVER: 'ARGENT', GOLD: 'OR', PLATINUM: 'PLAT', EMERALD: 'ÉME', DIAMOND: 'DIA', MASTER: 'MAÎTRE', GRANDMASTER: 'GM', CHALLENGER: 'CHALL' };
const APEX = 7 * 400; // Maître et au-dessus : pas de division, LP illimités

/** Valeur monotone : 100 par division, + LP. */
function rankValue(tier, division, lp = 0) {
  const t = TIERS.indexOf(tier);
  if (t < 0) return null;
  if (t >= 7) return APEX + (lp ?? 0);
  const d = DIVS.indexOf(division);
  return t * 400 + Math.max(d, 0) * 100 + (lp ?? 0);
}

function formatRank(tier, division) {
  if (!tier) return 'NON CLASSÉ';
  const t = TIERS.indexOf(tier);
  return t >= 7 ? SHORT[tier] : `${SHORT[tier] ?? tier} ${DIVS.indexOf(division) >= 0 ? 4 - DIVS.indexOf(division) : ''}`.trim();
}

/** « Platine 4 », « PLAT 4 », « D4 », « emeraude 1 » → { tier, division } ; null si illisible. */
function parseRank(text) {
  if (!text) return null;
  const s = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  const names = [
    ['IRON', /^(FER|IRON|I(?=\d))/], ['BRONZE', /^(BRONZE|B(?=\d))/], ['SILVER', /^(ARGENT|SILVER|S(?=\d))/],
    ['GOLD', /^(OR|GOLD|G(?=\d))/], ['PLATINUM', /^(PLAT\w*|P(?=\d))/], ['EMERALD', /^(EME\w*|EMERALD|E(?=\d))/],
    ['DIAMOND', /^(DIA\w*|D(?=\d))/], ['GRANDMASTER', /^(GRAND ?MA\w*|GM)/], ['MASTER', /^(MAITRE|MASTER|M(?=$|\s))/],
    ['CHALLENGER', /^(CHALL\w*|C(?=$|\s))/],
  ];
  for (const [tier, re] of names) {
    const m = s.match(re);
    if (!m) continue;
    if (TIERS.indexOf(tier) >= 7) return { tier, division: null };
    const n = Number(s.slice(m[0].length).trim().match(/^[1-4]/)?.[0]);
    if (!n) return null;
    return { tier, division: DIVS[4 - n] };
  }
  return null;
}

/** Clé de token CSS de couleur de rang (--rank-xxx). */
function rankColorKey(tier) {
  const t = TIERS.indexOf(tier);
  return ['iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'master', 'master', 'master'][t] ?? null;
}

module.exports = { TIERS, DIVS, rankValue, formatRank, parseRank, rankColorKey };
