// Extraits vidéo par erreur : 20 s avant → 10 s après, coupés sans réencodage dans la vidéo compressée.
// Gardés dans userData/clips, même après la suppression de la vidéo complète. Nom : <id erreur>_<t_ms>.mp4.

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { REVIEW_SUFFIX, gameRunning, ffmpegPath } = require('./compress');

const BEFORE = 20000;
const LENGTH = 30000;
const NAME = /^(\d+)_(\d+)\.mp4$/;

function clipArgs(src, startS, out) {
  // -ss avant -i : saut rapide à l'image clé précédente (l'extrait peut commencer quelques secondes plus tôt).
  return ['-hide_banner', '-y', '-ss', String(startS), '-i', src, '-t', String(LENGTH / 1000), '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-avoid_negative_ts', 'make_zero', '-f', 'mp4', out];
}

const FONT = 'C:/Windows/Fonts/arialbd.ttf';
const ff = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:'); // chemin dans un filtre ffmpeg (C\:/...)

/**
 * Texte incrusté : libellé de l'erreur, puis temps de jeu qui défile (gameStartS = temps de jeu à la 1re image), ou fixe si null.
 * Écrit dans un fichier (textfile) pour éviter l'échappement des filtres ; seul « : » est échappé dans l'expansion %{}.
 */
function overlayText(label, gameStartS, fixedMs) {
  const clean = String(label).replace(/[%\\{}]/g, ' ');
  if (gameStartS == null) {
    const s = Math.round(fixedMs / 1000);
    return `${clean} · ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }
  return `${clean} · %{pts:gmtime:${Math.max(0, Math.round(gameStartS))}:%M\\:%S}`;
}

/** Export partageable : réencodé (H.264, lisible partout), texte en haut à gauche, première piste audio seulement (son du jeu). */
function exportArgs(src, startS, durS, textFile, out) {
  const draw = "drawtext=fontfile='" + ff(FONT) + "':textfile='" + ff(textFile) + "':x=16:y=16:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=8";
  return ['-hide_banner', '-y', '-ss', String(startS), '-i', src, '-t', String(durS), '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', draw, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-maxrate', '2200k', '-bufsize', '4400k', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4', out];
}

function createClipper({ db, dir, isGameRunning = gameRunning }) {
  let busy = false;
  const failed = new Set(); // pas de nouvel essai avant le prochain lancement
  const file = (e) => `${e.id}_${e.t_ms}.mp4`;

  function errors() {
    return db.prepare(`SELECT e.id, e.t_ms, e.match_id, e.comment, e.severity, t.label AS type_label, t.id AS type_id, g.video_path, g.video_offset_ms, g.champion, g.opp_champion, g.game_start_ms
      FROM game_error e JOIN error_type t ON t.id = e.error_type_id JOIN game g ON g.match_id = e.match_id WHERE e.t_ms IS NOT NULL`).all();
  }

  /** Extraits existants (avec leur erreur), du plus récent au plus ancien. */
  function list() {
    const have = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);
    return errors().filter((e) => have.has(file(e))).map(({ video_path, ...e }) => ({ ...e, file: file(e) })).sort((a, b) => b.game_start_ms - a.game_start_ms);
  }

  /** Coupe un extrait manquant (un par appel) et supprime ceux dont l'erreur a disparu ou changé de moment. */
  async function tick() {
    if (busy || await isGameRunning()) return null;
    busy = true;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const all = errors();
      const wanted = new Set(all.map(file));
      for (const f of fs.readdirSync(dir)) if (NAME.test(f) && !wanted.has(f)) fs.rmSync(path.join(dir, f), { force: true });
      const todo = all.find((e) => e.video_path?.endsWith(REVIEW_SUFFIX) && fs.existsSync(e.video_path) && !failed.has(file(e)) && !fs.existsSync(path.join(dir, file(e))));
      if (!todo) return null;
      const out = path.join(dir, file(todo));
      const part = `${out}.part`;
      const startS = Math.max(0, ((todo.video_offset_ms ?? 0) + todo.t_ms - BEFORE) / 1000);
      const ok = await new Promise((resolve) => execFile(ffmpegPath(), clipArgs(todo.video_path, startS, part), { windowsHide: true }, (err) => resolve(!err)));
      if (ok && fs.existsSync(part) && fs.statSync(part).size > 0) fs.renameSync(part, out);
      else { fs.rmSync(part, { force: true }); failed.add(file(todo)); }
      return ok ? out : null;
    } finally {
      busy = false;
    }
  }

  /** Exporte l'extrait d'une erreur vers out : depuis la vidéo (temps de jeu qui défile) ou, si elle a été supprimée, depuis l'extrait gardé. */
  async function exportTo(errorId, out) {
    const e = errors().find((x) => x.id === Number(errorId));
    if (!e) throw new Error('Erreur introuvable ou sans moment');
    const label = e.type_label + (e.comment ? ' — ' + e.comment.slice(0, 60) : '');
    let src = e.video_path;
    let startS = Math.max(0, ((e.video_offset_ms ?? 0) + e.t_ms - BEFORE) / 1000);
    let text = overlayText(label, startS - (e.video_offset_ms ?? 0) / 1000); // temps de jeu à la 1re image
    if (!src || !fs.existsSync(src)) {
      src = path.join(dir, file(e));
      if (!fs.existsSync(src)) throw new Error('Ni vidéo ni extrait pour cette erreur');
      startS = 0;
      text = overlayText(label, null, e.t_ms);
    }
    return encode(src, startS, LENGTH / 1000, text, out);
  }

  /**
   * Moment choisi pour le CV : { matchId, t (ms de jeu), label, before = 10 s, length = 30 s }, depuis la vidéo de la partie.
   * Débit plafonné : < 10 Mo pour 30 s, la limite d'envoi de Discord, où la vidéo s'affiche alors directement dans le message.
   */
  async function exportMoment({ matchId, t, label, before = 10000, length = LENGTH }, out) {
    const g = db.prepare('SELECT video_path, video_offset_ms FROM game WHERE match_id = ?').get(matchId);
    if (!g?.video_path || !fs.existsSync(g.video_path)) throw new Error('Vidéo de la partie introuvable (supprimée ?)');
    const startS = Math.max(0, ((g.video_offset_ms ?? 0) + t - before) / 1000);
    return encode(g.video_path, startS, length / 1000, overlayText(label, startS - (g.video_offset_ms ?? 0) / 1000), out);
  }

  async function encode(src, startS, durS, text, out) {
    const textFile = path.join(require('node:os').tmpdir(), `tryhard-clip-${process.pid}-${Date.now()}.txt`);
    fs.writeFileSync(textFile, text);
    try {
      await new Promise((resolve, reject) => execFile(ffmpegPath(), exportArgs(src, startS, durS, textFile, out), { windowsHide: true },
        (err, _o, stderr) => (err ? reject(new Error('Export impossible : ' + String(stderr).trim().split('\n').at(-1))) : resolve())));
    } finally {
      fs.rmSync(textFile, { force: true });
    }
    return out;
  }

  return { list, tick, exportTo, exportMoment, dir, isClipName: (f) => NAME.test(f) };
}

module.exports = { createClipper, clipArgs, exportArgs, overlayText };
