// Dates : semaines commençant le lundi, en heure locale. Moments de partie en ms.

const pad = (n) => String(n).padStart(2, '0');

function isoDate(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

/** Lundi 00:00 local de la semaine contenant d, en 'YYYY-MM-DD'. */
function weekStart(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return isoDate(x);
}

/** Début d'un créneau : semaine 'YYYY-MM-DD', jour 0 = lundi, minute du jour. */
function slotStartMs(week, weekday, startMin) {
  const [y, m, d] = week.split('-').map(Number);
  return new Date(y, m - 1, d + weekday, 0, startMin).getTime();
}

function mmss(ms) {
  if (ms == null) return '—';
  const s = Math.floor(ms / 1000);
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

/** « 12:34 » ou « 1234 » → ms ; null si illisible. */
function parseMmss(text) {
  const m = String(text ?? '').trim().match(/^(\d{1,3})[:'.h ]?(\d{2})$/);
  return m && Number(m[2]) < 60 ? (Number(m[1]) * 60 + Number(m[2])) * 1000 : null;
}

const LATE_MS = 28 * 60000;
/**
 * Phase de jeu d'un moment. L'early finit 1 min après la première tourelle détruite de la partie
 * (repli : 14 min si inconnue), le late commence à 28 min.
 */
function gamePhase(tMs, firstTowerMs = null) {
  const earlyEnd = Math.min(firstTowerMs != null ? firstTowerMs + 60000 : 14 * 60000, LATE_MS);
  return tMs < earlyEnd ? 'early' : tMs < LATE_MS ? 'mid' : 'late';
}

module.exports = { isoDate, weekStart, slotStartMs, mmss, parseMmss, gamePhase };
