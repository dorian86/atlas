import Database from 'better-sqlite3';

export const SCHEMA_VERSION = 3;

/** Identifiants internes : un jeu Steam garde son appid ; les autres sources reçoivent un id ≥ NON_STEAM_BASE. */
export const NON_STEAM_BASE = 1_500_000_000;

export const SRC = { steam: 1, gog: 2, gamepass: 4, epic: 8, itch: 16, wikidata: 32, msstore: 64, steamspy: 128 } as const;

export function openCatalog(file: string, readonly = false) {
  const db = new Database(file, { readonly: false });
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -32000');
  db.pragma('busy_timeout = 8000');
  if (!readonly) migrate(db);
  return db;
}

function migrate(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY,
      steam_appid INTEGER UNIQUE,
      gog_id TEXT, gog_slug TEXT, ms_id TEXT, epic_slug TEXT, itch_url TEXT, wikidata TEXT,
      ubisoft_id TEXT, bnet_id TEXT, humble_id TEXT, website TEXT, hltb_id TEXT,
      name TEXT NOT NULL, norm TEXT, short_desc TEXT, devs TEXT, pubs TEXT, franchise TEXT,
      release_ts INTEGER, coming_soon INTEGER DEFAULT 0, release_text TEXT,
      is_free INTEGER DEFAULT 0, price INTEGER, price_initial INTEGER, discount INTEGER DEFAULT 0,
      rev_count INTEGER DEFAULT 0, rev_pct INTEGER, rev_count_fr INTEGER,
      tags TEXT, cats TEXT, controller INTEGER DEFAULT 0, deck INTEGER DEFAULT 0, platforms INTEGER DEFAULT 1,
      langs TEXT, descriptors TEXT, assets TEXT,
      gog_rating REAL, gog_reviews INTEGER,
      playtime_median INTEGER, playtime_avg INTEGER, owners TEXT, ccu INTEGER,
      gamepass INTEGER DEFAULT 0, sources INTEGER DEFAULT 0, adult INTEGER DEFAULT 0, software INTEGER DEFAULT 0,
      concepts TEXT, concepts_at INTEGER,
      updated_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS games_norm ON games(norm);
    CREATE INDEX IF NOT EXISTS games_gog ON games(gog_id);
    CREATE INDEX IF NOT EXISTS games_ms ON games(ms_id);
    CREATE TABLE IF NOT EXISTS tags (id INTEGER PRIMARY KEY, name_fr TEXT, name_en TEXT);
    CREATE TABLE IF NOT EXISTS details (id INTEGER PRIMARY KEY, lang TEXT, fetched_at INTEGER, json TEXT);
    CREATE TABLE IF NOT EXISTS cache (k TEXT PRIMARY KEY, fetched_at INTEGER, json TEXT);
    CREATE TABLE IF NOT EXISTS emb (id INTEGER PRIMARY KEY, scale REAL, v BLOB, model TEXT);
    CREATE TABLE IF NOT EXISTS ext (source TEXT, ext_id TEXT, game_id INTEGER, PRIMARY KEY(source, ext_id));
    CREATE VIRTUAL TABLE IF NOT EXISTS games_fts USING fts5(name, devs, tokenize="unicode61 remove_diacritics 2", prefix='2 3 4');
  `);
  // configuration demandée par le jeu, lue sur sa fiche Steam (voir shared/compat.ts)
  const cols = new Set((db.prepare(`PRAGMA table_info(games)`).all() as { name: string }[]).map((c) => c.name));
  if (!cols.has('req')) db.exec(`ALTER TABLE games ADD COLUMN req TEXT`);
  if (!cols.has('req_at')) db.exec(`ALTER TABLE games ADD COLUMN req_at INTEGER`);
  const v = db.prepare(`SELECT v FROM meta WHERE k='schema'`).get() as { v: string } | undefined;
  if (!v) db.prepare(`INSERT OR REPLACE INTO meta(k,v) VALUES('schema',?)`).run(String(SCHEMA_VERSION));
}

export function getMeta(db: Database.Database, k: string): string | null {
  const r = db.prepare(`SELECT v FROM meta WHERE k=?`).get(k) as { v: string } | undefined;
  return r?.v ?? null;
}
export function setMeta(db: Database.Database, k: string, v: string | number) {
  db.prepare(`INSERT OR REPLACE INTO meta(k,v) VALUES(?,?)`).run(k, String(v));
}

export function getCache<T>(db: Database.Database, k: string, maxAgeMs: number): T | null {
  const r = db.prepare(`SELECT fetched_at, json FROM cache WHERE k=?`).get(k) as { fetched_at: number; json: string } | undefined;
  if (!r || Date.now() - r.fetched_at > maxAgeMs) return null;
  try {
    return JSON.parse(r.json) as T;
  } catch {
    return null;
  }
}
export function setCache(db: Database.Database, k: string, v: unknown) {
  db.prepare(`INSERT OR REPLACE INTO cache(k, fetched_at, json) VALUES(?,?,?)`).run(k, Date.now(), JSON.stringify(v));
}

/** Normalise un titre pour le dédoublonnage entre boutiques. */
export function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[™®©℠]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/[-–—:;,.!?'"’“”()[\]{}/\\|+*_~#]/g, ' ')
    .replace(/\b(windows 10|for windows|game preview|early access|xbox series x s|xbox one|xbox)\b/g, ' ')
    .replace(/\b(game of the year|goty|definitive|complete|deluxe|ultimate|enhanced|remastered|director'?s cut|anniversary|gold|premium|standard|digital)\s*(edition|version)?\b/g, ' ')
    .replace(/\b(edition|pc|windows)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseTags(s: string | null | undefined): { id: number; w: number }[] {
  if (!s) return [];
  const out: { id: number; w: number }[] = [];
  for (const part of s.split(',')) {
    const [a, b] = part.split(':');
    const id = Number(a);
    if (id) out.push({ id, w: Number(b) || 1 });
  }
  return out;
}
export function packTags(t: { id: number; w: number }[]): string {
  return t.map((x) => `${x.id}:${Math.round(x.w)}`).join(',');
}
