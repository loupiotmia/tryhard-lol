// Canaux IPC : un ipcMain.handle par opération. Tout argument venant du renderer est vérifié ici.

const fs = require('node:fs');
const path = require('node:path');
const { ipcMain, dialog, shell, app } = require('electron');
const { getSetting, setSetting } = require('./db');
const { REGIONS } = require('./riot/sync');
const { readKey, saveKey, clearKey } = require('./riot/key');
const { DEFAULTS, applyOnboarding } = require('./defaults');
const { buildWorkbook } = require('./excel');
const { matchVideos, cleanupCandidates, listVideos, videoInfo, isKnownVideo } = require('./video');
const { rederiveAll } = require('./riot/sync');
const { parseRank, formatRank } = require('./core/rank');
const { isoDate } = require('./core/time');

// Réglages modifiables depuis l'interface (clé API exclue : canal dédié).
const SETTINGS = new Set(['theme', 'resolved_threshold', 'stat_queues', 'backfill_count', 'sync_interval_min', 'video_folder', 'lol_install_dir',
  'replay_days', 'full_clear_cs', 'targets', 'ai_questions', 'active_template_id', 'journal_since', 'backup_keep', 'video_cleanup_days', 'onboarding_done',
  'season_start', 'cv_availability', 'cv_layouts', 'cv_clips', 'video_delete_original']);

// Lectures calculées exposées telles quelles.
const SERVICES = new Set(['dashboard', 'journalList', 'gameDetail', 'errorCatalog', 'axesOverview', 'evaluatePhase', 'phaseReview', 'scheduleWeek', 'nextSlot',
  'statsOverview', 'matchupList', 'championStats', 'compare', 'replayQueue', 'mapGame', 'mapDeaths', 'mapPresence', 'mapHeat', 'mapObjectives', 'search',
  'aiExport', 'rankNow', 'lpCurve', 'pendingJournal', 'refCompare', 'seasonOverview', 'cvData', 'weeklyReport']);

