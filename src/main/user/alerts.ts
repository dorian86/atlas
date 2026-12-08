// Alertes : promotions et sorties des jeux « À découvrir » (dont la liste de souhaits Steam).
// Les prix et dates viennent de la boutique Steam, relus quelques fois par jour ; on ne signale
// qu'un changement réel par rapport à la dernière lecture (nouvelle promo, remise plus forte, sortie).
import type Database from 'better-sqlite3';

export interface WatchRow {
  id: number;
  name: string;
  price: number | null; // centimes
  price_initial: number | null;
  discount: number;
  coming_soon: number;
  is_free: number;
}
export interface AlertItem {
  ts: number;
  gameId: number;
  kind: 'promo' | 'sortie';
  title: string;
  body: string;
  read: boolean;
}

export function initAlerts(udb: Database.Database) {
  udb.exec(`
    CREATE TABLE IF NOT EXISTS watch (game_id INTEGER PRIMARY KEY, price INTEGER, discount INTEGER, coming_soon INTEGER, checked_at INTEGER);
    CREATE TABLE IF NOT EXISTS alerts (ts INTEGER, game_id INTEGER, kind TEXT, title TEXT, body TEXT, read INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS alerts_ts ON alerts(ts);
  `);
}

const euros = (c: number | null) => (c == null ? '' : (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));

/** Compare la lecture du jour à la précédente et enregistre les alertes nouvelles. */
export function diffWatch(udb: Database.Database, rows: WatchRow[], minDiscount: number): AlertItem[] {
  const prevOf = udb.prepare(`SELECT price, discount, coming_soon FROM watch WHERE game_id=?`);
  const save = udb.prepare(`INSERT OR REPLACE INTO watch(game_id, price, discount, coming_soon, checked_at) VALUES(?,?,?,?,?)`);
  const add = udb.prepare(`INSERT INTO alerts(ts, game_id, kind, title, body, read) VALUES(?,?,?,?,?,0)`);
  const now = Date.now();
  const out: AlertItem[] = [];
  udb.transaction(() => {
    for (const r of rows) {
      const prev = prevOf.get(r.id) as { price: number | null; discount: number; coming_soon: number } | undefined;
      const d = r.discount ?? 0;
      if (!r.coming_soon && d >= minDiscount && (!prev || d > (prev.discount ?? 0))) {
        const a: AlertItem = {
          ts: now, gameId: r.id, kind: 'promo', read: false,
          title: `${r.name} : −${d} %`,
          body: r.price_initial ? `${euros(r.price)} au lieu de ${euros(r.price_initial)} sur Steam` : `En promotion sur Steam`,
        };
        add.run(a.ts, a.gameId, a.kind, a.title, a.body);
        out.push(a);
      }
      if (prev && prev.coming_soon === 1 && r.coming_soon === 0) {
        const a: AlertItem = {
          ts: now, gameId: r.id, kind: 'sortie', read: false,
          title: `${r.name} est sorti`,
          body: r.is_free ? 'Disponible gratuitement sur Steam' : r.price ? `Disponible sur Steam à ${euros(r.price)}` : 'Disponible sur Steam',
        };
        add.run(a.ts, a.gameId, a.kind, a.title, a.body);
        out.push(a);
      }
      save.run(r.id, r.price, d, r.coming_soon, now);
    }
    // on garde un historique raisonnable
    udb.prepare(`DELETE FROM alerts WHERE ts < ?`).run(now - 120 * 86400_000);
  })();
  return out;
}

export function listAlerts(udb: Database.Database, limit = 30): AlertItem[] {
  return (udb.prepare(`SELECT ts, game_id, kind, title, body, read FROM alerts ORDER BY ts DESC, rowid DESC LIMIT ?`).all(limit) as any[]).map((r) => ({
    ts: r.ts, gameId: r.game_id, kind: r.kind, title: r.title, body: r.body, read: !!r.read,
  }));
}

export function unreadAlerts(udb: Database.Database): number {
  return (udb.prepare(`SELECT COUNT(*) n FROM alerts WHERE read=0`).get() as { n: number }).n;
}

export function markAlertsRead(udb: Database.Database) {
  udb.prepare(`UPDATE alerts SET read=1 WHERE read=0`).run();
}
