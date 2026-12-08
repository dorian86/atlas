// Base personnelle de l'utilisateur, séparée du catalogue : favoris, notes,
// listes, historique, réglages. Sauvegardée automatiquement.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export function openUserDb(file: string) {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 8000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS ugames (
      game_id INTEGER PRIMARY KEY,
      favorite INTEGER DEFAULT 0, wishlist INTEGER DEFAULT 0, done INTEGER DEFAULT 0, playing INTEGER DEFAULT 0,
      hidden INTEGER DEFAULT 0, owned INTEGER DEFAULT 0, rating REAL, liked INTEGER DEFAULT 0,
      playtime INTEGER, source TEXT, updated_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS history (ts INTEGER, game_id INTEGER, kind TEXT);
    CREATE INDEX IF NOT EXISTS history_ts ON history(ts);
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS searches (ts INTEGER, q TEXT);
  `);
  // signaux venus d'Arcadia (le lanceur) : gardés à part pour ne jamais écraser vos choix faits dans Atlas
  const cols = new Set((db.prepare(`PRAGMA table_info(ugames)`).all() as { name: string }[]).map((c) => c.name));
  for (const [c, type] of [['last_played', 'INTEGER'], ['recent_min', 'INTEGER'], ['arc_fav', 'INTEGER'], ['arc_status', 'TEXT'], ['arc_rating', 'REAL'], ['arc_at', 'INTEGER']]) {
    if (!cols.has(c)) db.exec(`ALTER TABLE ugames ADD COLUMN ${c} ${type}`);
  }
  return db;
}

export function backupUserDb(db: Database.Database, dir: string) {
  const day = new Date().toISOString().slice(0, 10);
  const target = path.join(dir, `utilisateur-${day}.db`);
  if (fs.existsSync(target)) return;
  db.backup(target).catch(() => undefined);
  // ne garder que les 10 dernières sauvegardes
  const files = fs.readdirSync(dir).filter((f) => f.startsWith('utilisateur-')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 10))) fs.rmSync(path.join(dir, f), { force: true });
}