function registerIpc(ctx) {
  const { db, repo, sv, riot, lcu, ddragon, compressor, clipper, win, renderPng, backupNow, userData } = ctx;
  const h = (name, fn) => ipcMain.handle(name, (_e, ...args) => fn(...args));
  const str = (v, name) => { if (typeof v !== 'string') throw new Error(`${name} invalide`); return v; };

  // ---- CRUD générique (liste blanche dans db/index.js) + effets liés
  h('crud:list', (t, where, order) => repo.list(str(t, 'table'), where, order));
  h('crud:get', (t, id) => repo.get(str(t, 'table'), id));
  h('crud:insert', (t, row) => {
    const r = repo.insert(str(t, 'table'), row);
    if (t === 'subskill') db.prepare('INSERT INTO subskill_level_log (subskill_id, at, level) VALUES (?, ?, ?)').run(r.id, Date.now(), r.level);
    if (t === 'champion') db.prepare("INSERT INTO pool_change (at, champion, action, to_status) VALUES (?, ?, 'ajout', ?)").run(Date.now(), r.name, r.status);
    return r;
  });
  h('crud:update', (t, id, patch) => {
    const before = repo.get(str(t, 'table'), id);
    const r = repo.update(t, id, patch);
    if (t === 'subskill' && before?.level !== r.level) db.prepare('INSERT INTO subskill_level_log (subskill_id, at, level) VALUES (?, ?, ?)').run(id, Date.now(), r.level);
    return r;
  });
  h('crud:remove', (t, id) => {
    if (t === 'error_type' && db.prepare('SELECT 1 FROM game_error WHERE error_type_id = ?').get(id)) {
      // Un type avec occurrences n'est jamais supprimé, seulement archivé : l'historique garde ses comptes.
      repo.update('error_type', id, { archived: 1 });
      return 'archived';
    }
    if (t === 'champion') {
      const c = repo.get('champion', id);
      if (c) db.prepare("INSERT INTO pool_change (at, champion, action, from_status) VALUES (?, ?, 'retrait', ?)").run(Date.now(), c.name, c.status);
    }
    return repo.remove(t, id);
  });
  h('crud:reorder', (t, ids) => repo.reorder(str(t, 'table'), Array.isArray(ids) ? ids.map(Number) : []));

  h('pool:setStatus', (id, status, reason) => {
    const c = repo.get('champion', id);
    const r = repo.update('champion', id, { status });
    if (c && c.status !== status) db.prepare("INSERT INTO pool_change (at, champion, action, from_status, to_status, reason) VALUES (?, ?, 'statut', ?, ?, ?)").run(Date.now(), c.name, c.status, status, reason ?? null);
    return r;
  });

  // ---- Phases
  h('phase:activate', (id) => {
    db.transaction(() => {
      db.prepare("UPDATE phase SET status = 'a_venir' WHERE status = 'en_cours'").run();
      db.prepare("UPDATE phase SET status = 'en_cours', start_date = COALESCE(start_date, ?) WHERE id = ?").run(isoDate(Date.now()), id);
    })();
    return true;
  });
  /** Clôture : fige le bilan, puis active la phase suivante dans l'ordre. */
  h('phase:close', (id, { worked = '', change = '' } = {}) => {
    db.prepare("UPDATE phase SET end_date = ? WHERE id = ?").run(isoDate(Date.now()), id);
    const review = sv.phaseReview(id);
    db.transaction(() => {
      db.prepare("UPDATE phase SET status = 'terminee', review_worked = ?, review_change = ?, review_json = ? WHERE id = ?").run(worked, change, JSON.stringify(review), id);
      const next = db.prepare("SELECT id FROM phase WHERE status = 'a_venir' ORDER BY sort, id LIMIT 1").get();
      if (next) db.prepare("UPDATE phase SET status = 'en_cours', start_date = ? WHERE id = ?").run(isoDate(Date.now()), next.id);
    })();
    return review;
  });

  // ---- Services calculés
  h('sv', (name, ...args) => {
    if (!SERVICES.has(name)) throw new Error(`Service inconnu : ${name}`);
    return sv[name](...args);
  });

  h('clips:list', () => clipper.list());
  // Clips du CV (réglage cv_clips) : un mp4 par moment dans le dossier choisi, prêts à envoyer sur Discord.
  h('cv:exportClips', async () => {
    const clips = getSetting(db, 'cv_clips', []);
    if (!clips.length) throw new Error('Aucun clip dans le CV : ajoute un moment depuis le lecteur vidéo (bouton « Au CV »).');
    const r = await dialog.showOpenDialog(win(), { title: 'Dossier des clips du CV', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    for (const [i, c] of clips.entries()) await clipper.exportMoment(c, path.join(r.filePaths[0], `clip-${i + 1}.mp4`));
    shell.openPath(r.filePaths[0]);
    return clips.length;
  });
  h('clips:export', async (errorId) => {
    const r = await dialog.showSaveDialog(win(), { title: "Exporter l'extrait", defaultPath: path.join(app.getPath('videos'), `erreur-${Number(errorId)}.mp4`), filters: [{ name: 'Vidéo', extensions: ['mp4'] }] });
    if (r.canceled || !r.filePath) return null;
    await clipper.exportTo(Number(errorId), r.filePath);
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });

  // ---- Erreurs proposées : la décision est gardée pour ne plus la reproposer.
  h('suggestion:decide', (matchId, key, decision) => {
    if (!['accepte', 'rejete'].includes(decision)) throw new Error('Décision invalide');
    db.prepare('INSERT OR REPLACE INTO suggestion_decision (match_id, key, decision, created_at) VALUES (?, ?, ?, ?)').run(str(matchId, 'match'), str(key, 'clé'), decision, Date.now());
    return true;
  });

  // ---- Réglages et profil
  h('settings:get', (key, fallback) => (SETTINGS.has(key) ? getSetting(db, key, fallback) : null));
  h('settings:all', () => Object.fromEntries([...SETTINGS].map((k) => [k, getSetting(db, k)])));
  h('settings:set', (key, value) => {
    if (!SETTINGS.has(key)) throw new Error(`Réglage inconnu : ${key}`);
    return setSetting(db, key, value);
  });
  h('profile:get', () => db.prepare('SELECT * FROM profile WHERE id = 1').get() ?? null);
  h('profile:save', (p) => {
    const cur = db.prepare('SELECT * FROM profile WHERE id = 1').get();
    if (p.region != null && !REGIONS[p.region]) throw new Error('Serveur inconnu');
    const allowed = ['region', 'game_name', 'tag_line', 'role_main', 'role_secondary', 'start_rank', 'peak_rank', 'context'];
    const next = { ...cur, ...Object.fromEntries(allowed.filter((k) => k in p).map((k) => [k, p[k]])) };
    const riotIdChanged = cur && (cur.game_name !== next.game_name || cur.tag_line !== next.tag_line || cur.region !== next.region);
    for (const k of ['start_rank', 'peak_rank']) {
      const r = parseRank(next[k]);
      if (next[k] && r) next[k] = formatRank(r.tier, r.division);
    }
    db.prepare(`INSERT INTO profile (id, region, game_name, tag_line, role_main, role_secondary, start_rank, peak_rank, context, created_at)
      VALUES (1, @region, @game_name, @tag_line, @role_main, @role_secondary, @start_rank, @peak_rank, @context, @created_at)
      ON CONFLICT(id) DO UPDATE SET region = excluded.region, game_name = excluded.game_name, tag_line = excluded.tag_line, role_main = excluded.role_main, role_secondary = excluded.role_secondary,
      start_rank = excluded.start_rank, peak_rank = excluded.peak_rank, context = excluded.context`).run({ region: 'EUW', context: null, role_secondary: null, start_rank: null, peak_rank: null, role_main: null, ...next, created_at: cur?.created_at ?? Date.now() });
    if (riotIdChanged) db.prepare('UPDATE profile SET puuid = NULL WHERE id = 1').run();
    riot.regionChanged();
    return db.prepare('SELECT * FROM profile WHERE id = 1').get();
  });

  h('onboarding:defaults', () => DEFAULTS);
  h('onboarding:apply', (data) => {
    if (!data?.profile?.game_name || !Array.isArray(data.axes) || !Array.isArray(data.champions)) throw new Error('Données de démarrage incomplètes');
    if (!REGIONS[data.profile.region]) throw new Error('Serveur inconnu');
    applyOnboarding(db, data);
    riot.regionChanged();
    return true;
  });

  // ---- Clé API et synchro
  h('key:status', () => riot.keyStatus());
  h('key:set', (key, kind) => {
    saveKey(key);
    setSetting(db, 'key_meta', { entered_at: Date.now(), kind: kind === 'dev' ? 'dev' : 'personnelle' });
    riot.resume();
    return riot.keyStatus();
  });
  h('key:clear', () => { clearKey(); return riot.keyStatus(); });
  h('riot:sync', () => riot.sync());
  h('riot:rederive', () => rederiveAll(db));
  h('riot:syncRef', (id) => riot.syncRef(Number(id)));
  h('riot:syncSeason', () => riot.syncSeason());
  h('riot:refreshPlayer', (id) => riot.refreshPlayer(Number(id)));

  // ---- Sessions de jeu
  h('session:start', (slotId) => {
    db.prepare('UPDATE play_session SET ended_at = ? WHERE ended_at IS NULL').run(Date.now());
    return db.prepare('SELECT * FROM play_session WHERE id = ?').get(db.prepare('INSERT INTO play_session (slot_id, started_at) VALUES (?, ?)').run(slotId ?? null, Date.now()).lastInsertRowid);
  });
  h('session:end', () => db.prepare('UPDATE play_session SET ended_at = ? WHERE ended_at IS NULL').run(Date.now()).changes);

  // ---- Client LoL : replays
  const gameIdOf = (matchId) => Number(String(matchId).split('_')[1]);
  h('lcu:status', () => lcu.status());
  h('replay:download', async (matchId) => {
    const r = await lcu.downloadReplay(gameIdOf(matchId));
    if (r === null) throw new Error('Client LoL introuvable. Lance le client puis réessaie.');
    db.prepare("UPDATE game SET replay_state = 'downloading' WHERE match_id = ?").run(matchId);
    return true;
  });
  h('replay:state', async (matchId) => {
    const st = await lcu.replayState(gameIdOf(matchId));
    if (st) db.prepare('UPDATE game SET replay_state = ? WHERE match_id = ?').run(st, matchId);
    return st;
  });
  h('replay:watch', async (matchId) => {
    const r = await lcu.watchReplay(gameIdOf(matchId));
    if (r === null) throw new Error('Client LoL introuvable. Lance le client puis réessaie.');
    return true;
  });
  h('lcu:patch', () => lcu.patch());

  // ---- Vidéos
  const videoDir = () => getSetting(db, 'video_folder', null);
  h('video:chooseFolder', async () => {
    const r = await dialog.showOpenDialog(win(), { properties: ['openDirectory'], title: 'Dossier des enregistrements' });
    if (r.canceled) return null;
    setSetting(db, 'video_folder', r.filePaths[0]);
    return r.filePaths[0];
  });
  h('video:scan', () => matchVideos(db, videoDir()));
  h('video:list', () => listVideos(videoDir()).map((v) => ({ ...v, match_id: db.prepare('SELECT match_id FROM game WHERE video_path = ?').get(v.path)?.match_id ?? null })));
  h('video:link', async (matchId) => {
    const g = db.prepare('SELECT game_start_ms FROM game WHERE match_id = ?').get(String(matchId));
    if (!g) throw new Error('Partie introuvable');
    const r = await dialog.showOpenDialog(win(), { title: 'Vidéo de la partie', defaultPath: videoDir() ?? app.getPath('videos'), properties: ['openFile'],
      filters: [{ name: 'Vidéos', extensions: ['mp4', 'mkv', 'mov', 'webm', 'flv'] }] });
    if (r.canceled) return null;
    const v = videoInfo(r.filePaths[0]);
    // Décalage = début de la partie − début de l'enregistrement ; ajustable ensuite dans le lecteur.
    db.prepare('UPDATE game SET video_path = ?, video_offset_ms = ? WHERE match_id = ?').run(v.path, Math.max(0, Math.round(g.game_start_ms - v.startMs)), String(matchId));
    compressor.enqueue(String(matchId), v.path);
    return v.path;
  });
  h('video:jobs', () => ({ jobs: compressor.list(), current: compressor.progress() }));
  h('video:retry', (id) => { db.prepare("UPDATE video_job SET status = 'attente', error = NULL WHERE id = ? AND status = 'echec'").run(Number(id)); compressor.tick(); });
  h('video:cleanup', (days) => cleanupCandidates(db, videoDir(), Number(days) || getSetting(db, 'video_cleanup_days', 7)));
  h('video:trash', async (paths) => {
    if (!Array.isArray(paths)) return 0;
    let n = 0;
    for (const p of paths) {
      // Seules les vidéos du dossier surveillé ou reliées à une partie peuvent être supprimées.
      if (!isKnownVideo(db, p)) continue;
      await fs.promises.unlink(p).catch((e) => { if (e.code !== 'ENOENT') throw e; });
      db.prepare('UPDATE game SET video_path = NULL, video_offset_ms = NULL WHERE video_path = ?').run(p);
      n++;
    }
    return n;
  });

  // ---- Exports
  h('export:excel', async (scope) => {
    const r = await dialog.showSaveDialog(win(), { title: 'Exporter en Excel', defaultPath: `tryhard-${isoDate(Date.now())}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (r.canceled) return null;
    const wb = await buildWorkbook({ db, sv, scope, renderPng });
    await wb.xlsx.writeFile(r.filePath);
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });
  h('export:pdf', async (name) => {
    const r = await dialog.showSaveDialog(win(), { defaultPath: `${name || 'cv-joueur'}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled) return null;
    fs.writeFileSync(r.filePath, await win().webContents.printToPDF({ printBackground: true, pageSize: 'A4' }));
    return r.filePath;
  });
  h('export:png', async (rect, name) => {
    const r = await dialog.showSaveDialog(win(), { defaultPath: `${name || 'cv-joueur'}.png`, filters: [{ name: 'Image', extensions: ['png'] }] });
    if (r.canceled) return null;
    const box = ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(rect?.[k])) ? { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) } : undefined;
    fs.writeFileSync(r.filePath, (await win().webContents.capturePage(box)).toPNG());
    return r.filePath;
  });

  // ---- Données : sauvegarde, export/import complet
  h('data:backup', () => backupNow());
  h('data:openFolder', () => shell.openPath(userData));
  h('data:export', async () => {
    const r = await dialog.showSaveDialog(win(), { title: 'Exporter toutes les données', defaultPath: `tryhard-donnees-${isoDate(Date.now())}.db`, filters: [{ name: 'Base tryhard', extensions: ['db'] }] });
    if (r.canceled) return null;
    await db.backup(r.filePath);
    return r.filePath;
  });
  h('data:import', async () => {
    const r = await dialog.showOpenDialog(win(), { title: 'Importer une base tryhard', properties: ['openFile'], filters: [{ name: 'Base tryhard', extensions: ['db'] }] });
    if (r.canceled) return null;
    const Database = require('better-sqlite3');
    const probe = new Database(r.filePaths[0], { readonly: true });
    const ok = probe.prepare("SELECT 1 FROM sqlite_master WHERE name = 'game_error'").get();
    probe.close();
    if (!ok) throw new Error('Ce fichier n\'est pas une base tryhard.');
    // La base actuelle est d'abord sauvegardée : l'import ne détruit rien d'irrécupérable.
    await backupNow('avant-import');
    fs.copyFileSync(r.filePaths[0], path.join(userData, 'import-pending.db'));
    app.relaunch();
    app.exit(0);
    return true;
  });

  // ---- Divers
  h('ddragon:champions', () => ddragon.champions());
  h('ddragon:names', () => ddragon.names());
  h('ddragon:refresh', () => ddragon.refresh());
  h('app:openExternal', (url) => {
    if (!/^https?:\/\//i.test(String(url))) throw new Error('Lien non autorisé');
    return shell.openExternal(url);
  });
  h('app:openPath', (p) => {
    const dir = videoDir();
    if (!dir || !String(p).startsWith(path.resolve(dir))) throw new Error('Chemin non autorisé');
    return shell.showItemInFolder(p);
  });
  h('app:focus', () => { const w = win(); if (w?.isMinimized()) w.restore(); w?.focus(); });
}

module.exports = { registerIpc };
