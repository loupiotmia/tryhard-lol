// Enregistrements vidéo : association fichier ↔ partie (proposée en fin de partie ou par l'heure de création), espace disque, suppression.

const fs = require('node:fs');
const path = require('node:path');

const EXT = new Set(['.mp4', '.mkv', '.mov', '.webm', '.flv']);
const WINDOW_BEFORE = 10 * 60000; // l'enregistrement démarre au plus 10 min avant la partie

function listVideos(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && EXT.has(path.extname(d.name).toLowerCase()))
    .map((d) => {
      const full = path.join(dir, d.name);
      const st = fs.statSync(full);
      // birthtime = début de l'enregistrement ; mtime = fin. Repli sur mtime si birthtime absent.
      return { path: full, name: d.name, size: st.size, startMs: st.birthtimeMs || st.mtimeMs, endMs: st.mtimeMs };
    });
}

/**
 * Associe chaque partie sans vidéo au fichier qui a commencé le plus près avant elle et fini après son début.
 * Un long enregistrement (plusieurs scrims d'affilée) sert à toutes les parties qu'il couvre en entier, chacune avec son décalage.
 * Décalage = début de la partie − début de la vidéo (ajustable à la main ensuite).
 */
function matchVideos(db, dir) {
  const videos = listVideos(dir);
  const used = new Set(db.prepare('SELECT video_path FROM game WHERE video_path IS NOT NULL').all().map((r) => r.video_path));
  const games = db.prepare('SELECT match_id, game_start_ms, duration_s FROM game WHERE video_path IS NULL ORDER BY game_start_ms').all();
  const upd = db.prepare('UPDATE game SET video_path = ?, video_offset_ms = ? WHERE match_id = ?');
  let n = 0;
  for (const g of games) {
    const near = (v) => !used.has(v.path) && v.startMs >= g.game_start_ms - WINDOW_BEFORE;
    const covers = (v) => v.endMs >= g.game_start_ms + g.duration_s * 1000;
    const cands = videos.filter((v) => v.startMs <= g.game_start_ms + 60000 && v.endMs >= g.game_start_ms && (near(v) || covers(v)));
    if (!cands.length) continue;
    const v = cands.sort((a, b) => Math.abs(a.startMs - g.game_start_ms) - Math.abs(b.startMs - g.game_start_ms))[0];
    upd.run(v.path, Math.round(g.game_start_ms - v.startMs), g.match_id);
    used.add(v.path);
    n++;
  }
  return n;
}

/** Fichier vidéo → infos (null s'il n'existe plus). */
function videoInfo(full) {
  try {
    const st = fs.statSync(full);
    return { path: full, name: path.basename(full), size: st.size, startMs: st.birthtimeMs || st.mtimeMs, endMs: st.mtimeMs };
  } catch { return null; }
}

/**
 * Vidéos à supprimer : gardées `days` jours après la partie, ×1,5 si la partie a au moins une erreur.
 * Les fichiers du dossier non reliés à une partie comptent à partir de leur fin d'enregistrement.
 * La suppression reste confirmée par l'utilisateur.
 */
function cleanupCandidates(db, dir, days = 7, now = Date.now()) {
  const linked = db.prepare(`SELECT g.video_path, g.game_start_ms + g.duration_s * 1000 AS end_ms,
    EXISTS (SELECT 1 FROM game_error e WHERE e.match_id = g.match_id) AS has_error FROM game g WHERE g.video_path IS NOT NULL`).all();
  const all = new Map(listVideos(dir).map((v) => [v.path, { ...v, refMs: v.endMs, keepDays: days }]));
  for (const l of linked) {
    const v = all.get(l.video_path) ?? videoInfo(l.video_path);
    // Vidéo partagée par plusieurs parties : gardée d'après la dernière, et plus longtemps si l'une a une erreur.
    const prev = all.get(v?.path);
    if (v) all.set(v.path, { ...v, refMs: Math.max(l.end_ms, prev?.linked ? prev.refMs : 0), keepDays: l.has_error || prev?.keepDays > days ? days * 1.5 : days, linked: true });
  }
  const videos = [...all.values()];
  return {
    totalBytes: videos.reduce((a, v) => a + v.size, 0),
    count: videos.length,
    candidates: videos.filter((v) => v.refMs < now - v.keepDays * 86400000),
  };
}

/** Vidéo que l'app a le droit de lire ou de supprimer : dans le dossier choisi, ou reliée à une partie. */
function isKnownVideo(db, p) {
  const full = path.resolve(String(p));
  const dir = db.prepare("SELECT value FROM settings WHERE key = 'video_folder'").get();
  if (dir && path.dirname(full) === path.resolve(JSON.parse(dir.value))) return true;
  return !!db.prepare('SELECT 1 FROM game WHERE video_path = ?').get(full);
}

const MIME = { '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime', '.webm': 'video/webm', '.flv': 'video/x-flv' };

/**
 * Réponse HTTP pour un fichier vidéo, avec prise en charge de l'en-tête Range (réponse 206).
 * Sans Range, le lecteur ne peut pas se déplacer dans la vidéo : net.fetch(file://) ignore cet en-tête.
 */
function fileResponse(file, range) {
  let size;
  try { size = fs.statSync(file).size; } catch { return new Response('', { status: 404 }); }
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const { Readable } = require('node:stream');
  const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  if (!m || (!m[1] && !m[2])) {
    return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  }
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])); // bytes=-N : les N derniers octets
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
    status: 206,
    headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' },
  });
}

module.exports = { fileResponse, isKnownVideo, listVideos, videoInfo, matchVideos, cleanupCandidates };
