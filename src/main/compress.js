// Compression des enregistrements OBS pour la review : 720p 30 i/s H.264, toutes les pistes audio gardées (AAC).
// Une vidéo à la fois, priorité basse, jamais pendant une partie. L'original n'est supprimé que si le réglage le demande, et après vérification
// de la copie (code de sortie 0 et même durée à 2 s près).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

// Ordre de préférence : encodeurs matériels (rapides, CPU libre), puis logiciel.
const ENCODERS = {
  h264_nvenc: ['-preset', 'p5', '-rc', 'vbr', '-cq', '28', '-b:v', '0'],
  h264_amf: ['-quality', 'balanced', '-rc', 'cqp', '-qp_i', '24', '-qp_p', '27'],
  h264_qsv: ['-preset', 'medium', '-global_quality', '27'],
  libx264: ['-preset', 'veryfast', '-crf', '25'],
};
const REVIEW_SUFFIX = '.review.mp4';

const ffmpegPath = () => require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');

const run = (args) => new Promise((resolve) => execFile(ffmpegPath(), args, { windowsHide: true }, (err, _out, stderr) => resolve({ ok: !err, stderr: String(stderr) })));

/** Durée en s lue dans la sortie de ffmpeg (« Duration: 00:31:12.45 »), ou null. */
function parseDuration(text) {
  const m = String(text).match(/Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

async function probeDuration(file) {
  return parseDuration((await run(['-hide_banner', '-i', file])).stderr);
}

let encoder = null;
/** Premier encodeur qui marche vraiment sur cette machine (un encodeur listé peut échouer sans la bonne carte). */
async function pickEncoder() {
  if (encoder) return encoder;
  for (const e of Object.keys(ENCODERS)) {
    if ((await run(['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=s=640x360:d=0.2', '-c:v', e, '-f', 'null', '-'])).ok) return (encoder = e);
  }
  throw new Error('Aucun encodeur vidéo disponible');
}

// Encodage des enregistrements faits après le passage à x265 (réglage `x265_since`) : processeur, ~45 % plus léger
// que H.264 matériel à qualité égale (mesuré : 564 contre 1 016 Mo/h de vidéo, VMAF 92,9 contre 91,5). ~3× le temps réel.
const X265 = ['-preset', 'medium', '-crf', '26', '-tag:v', 'hvc1', '-x265-params', 'log-level=error'];

/** audio : indices des pistes à garder (null = toutes, dans l'ordre d'OBS). */
function compressArgs(src, out, enc, audio = null) {
  return ['-hide_banner', '-y', '-i', src,
    '-map', '0:v:0', ...(audio ? audio.flatMap((i) => ['-map', `0:a:${i}`]) : ['-map', '0:a?']),
    '-vf', 'scale=-2:720:flags=bicubic,fps=30', '-pix_fmt', 'yuv420p',
    '-c:v', enc, ...(enc === 'libx265' ? X265 : ENCODERS[enc]),
    '-c:a', 'aac', '-b:a', '128k',
    '-map_metadata', '0', '-movflags', '+faststart', '-f', 'mp4', out];
}

/** Niveau max (dB) de chaque piste audio, en une passe (décodage audio seul, rapide). Piste vide : silence numérique (≤ −90 dB). */
async function audioLevels(file, count) {
  if (!count) return [];
  const args = ['-hide_banner', '-nostats', '-i', file];
  for (let i = 0; i < count; i++) args.push('-map', `0:a:${i}`, '-af', 'volumedetect', '-f', 'null', '-');
  const { stderr } = await run(args);
  return [...stderr.matchAll(/max_volume: (-?[\d.]+|-inf) dB/g)].map((m) => (m[1] === '-inf' ? -Infinity : Number(m[1])));
}

/** Pistes à garder : toutes sauf les vides ; au moins une. null si la mesure a échoué (on garde tout). */
function keptTracks(levels, count) {
  if (!count) return [];
  if (levels.length !== count) return null;
  const keep = levels.map((v, i) => (v > -90 ? i : null)).filter((i) => i != null);
  return keep.length ? keep : [0];
}

/** LoL en cours de partie ? (processus du jeu, pas le client) */
function gameRunning() {
  return new Promise((resolve) => execFile('tasklist', ['/FI', 'IMAGENAME eq League of Legends.exe', '/NH'], { windowsHide: true },
    (err, out) => resolve(!err && /League of Legends\.exe/i.test(out))));
}

/** Chemin de la copie compressée : dans outDir (dossier de l'app) s'il est donné, sinon à côté de l'original. */
function reviewPath(src, outDir = null) {
  const base = src.replace(/\.[^.\\/]+$/, '') + REVIEW_SUFFIX;
  return outDir ? path.join(outDir, path.basename(base)) : base;
}

/**
 * File de compression persistée en base. onEvent(job) à chaque changement (progression en %).
 * x265Since (epoch ms) : les enregistrements créés après passent en x265 sans les pistes audio vides ; les autres gardent H.264.
 * deleteOriginal() : réglage lu à la fin de chaque compression ; sinon l'original reste à sa place.
 * Limite : si une partie démarre pendant une compression, elle est arrêtée et reprise de zéro plus tard.
 */
function createCompressor({ db, onEvent = () => {}, isGameRunning = gameRunning, now = Date.now, outDir = null, x265Since = null, deleteOriginal = () => false }) {
  let current = null; // { job, child }

  // Au lancement : une compression interrompue (app fermée) repart en attente.
  db.prepare("UPDATE video_job SET status = 'attente' WHERE status = 'en_cours'").run();

  function enqueue(matchId, src) {
    if (!src || src.endsWith(REVIEW_SUFFIX)) return null;
    db.prepare("INSERT INTO video_job (match_id, src_path, created_at) VALUES (?, ?, ?) ON CONFLICT(src_path) DO UPDATE SET status = 'attente', error = NULL WHERE status = 'echec'")
      .run(matchId, src, now());
    tick();
    return true;
  }

  async function process(job) {
    const out = reviewPath(job.src_path, outDir);
    if (outDir) fs.mkdirSync(outDir, { recursive: true });
    const part = `${out}.part`;
    const srcDuration = await probeDuration(job.src_path);
    if (!srcDuration) throw new Error('Fichier illisible ou introuvable');
    const created = fs.statSync(job.src_path).birthtimeMs;
    const modern = x265Since != null && created >= x265Since;
    const enc = modern ? 'libx265' : await pickEncoder();
    let audio = null;
    if (modern) {
      const count = ((await run(['-hide_banner', '-i', job.src_path])).stderr.match(/Stream #0:\d+.*Audio:/g) ?? []).length;
      audio = keptTracks(await audioLevels(job.src_path, count), count);
    }
    await new Promise((resolve, reject) => {
      const child = spawn(ffmpegPath(), compressArgs(job.src_path, part, enc, audio), { windowsHide: true });
      current.child = child;
      try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch { /* priorité non modifiable : on continue */ }
      let tail = '';
      child.stderr.on('data', (d) => {
        tail = (tail + d).slice(-4000);
        const m = String(d).match(/time=(\d+):(\d\d):(\d\d(?:\.\d+)?)/);
        if (m) onEvent({ ...job, status: 'en_cours', progress: Math.min(1, (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / srcDuration) });
      });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(current?.stopped ? 'arrêtée' : `ffmpeg ${code} : ${tail.trim().split('\n').at(-1)}`))));
    });
    const outDuration = await probeDuration(part);
    if (!outDuration || Math.abs(outDuration - srcDuration) > 2) throw new Error('Copie incomplète : original gardé');
    fs.renameSync(part, out);
    const srcBytes = fs.statSync(job.src_path).size;
    const outBytes = fs.statSync(out).size;
    db.transaction(() => {
      // Même horloge que l'original : le décalage vidéo ↔ partie reste valable.
      db.prepare('UPDATE game SET video_path = ? WHERE video_path = ?').run(out, job.src_path);
      db.prepare("UPDATE video_job SET status = 'fait', src_bytes = ?, out_bytes = ?, done_at = ?, error = NULL WHERE id = ?").run(srcBytes, outBytes, now(), job.id);
    })();
    if (!deleteOriginal()) return;
    try { fs.unlinkSync(job.src_path); } catch (e) {
      // Fichier ouvert ailleurs (lecteur, OBS) : la copie est bonne, on signale l'original à supprimer à la main.
      db.prepare('UPDATE video_job SET error = ? WHERE id = ?').run(`Original pas supprimé (${e.code}) : ${job.src_path}`, job.id);
    }
  }

  /** Lance la prochaine compression si possible ; renvoie la promesse de celle en cours. */
  async function tick() {
    if (current) {
      if (await isGameRunning() && current) { current.stopped = true; current.child?.kill(); }
      return current?.done;
    }
    // Fichier modifié il y a moins de 2 min : encore en cours d'enregistrement (session de scrims), on attend la fin.
    const writing = (p) => { try { return fs.statSync(p).mtimeMs > now() - 120000; } catch { return false; } };
    const job = db.prepare("SELECT * FROM video_job WHERE status = 'attente' ORDER BY created_at").all().find((j) => !writing(j.src_path));
    if (!job || await isGameRunning()) return;
    if (current) return current.done;
    current = { job };
    current.done = runJob(job);
    return current.done;
  }

  async function runJob(job) {
    db.prepare("UPDATE video_job SET status = 'en_cours' WHERE id = ?").run(job.id);
    onEvent({ ...job, status: 'en_cours', progress: 0 });
    try {
      await process(job);
      onEvent({ ...job, status: 'fait' });
    } catch (e) {
      const stopped = current.stopped;
      fs.rmSync(`${reviewPath(job.src_path, outDir)}.part`, { force: true });
      db.prepare('UPDATE video_job SET status = ?, error = ? WHERE id = ?').run(stopped ? 'attente' : 'echec', stopped ? null : e.message, job.id);
      onEvent({ ...job, status: stopped ? 'attente' : 'echec', error: e.message });
    } finally {
      current = null;
    }
  }

  /** Met en file toute vidéo reliée pas encore compressée (liaison manuelle, par l'heure, ou ancienne). */
  function enqueueLinked() {
    db.prepare(`INSERT OR IGNORE INTO video_job (match_id, src_path, created_at)
      SELECT match_id, video_path, ? FROM game WHERE video_path IS NOT NULL AND video_path NOT LIKE '%${REVIEW_SUFFIX}'`).run(now());
  }

  return { enqueue, enqueueLinked, tick, list: () => db.prepare('SELECT * FROM video_job ORDER BY created_at DESC').all(), progress: () => current?.job ?? null };
}

module.exports = { keptTracks, audioLevels, createCompressor, reviewPath, compressArgs, parseDuration, REVIEW_SUFFIX, ENCODERS, gameRunning, ffmpegPath };
