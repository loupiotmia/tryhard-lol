// Point d'entrée Electron : base locale, fenêtre, synchro Riot périodique, client LoL, sauvegardes.

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, protocol, net, nativeTheme } = require('electron');
const { openDb, createRepo, getSetting, setSetting } = require('./db');
const { createServices } = require('./services');
const { createRiotQueue, KeyRejectedError } = require('./core/queue');
const { createRiotApi, syncAll, syncRef, syncSeason, rederiveAll, deriveAndStore, STATS_VERSION } = require('./riot/sync');
const { importCustoms } = require('./customs');
const { readKey } = require('./riot/key');
const { createLcu } = require('./lcu');
const { createDdragon } = require('./ddragon');
const { matchVideos, isKnownVideo, fileResponse } = require('./video');
const { createClipper } = require('./clips');
const { scrimFromEog } = require('./scrims');
const { registerIpc } = require('./ipc');
const { createCompressor } = require('./compress');
const { formatRank } = require('./core/rank');
const { isoDate } = require('./core/time');

if (!app.requestSingleInstanceLock()) app.quit();

protocol.registerSchemesAsPrivileged([{ scheme: 'media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);

const userData = app.getPath('userData');
const DB_FILE = path.join(userData, 'tryhard.db');
let win = null;
let db;

const send = (channel, data) => win && !win.isDestroyed() && win.webContents.send(channel, data);

/** Import en attente (préparé par data:import) : remplace la base avant de l'ouvrir. */
function applyPendingImport() {
  const pending = path.join(userData, 'import-pending.db');
  if (!fs.existsSync(pending)) return;
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(DB_FILE + ext, { force: true });
  fs.renameSync(pending, DB_FILE);
}

/** Copie datée de la base ; on garde les `backup_keep` plus récentes. */
async function backupNow(tag = '') {
  const dir = path.join(userData, 'sauvegardes');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `tryhard-${isoDate(Date.now())}${tag ? '-' + tag : ''}.db`);
  await db.backup(file);
  const keep = getSetting(db, 'backup_keep', 14);
  const all = fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse();
  for (const f of all.slice(keep)) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}

/** Rend un SVG en PNG dans une fenêtre cachée (graphiques de l'export Excel). */
async function renderPng(svg, width, height) {
  const w = new BrowserWindow({ show: false, width, height, webPreferences: { offscreen: true, sandbox: true } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<html><body style="margin:0">${svg}</body></html>`));
    return (await w.webContents.capturePage({ x: 0, y: 0, width, height })).toPNG();
  } finally {
    w.destroy();
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1000, minHeight: 640,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0c0d0f' : '#fafafa',
    title: 'tryhard.app',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Liens externes : navigateur du système, jamais dans l'app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) require('electron').shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });
  win.loadFile(path.join(__dirname, '../../dist/index.html'));
}

// Choix de la piste audio dans le lecteur (vidéos OBS à plusieurs pistes).
app.commandLine.appendSwitch('enable-blink-features', 'AudioVideoTracks');

app.whenReady().then(async () => {
  applyPendingImport();
  db = openDb(DB_FILE);
  if (getSetting(db, 'stats_version', 1) !== STATS_VERSION) { rederiveAll(db); setSetting(db, 'stats_version', STATS_VERSION); }
  const repo = createRepo(db);
  const sv = createServices(db);
  const ddragon = createDdragon(path.join(userData, 'ddragon'));
  const lcu = createLcu(() => getSetting(db, 'lol_install_dir', null));

  // media://video/<chemin encodé> : vidéos du dossier surveillé ; media://map : mini-carte en cache.
  protocol.handle('media', async (req) => {
    const u = new URL(req.url);
    if (u.host === 'map') {
      const f = await ddragon.mapImage();
      return f ? net.fetch(pathToFileURL(f).toString()) : new Response('', { status: 404 });
    }
    if (u.host === 'dd') {
      const [, kind, id] = u.pathname.split('/');
      const f = await ddragon.icon(kind, id);
      return f ? net.fetch(pathToFileURL(f).toString()) : new Response('', { status: 404 });
    }
    if (u.host === 'clip') {
      const f = decodeURIComponent(u.pathname.slice(1));
      if (!/^\d+_\d+\.mp4$/.test(f)) return new Response('', { status: 403 });
      return fileResponse(path.join(userData, 'clips', f), req.headers.get('range'));
    }
    if (u.host === 'video') {
      const p = path.resolve(decodeURIComponent(u.pathname.slice(1)));
      if (!isKnownVideo(db, p)) return new Response('', { status: 403 });
      return fileResponse(p, req.headers.get('range'));
    }
    return new Response('', { status: 404 });
  });

  // ---- Riot : file unique, statut de clé, synchro sans chevauchement
  let keyState = readKey() ? 'ok' : 'absente';
  const queue = createRiotQueue({ getKey: readKey, onStop: (s) => { keyState = s === 'absente' ? 'absente' : 'refusee'; send('key:status', riot.keyStatus()); } });
  let api = createRiotApi(queue, db.prepare('SELECT region FROM profile WHERE id = 1').get()?.region);
  let syncing = null;
  const riot = {
    /** Serveur changé dans le profil : les prochaines requêtes partent au bon endroit. */
    regionChanged() { api = createRiotApi(queue, db.prepare('SELECT region FROM profile WHERE id = 1').get()?.region); },
    keyStatus() {
      const meta = getSetting(db, 'key_meta', null);
      const expiresAt = meta?.kind === 'dev' ? meta.entered_at + 24 * 3600000 : null;
      const state = !readKey() ? 'absente' : expiresAt && expiresAt < Date.now() ? 'expiree' : keyState;
      return { state, kind: meta?.kind ?? null, enteredAt: meta?.entered_at ?? null, expiresAt };
    },
    resume() { keyState = 'ok'; queue.resume(); },
    sync() {
      if (syncing) return syncing;
      syncing = (async () => {
        // Scrims (parties personnalisées) : depuis le client, avant la synchro Riot pour ne pas dépendre de la clé API.
        const puuid = db.prepare('SELECT puuid FROM profile WHERE id = 1').get()?.puuid;
        const customs = puuid ? await importCustoms({ db, lcu, myPuuid: puuid, champs: (await ddragon.champions()).byKey, derive: (id) => deriveAndStore(db, id, puuid) }).catch(() => []) : [];
        const autoDone = db.prepare("UPDATE game SET journal_done = 1 WHERE match_id = ? AND json_extract(stats_json, '$.stomped') = 1");
        for (const id of customs) { sv.assignGame(id); autoDone.run(id); }
        try {
          const r = await syncAll({ db, api, onProgress: (p) => send('sync:progress', p), assignGame: sv.assignGame });
          r.newGames.push(...customs);
          if (getSetting(db, 'video_folder', null)) matchVideos(db, getSetting(db, 'video_folder'));
          // Nouvelles parties classées stomp (fiche faite d'office) : annoncées dans la notification.
          const stomped = db.prepare('SELECT COUNT(*) n FROM game WHERE journal_done = 1 AND remake = 0 AND match_id IN (SELECT value FROM json_each(?))').get(JSON.stringify(r.newGames)).n;
          send('sync:done', { ok: true, newGames: r.newGames.length, stomped });
          return { ok: true, newGames: r.newGames.length };
        } catch (e) {
          const message = e instanceof KeyRejectedError
            ? (readKey() ? 'Clé API expirée ou refusée. Génère une nouvelle clé dans les réglages.' : 'Aucune clé API. Ajoute ta clé dans les réglages.')
            : e.message;
          send('sync:done', { ok: false, message, newGames: customs.length });
          return { ok: false, message };
        } finally {
          syncing = null;
        }
      })();
      return syncing;
    },
    /** Toute la saison classée (CV) : synchro normale d'abord, puis les parties plus anciennes de la saison. */
    async syncSeason() {
      try {
        await this.sync();
        return { ok: true, added: await syncSeason({ db, api, since: sv.seasonStart(), onProgress: (p) => send('sync:progress', p) }) };
      } finally {
        send('sync:progress', null);
      }
    },
    /** Parties récentes d'un joueur de référence. */
    async syncRef(id) {
      try {
        return { ok: true, kept: await syncRef({ db, api, refId: id, onProgress: (p) => send('sync:progress', p) }) };
      } finally {
        send('sync:progress', null);
      }
    },
    /** Rang et champions les plus joués d'un joueur suivi (structure ou équipe adverse). */
    async refreshPlayer(id) {
      const p = db.prepare('SELECT * FROM tracked_player WHERE id = ?').get(id);
      if (!p) return null;
      const [gameName, tagLine = db.prepare('SELECT region FROM profile WHERE id = 1').get()?.region ?? 'EUW'] = p.riot_id.split('#');
      const puuid = p.puuid ?? (await api.account(gameName, tagLine)).puuid;
      const entries = await api.league(puuid);
      const solo = entries.find((e) => e.queueType === 'RANKED_SOLO_5x5');
      const masteries = await api.masteries(puuid);
      const names = (await ddragon.champions()).byKey;
      db.prepare('UPDATE tracked_player SET puuid = ?, rank_text = ?, top_champions = ?, updated_at = ? WHERE id = ?').run(
        puuid, solo ? `${formatRank(solo.tier, solo.rank)} ${solo.leaguePoints} LP` : 'NON CLASSÉ',
        masteries.map((m) => names[m.championId]?.name ?? m.championId).join(', '), Date.now(), id);
      return db.prepare('SELECT * FROM tracked_player WHERE id = ?').get(id);
    },
  };

  // Compression des vidéos OBS en arrière-plan, jamais pendant une partie.
  // Copies compressées dans le dossier de l'app (userData/videos).
  const videosDir = path.join(userData, 'videos');
  // x265 et pistes audio vides retirées : seulement pour les enregistrements créés après la première ouverture de cette version.
  if (getSetting(db, 'x265_since', null) == null) setSetting(db, 'x265_since', Date.now());
  const compressor = createCompressor({ db, onEvent: (j) => send('video:job', j), outDir: videosDir, x265Since: getSetting(db, 'x265_since', null), deleteOriginal: () => getSetting(db, 'video_delete_original', false) === true });
  const clipper = createClipper({ db, dir: path.join(userData, 'clips') });
  setInterval(() => { compressor.enqueueLinked(); compressor.tick().catch(() => {}); clipper.tick().catch(() => {}); }, 10000);

  registerIpc({ db, repo, sv, riot, lcu, ddragon, compressor, clipper, win: () => win, renderPng, backupNow, userData });
  createWindow();

  // Sauvegarde du jour au lancement (une seule par jour suffit).
  const today = path.join(userData, 'sauvegardes', `tryhard-${isoDate(Date.now())}.db`);
  if (!fs.existsSync(today)) backupNow().catch(() => {});

  // Synchro au lancement puis toutes les N minutes tant que l'app est ouverte.
  const tick = () => { if (db.prepare('SELECT game_name FROM profile WHERE id = 1').get()?.game_name && readKey()) riot.sync(); };
  // Session oubliée : fermée 45 min après la fin de sa dernière partie (ou son début si aucune partie).
  setInterval(() => {
    const open = db.prepare('SELECT id, started_at FROM play_session WHERE ended_at IS NULL').get();
    if (!open) return;
    const last = db.prepare('SELECT MAX(game_start_ms + duration_s * 1000) t FROM game WHERE session_id = ?').get(open.id).t;
    const end = Math.max(open.started_at, last ?? 0);
    if (Date.now() - end > 45 * 60000) db.prepare('UPDATE play_session SET ended_at = ? WHERE id = ?').run(end, open.id);
  }, 60000);
  win.webContents.once('did-finish-load', tick);
  setInterval(tick, getSetting(db, 'sync_interval_min', 5) * 60000);

  // Sélection des champions : on prévient l'interface quand le champion ou l'adversaire change.
  let lastSel = '';
  let lastPhase = null;
  let custom = false;
  // Fin de partie : synchro rapide (bilan de fin de partie) ; partie personnalisée = scrim importé.
  async function onPhase(phase) {
    if (phase === 'InProgress') custom = !!(await lcu.session())?.gameData?.isCustomGame;
    if (phase !== 'EndOfGame') return;
    if (!custom) { setTimeout(() => riot.sync(), 90000); return; }
    setTimeout(() => riot.sync(), 60000); // l'historique du client (partie complète + timeline) arrive un peu après l'écran de fin
    const row = scrimFromEog(await lcu.endOfGame(), (await ddragon.champions()).byKey);
    if (!row) return;
    const r = db.prepare('INSERT OR IGNORE INTO scrim (at, opponent, draft, result, notes, lcu_game_id) VALUES (@at, @opponent, @draft, @result, @notes, @lcu_game_id)').run(row);
    if (r.changes) send('scrim:imported', { id: Number(r.lastInsertRowid) });
  }
  setInterval(async () => {
    const st = await lcu.status().catch(() => null);
    if ((st?.phase ?? null) !== lastPhase) { lastPhase = st?.phase ?? null; onPhase(lastPhase).catch(() => {}); }
    if (st?.phase !== 'ChampSelect') { if (lastSel) { lastSel = ''; send('champselect', null); } return; }
    const cs = await lcu.champSelect().catch(() => null);
    if (!cs) return;
    const names = (await ddragon.champions()).byKey;
    const data = {
      myChampion: names[cs.myChampionId]?.id ?? null,
      enemies: cs.enemies.map((e) => ({ champion: names[e.championId]?.id ?? String(e.championId), smite: e.spells.includes(11) })),
    };
    const key = JSON.stringify(data);
    if (key === lastSel) return;
    if (!lastSel && !win.isFocused()) win.flashFrame(true); // début de sélection : signal discret, sans voler le focus
    lastSel = key;
    send('champselect', data);
  }, 3000);

  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
});

app.on('window-all-closed', () => {
  db?.close();
  app.quit();
});
