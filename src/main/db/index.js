// Base SQLite locale (process main uniquement) : ouverture, migrations numérotées, CRUD générique sur liste blanche.

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const MIGRATIONS = path.join(__dirname, 'migrations');

function openDb(file) {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db) {
  const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const current = db.pragma('user_version', { simple: true });
  for (const f of files) {
    const v = Number(f.split('_')[0]);
    if (v <= current) continue;
    db.transaction(() => {
      db.exec(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'));
      db.pragma(`user_version = ${v}`);
    })();
  }
}

// Tables éditables depuis l'interface. Colonnes : toutes sauf l'id, ou liste restreinte.
// Les tables Riot (riot_match, riot_timeline, rank_snapshot) ne sont jamais écrites par le renderer.
const CRUD = {
  champion: {}, champion_combo: {}, pool_change: {},
  axis: {}, subskill: {}, resource: {}, resource_timestamp: {}, exercise: {}, exercise_score: {},
  schedule_template: {}, schedule_slot: {}, slot_log: {}, team_event: {},
  phase: {}, phase_criterion: {}, phase_focus: {},
  game: { cols: ['comment', 'tags', 'journal_done', 'video_path', 'video_offset_ms'], noInsert: true },
  error_type: {}, game_error: {}, review_note: {}, scrim: {},
  matchup: {}, vod_study: {}, drill: {}, drill_run: {}, ref_player: { cols: ['riot_id', 'note', 'created_at', 'region'] },
  structure: {}, tryout: {}, opponent_team: {}, tracked_player: {}, team_note: {},
};

function createRepo(db) {
  const colsCache = new Map();
  const columns = (table) => {
    if (!colsCache.has(table)) colsCache.set(table, db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    return colsCache.get(table);
  };
  const pk = (table) => (table === 'game' ? 'match_id' : 'id');

  function check(table) {
    if (!Object.hasOwn(CRUD, table)) throw new Error(`Table non autorisée : ${table}`);
    return CRUD[table];
  }
  function writable(table, row) {
    const conf = check(table);
    const allowed = conf.cols ?? columns(table).filter((c) => c !== 'id');
    const out = {};
    for (const [k, v] of Object.entries(row ?? {})) {
      if (!allowed.includes(k)) throw new Error(`Colonne non autorisée : ${table}.${k}`);
      if (v !== null && !['string', 'number', 'boolean'].includes(typeof v)) throw new Error(`Valeur invalide pour ${table}.${k}`);
      out[k] = typeof v === 'boolean' ? Number(v) : v;
    }
    return out;
  }
  function whereClause(table, where) {
    const cols = columns(table);
    const keys = Object.keys(where ?? {});
    for (const k of keys) if (!cols.includes(k)) throw new Error(`Filtre non autorisé : ${table}.${k}`);
    return { sql: keys.length ? ` WHERE ${keys.map((k) => (where[k] === null ? `${k} IS NULL` : `${k} = @${k}`)).join(' AND ')}` : '', params: Object.fromEntries(keys.filter((k) => where[k] !== null).map((k) => [k, where[k]])) };
  }

  return {
    columns,
    list(table, where, orderBy) {
      check(table);
      const w = whereClause(table, where);
      const cols = columns(table);
      const order = (orderBy ?? (cols.includes('sort') ? 'sort' : pk(table))).split(',').map((o) => {
        const [c, dir] = o.trim().split(/\s+/);
        if (!cols.includes(c) || (dir && !/^(asc|desc)$/i.test(dir))) throw new Error(`Tri non autorisé : ${o}`);
        return `${c} ${dir ?? 'asc'}`;
      }).join(', ');
      const sel = table === 'game' ? cols.filter((c) => c !== 'stats_json').join(', ') + ', stats_json' : '*';
      return db.prepare(`SELECT ${sel} FROM ${table}${w.sql} ORDER BY ${order}`).all(w.params);
    },
    get(table, id) {
      check(table);
      return db.prepare(`SELECT * FROM ${table} WHERE ${pk(table)} = ?`).get(id) ?? null;
    },
    insert(table, row) {
      if (check(table).noInsert) throw new Error(`Insertion interdite : ${table}`);
      const r = writable(table, row);
      const cols = columns(table);
      if (cols.includes('created_at') && r.created_at == null) r.created_at = Date.now();
      const keys = Object.keys(r);
      const info = db.prepare(keys.length ? `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((k) => '@' + k).join(', ')})` : `INSERT INTO ${table} DEFAULT VALUES`).run(r);
      return this.get(table, info.lastInsertRowid);
    },
    update(table, id, patch) {
      const r = writable(table, patch);
      const keys = Object.keys(r);
      if (keys.length) db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE ${pk(table)} = @__id`).run({ ...r, __id: id });
      return this.get(table, id);
    },
    remove(table, id) {
      check(table);
      db.prepare(`DELETE FROM ${table} WHERE ${pk(table)} = ?`).run(id);
      return true;
    },
    /** Réordonne : ids dans le nouvel ordre. */
    reorder(table, ids) {
      check(table);
      if (!columns(table).includes('sort')) throw new Error(`Pas de tri manuel sur ${table}`);
      const st = db.prepare(`UPDATE ${table} SET sort = ? WHERE id = ?`);
      db.transaction(() => ids.forEach((id, i) => st.run(i, id)))();
      return true;
    },
  };
}

function getSetting(db, key, fallback = null) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? JSON.parse(r.value) : fallback;
}
function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  return value;
}

module.exports = { openDb, migrate, createRepo, getSetting, setSetting, CRUD };
