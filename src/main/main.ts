// Processus principal d’Atlas.
import { app, BrowserWindow, ipcMain, protocol, net, shell, nativeTheme, Menu, session, powerMonitor, Tray, Notification } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { resolveDataDir, dataPaths } from './paths';
import { openCatalog, normalizeTitle } from './db/catalog';
import { openUserDb, backupUserDb } from './db/userdb';
import { fetchDetailsJson, buildDetail, buildWhere, dealsFor } from './details';
import { epicFreeGames } from './sources/others';
import { arcadiaLibraryPath, arcadiaInfo, readArcadiaLibrary } from './user/arcadia';
import { steamLocalLibrary, steamOnlineLibrary, steamLocalAccount, epicInstalled, gogInstalled, type OwnedGame } from './user/library';
import { steamResolveId, steamWishlist } from './sources/steam';
import { detectHardware } from './user/hardware';
import { initAlerts, diffWatch, listAlerts, unreadAlerts, markAlertsRead, type AlertItem, type WatchRow } from './user/alerts';
import { parseGameReq, compatOf } from '../shared/compat';
import { initUpdater, updateStatus, checkForUpdate, installUpdate } from './updater';
import type { Settings, SyncStatus, UserGameState } from '../shared/types';

/* ------------------------------------------------------------ dossiers -- */
const DATA = dataPaths(resolveDataDir(process.execPath, app.isPackaged, path.join(app.getPath('appData'), 'Atlas')));
app.setPath('userData', DATA.electron);
app.setPath('sessionData', DATA.electron);
app.setPath('crashDumps', path.join(DATA.electron, 'crashes'));
app.setAppLogsPath(path.join(DATA.electron, 'logs'));

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'limg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

nativeTheme.themeSource = 'dark';
Menu.setApplicationMenu(null);

const catalog = openCatalog(DATA.catalog);
const userDb = openUserDb(DATA.user);
backupUserDb(userDb, DATA.backups);
initAlerts(userDb);
app.setAppUserModelId('fr.atlas.decouverte');
/** lancé à l'ouverture de session : Atlas reste discret dans la zone de notification */
const startHidden = process.argv.includes('--hidden');

/* ------------------------------------------------------------ réglages -- */
const DEFAULT_SETTINGS: Settings = {
  hideAdult: true, country: 'FR', language: 'fr', imageCacheMb: 3000, autoSync: true, onboardingDone: false, reduceMotion: false, enrichReviews: true, arcadiaSync: true,
  alerts: true, alertMinDiscount: 20, keepInTray: true, launchAtLogin: false, hideTooDemanding: false,
};
function getSettings(): Settings {
  const s: any = { ...DEFAULT_SETTINGS };
  for (const r of userDb.prepare(`SELECT k, v FROM settings`).all() as { k: string; v: string }[]) {
    try {
      s[r.k] = JSON.parse(r.v);
    } catch {
      /* ignore */
    }
  }
  return s;
}
function setSettings(patch: Partial<Settings>) {
  const st = userDb.prepare(`INSERT OR REPLACE INTO settings(k, v) VALUES(?,?)`);
  for (const [k, v] of Object.entries(patch)) st.run(k, JSON.stringify(v));
  return getSettings();
}

/* --------------------------------------------------------------- workers -- */
let win: BrowserWindow | null = null;
const send = (ch: string, payload?: unknown) => win?.webContents.send(ch, payload);

let engine: Worker;
let engineReady: Promise<void>;
let rpcId = 0;
const pending = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();
function startEngine() {
  engine = new Worker(path.join(__dirname, 'engineWorker.js'), {
    workerData: { catalogPath: DATA.catalog, userPath: DATA.user, modelsDir: DATA.models, hideAdult: getSettings().hideAdult, hideHeavy: getSettings().hideTooDemanding },
  });
  engineReady = new Promise((resolve) => {
    engine.on('message', (m: any) => {
      if (m.ready) return resolve();
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.rej(new Error(m.error));
      else p.res(m.result);
    });
  });
  engine.on('error', (e) => console.error('[moteur]', e));
  engine.on('exit', (code) => {
    if (code !== 0 && !quitting && !engineSleeping) {
      console.error('[moteur] arrêt inattendu, redémarrage');
      for (const p of pending.values()) p.rej(new Error('Moteur redémarré'));
      pending.clear();
      startEngine();
      const hw = getSettings().hardware;
      if (hw) call('setHardware', hw).catch(() => undefined);
      loadEngineIndex().then(() => send('catalog:changed'));
    }
  });
}
/**
 * Fenêtre fermée (Atlas dans la zone de notification) : le moteur et son index (~350 Mo) sont libérés
 * au bout de quelques minutes, puis rechargés à la première demande.
 */
let engineSleeping = false;
let engineWaking: Promise<void> | null = null;
let sleepTimer: NodeJS.Timeout | null = null;
function scheduleEngineSleep() {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => {
    sleepTimer = null;
    if (win || engineSleeping || engineWaking) return;
    engineSleeping = true;
    for (const p of pending.values()) p.rej(new Error('Moteur en veille'));
    pending.clear();
    engine.terminate().catch(() => undefined);
  }, 5 * 60_000);
}
function wakeEngine(): Promise<void> {
  if (!engineSleeping) return engineWaking ?? Promise.resolve();
  engineSleeping = false;
  engineWaking = (async () => {
    startEngine();
    const hw = getSettings().hardware;
    if (hw) await rawCall('setHardware', hw).catch(() => undefined);
    await loadEngineIndex(true);
  })().finally(() => (engineWaking = null));
  return engineWaking;
}
async function call<T = any>(method: string, params?: unknown): Promise<T> {
  if (engineSleeping || engineWaking) await wakeEngine();
  return rawCall<T>(method, params);
}
async function rawCall<T = any>(method: string, params?: unknown): Promise<T> {
  await engineReady;
  return new Promise((res, rej) => {
    const id = ++rpcId;
    pending.set(id, { res, rej });
    engine.postMessage({ id, method, params });
  });
}

/**
 * Reconstruit l'index du moteur sur un fil à part (indexWorker), qui l'écrit sur disque ; le moteur relit ensuite
 * cette copie en une fraction de seconde. Le moteur répond donc normalement pendant toute la reconstruction.
 */
let rebuilding: Promise<void> | null = null;
let rebuildAgain = false;
function rebuildIndex(): Promise<void> {
  if (rebuilding) {
    rebuildAgain = true;
    return rebuilding;
  }
  rebuilding = (async () => {
    do {
      rebuildAgain = false;
      const built = await new Promise<boolean>((resolve) => {
        const w = new Worker(path.join(__dirname, 'indexWorker.js'), {
          workerData: { catalogPath: DATA.catalog, snapshotPath: path.join(DATA.root, 'index-moteur.bin'), hideAdult: getSettings().hideAdult },
        });
        w.once('message', (m: any) => {
          if (m?.done) console.log(`[moteur] index reconstruit en arrière-plan : ${m.n} jeux en ${m.ms} ms (${Math.round(m.bytes / 1048576)} Mo)`);
          resolve(!!m?.done);
        });
        w.once('error', (e) => {
          console.error('[moteur] reconstruction de l’index :', e);
          resolve(false);
        });
        w.once('exit', () => resolve(false));
      });
      if (engineSleeping) return; // le réveil relira la copie
      // copie écrite : relue aussitôt ; sinon, l'ancienne méthode (construction dans le moteur)
      await call('load', { from: built ? 'disk' : 'db' });
    } while (rebuildAgain);
  })().finally(() => (rebuilding = null));
  return rebuilding;
}

let sync: Worker;
let syncStatus: SyncStatus | null = null;
// un minuteur par sorte de rechargement : une mise à jour des embeddings n'annule plus une reconstruction prévue
const reloadTimers = new Map<string, NodeJS.Timeout>();
function scheduleReload(kind: 'full' | 'emb' | 'concepts', delay?: number) {
  clearTimeout(reloadTimers.get(kind));
  reloadTimers.set(kind, setTimeout(async () => {
    reloadTimers.delete(kind);
    if (engineSleeping) return; // rechargé en entier au réveil
    try {
      if (kind === 'full') await rebuildIndex();
      else if (kind === 'emb') await call('reloadEmbeddings');
      else await call('reloadConcepts');
      // seuls les vrais changements de catalogue rafraîchissent la page affichée ; les progrès de
      // l'analyse (embeddings, concepts) profitent aux prochaines pages sans rien faire bouger à l'écran
      if (kind === 'full') send('catalog:changed', { kind });
    } catch (e) {
      console.error(e);
    }
  }, delay ?? (kind === 'full' ? 1500 : 4000)));
}

/** Charge l'index du moteur depuis sa copie sur disque, puis programme une reconstruction qui la remet à jour. */
async function loadEngineIndex(raw = false) {
  const r = await (raw ? rawCall : call)('load', { from: 'disk' });
  // la copie date de la dernière session : les changements du catalogue depuis arrivent un peu plus tard
  if (r.source === 'disk') scheduleReload('full', 20_000);
  return r;
}
function startSync() {
  sync = new Worker(path.join(__dirname, 'syncWorker.js'), { workerData: { catalogPath: DATA.catalog, modelsDir: DATA.models } });
  sync.on('message', (m: any) => {
    if (m.type === 'status') {
      syncStatus = m.status;
      send('sync:status', m.status);
    } else if (m.type === 'catalogChanged') scheduleReload('full');
    else if (m.type === 'embeddingsProgress') scheduleReload('emb');
    else if (m.type === 'conceptsProgress') scheduleReload('concepts');
    else if (m.type === 'enriched') {
      if (!engineSleeping) call('reloadConcepts').then(() => send('game:enriched', m.id));
    } else if (m.type === 'checkedItems') {
      checkWaiters.get(m.reqId)?.(m.rows);
      checkWaiters.delete(m.reqId);
    } else if (m.type === 'log') console.log('[synchro]', m.msg);
    else if (m.type === 'ready') {
      const s = getSettings();
      if (s.autoSync) sync.postMessage({ type: 'start', mode: 'auto', enrich: s.enrichReviews });
    }
  });
  sync.on('error', (e) => console.error('[synchro]', e));
  // fenêtre au premier plan et activité récente (souris, clavier, tactile) → priorité à l'interface
  let wasActive = false;
  setInterval(() => {
    const w = BrowserWindow.getAllWindows()[0];
    const active = !!w && w.isFocused() && !w.isMinimized() && powerMonitor.getSystemIdleTime() < 8;
    if (active !== wasActive) {
      wasActive = active;
      sync.postMessage({ type: 'userActive', value: active });
    }
  }, 1000).unref();
}

/* ----------------------------------------------------- cache d'images -- */
const IMG_HOSTS = /(^|\.)(steamstatic\.com|steampowered\.com|steamusercontent\.com|gog-statics\.com|gog\.com|microsoft\.com|s-microsoft\.com|xboxlive\.com|itch\.zone|epicgames\.com|unrealengine\.com|wikimedia\.org|cheapshark\.com|akamaihd\.net)$/i;
function imgPath(url: string) {
  const h = crypto.createHash('sha1').update(url).digest('hex');
  return path.join(DATA.images, h.slice(0, 2), h + '.img');
}
const inflight = new Map<string, Promise<Buffer | null>>();
async function getImage(url: string): Promise<Buffer | null> {
  const file = imgPath(url);
  try {
    const b = await fs.promises.readFile(file);
    return b;
  } catch {
    /* pas en cache */
  }
  let p = inflight.get(url);
  if (!p) {
    p = (async () => {
      try {
        const res = await net.fetch(url);
        if (!res.ok) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        await fs.promises.writeFile(file, buf);
        return buf;
      } catch {
        return null;
      } finally {
        inflight.delete(url);
      }
    })();
    inflight.set(url, p);
  }
  return p;
}
function sniffType(b: Buffer) {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (b.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (b.slice(4, 12).toString().includes('ftypavif')) return 'image/avif';
  return 'image/jpeg';
}
async function pruneImageCache() {
  const limit = getSettings().imageCacheMb * 1024 * 1024;
  const files: { f: string; size: number; t: number }[] = [];
  let total = 0;
  for (const d of await fs.promises.readdir(DATA.images).catch(() => [] as string[])) {
    const dir = path.join(DATA.images, d);
    for (const f of await fs.promises.readdir(dir).catch(() => [] as string[])) {
      const st = await fs.promises.stat(path.join(dir, f)).catch(() => null);
      if (!st) continue;
      files.push({ f: path.join(dir, f), size: st.size, t: st.atimeMs });
      total += st.size;
    }
  }
  if (total <= limit) return { total, removed: 0 };
  files.sort((a, b) => a.t - b.t);
  let removed = 0;
  for (const f of files) {
    if (total <= limit * 0.85) break;
    await fs.promises.rm(f.f, { force: true });
    total -= f.size;
    removed++;
  }
  return { total, removed };
}
async function imageCacheSize() {
  let total = 0;
  let count = 0;
  for (const d of await fs.promises.readdir(DATA.images).catch(() => [] as string[])) {
    for (const f of await fs.promises.readdir(path.join(DATA.images, d)).catch(() => [] as string[])) {
      const st = await fs.promises.stat(path.join(DATA.images, d, f)).catch(() => null);
      if (st) {
        total += st.size;
        count++;
      }
    }
  }
  return { bytes: total, count };
}

/* ------------------------------------------------------- utilisateur -- */
function userState(id: number): UserGameState {
  const r = userDb.prepare(`SELECT * FROM ugames WHERE game_id=?`).get(id) as any;
  return {
    favorite: !!r?.favorite, wishlist: !!r?.wishlist, done: !!r?.done, playing: !!r?.playing, hidden: !!r?.hidden, owned: !!r?.owned,
    rating: r?.rating ?? null, liked: (r?.liked ?? 0) as -1 | 0 | 1,
  };
}
function setUserState(id: number, patch: Partial<UserGameState> & { playtime?: number; source?: string }) {
  const cur = userState(id);
  const next = { ...cur, ...patch };
  userDb
    .prepare(`INSERT INTO ugames(game_id, favorite, wishlist, done, playing, hidden, owned, rating, liked, updated_at)
      VALUES(@id, @favorite, @wishlist, @done, @playing, @hidden, @owned, @rating, @liked, @now)
      ON CONFLICT(game_id) DO UPDATE SET favorite=@favorite, wishlist=@wishlist, done=@done, playing=@playing, hidden=@hidden,
      owned=@owned, rating=@rating, liked=@liked, updated_at=@now`)
    .run({
      id, favorite: +next.favorite, wishlist: +next.wishlist, done: +next.done, playing: +next.playing, hidden: +next.hidden, owned: +next.owned,
      rating: next.rating, liked: next.liked, now: Date.now(),
    });
  if (patch.playtime != null) userDb.prepare(`UPDATE ugames SET playtime=?, source=? WHERE game_id=?`).run(patch.playtime, patch.source ?? null, id);
  const kind = patch.hidden ? 'masque' : patch.favorite ? 'favori' : patch.liked === 1 ? 'aime' : patch.liked === -1 ? 'ignore' : patch.wishlist ? 'liste' : patch.rating != null ? 'note' : patch.done ? 'termine' : null;
  if (kind) userDb.prepare(`INSERT INTO history(ts, game_id, kind) VALUES(?,?,?)`).run(Date.now(), id, kind);
  return userState(id);
}
let userReloadTimer: NodeJS.Timeout | null = null;
function userChanged() {
  if (userReloadTimer) clearTimeout(userReloadTimer);
  userReloadTimer = setTimeout(() => {
    if (engineSleeping) return; // le moteur relira vos données à son réveil
    call('reloadUser').then(() => send('user:changed'));
    scheduleEnrichQueue(60_000);
  }, 250);
}

/** Les avis des jeux proches de vos goûts sont lus en premier (le moteur dresse la liste). */
let enrichQueueTimer: NodeJS.Timeout | null = null;
function scheduleEnrichQueue(delay: number) {
  if (enrichQueueTimer) clearTimeout(enrichQueueTimer);
  enrichQueueTimer = setTimeout(async () => {
    enrichQueueTimer = null;
    if (!getSettings().enrichReviews) return;
    try {
      const ids = await call<number[]>('enrichTargets', { limit: 3000 });
      sync.postMessage({ type: 'profileQueue', ids });
      if (!win) scheduleEngineSleep();
    } catch (e) {
      console.error('[avis]', e);
    }
  }, delay);
}

async function importLibrary(kind: 'steam-local' | 'steam-online' | 'epic' | 'gog', arg?: string) {
  let owned: OwnedGame[] = [];
  if (kind === 'steam-local') owned = await steamLocalLibrary();
  else if (kind === 'steam-online') owned = await steamOnlineLibrary(arg ?? '');
  else if (kind === 'epic') owned = epicInstalled();
  else owned = await gogInstalled();
  let matched = 0;
  const unmatched: string[] = [];
  const byAppid = catalog.prepare(`SELECT id FROM games WHERE steam_appid=?`);
  const byNorm = catalog.prepare(`SELECT id FROM games WHERE norm=? ORDER BY rev_count DESC LIMIT 1`);
  const missingSteam: number[] = [];
  userDb.transaction(() => {
    for (const g of owned) {
      let id: number | undefined;
      if (g.appid) id = (byAppid.get(g.appid) as any)?.id;
      if (!id && g.name) id = (byNorm.get(normalizeTitle(g.name)) as any)?.id;
      if (!id) {
        if (g.appid) missingSteam.push(g.appid);
        if (g.name) unmatched.push(g.name);
        continue;
      }
      matched++;
      setUserState(id, { owned: true, playtime: g.playtime, source: kind });
    }
  })();
  userDb.prepare(`INSERT OR REPLACE INTO settings(k, v) VALUES(?, ?)`).run(`import_${kind}`, JSON.stringify(Date.now()));
  // jeux Steam inconnus du catalogue (DLC, outils, jeux retirés) : on tente de les ajouter
  if (missingSteam.length) for (let i = 0; i < missingSteam.length; i += 100) sync.postMessage({ type: 'refreshItems', appids: missingSteam.slice(i, i + 100) });
  userChanged();
  return { total: owned.length, matched, unmatched: unmatched.slice(0, 50) };
}

/* ------------------------------------------- Liste de souhaits Steam -- */
/**
 * Ajoute à « À découvrir » les jeux de la liste de souhaits Steam. Les jeux possédés, terminés ou masqués
 * sont laissés de côté, et un jeu déjà importé une fois n'est jamais rajouté (vous l'avez peut-être retiré).
 */
async function importWishlist(profile?: string) {
  const s = getSettings();
  const src = profile?.trim() || s.wishlistSteamId || s.steamId || '';
  const steamid = src ? await steamResolveId(src) : await steamLocalAccount();
  if (!steamid) throw new Error('Aucun compte Steam trouvé sur ce PC : indiquez le lien de votre profil.');
  const items = await steamWishlist(steamid);
  const seen = new Set<number>(s.wishlistSteamId === steamid ? s.wishlistSeen ?? [] : []);
  const byAppid = catalog.prepare(`SELECT id FROM games WHERE steam_appid=?`);
  let matched = 0;
  let added = 0;
  const missing: number[] = [];
  userDb.transaction(() => {
    for (const it of items) {
      const id = (byAppid.get(it.appid) as any)?.id as number | undefined;
      if (!id) {
        missing.push(it.appid);
        continue;
      }
      matched++;
      if (seen.has(it.appid)) continue;
      seen.add(it.appid);
      const st = userState(id);
      if (st.owned || st.wishlist || st.hidden || st.done) continue;
      setUserState(id, { wishlist: true });
      added++;
    }
  })();
  setSettings({ wishlistSteamId: steamid, wishlistAt: Date.now(), wishlistSeen: [...seen] });
  // jeux pas encore dans le catalogue local (annoncés récemment…) : ajoutés, puis repris au prochain passage
  if (missing.length) sync.postMessage({ type: 'refreshItems', appids: missing.slice(0, 100) });
  if (added) userChanged();
  return { total: items.length, matched, added, pending: missing.length };
}

/* ----------------------------------------------------------------- Alertes -- */
const checkWaiters = new Map<number, (rows: WatchRow[] | null) => void>();
let alertsRunning = false;
/** Relit sur Steam le prix et la date de sortie des jeux « À découvrir », et prévient des nouveautés. */
async function checkAlerts(): Promise<AlertItem[]> {
  if (alertsRunning) return [];
  alertsRunning = true;
  try {
    const ids = userDb.prepare(`SELECT game_id FROM ugames WHERE wishlist=1 AND hidden=0 AND owned=0`).pluck().all() as number[];
    if (!ids.length) return [];
    const appids = catalog
      .prepare(`SELECT steam_appid FROM games WHERE id IN (SELECT value FROM json_each(?)) AND steam_appid IS NOT NULL`)
      .pluck()
      .all(JSON.stringify(ids)) as number[];
    if (!appids.length) return [];
    const reqId = ++rpcId;
    const rows = await new Promise<WatchRow[] | null>((res) => {
      checkWaiters.set(reqId, res);
      sync.postMessage({ type: 'checkItems', appids: appids.slice(0, 1000), reqId });
      setTimeout(() => checkWaiters.delete(reqId) && res(null), 5 * 60_000);
    });
    if (!rows) return [];
    const s = getSettings();
    const fresh = diffWatch(userDb, rows, s.alertMinDiscount ?? 20);
    setSettings({ alertsAt: Date.now() } as any);
    if (fresh.length) {
      send('alerts:changed');
      notifyAlerts(fresh);
    }
    return fresh;
  } finally {
    alertsRunning = false;
  }
}
const liveNotes = new Set<Notification>();
function notify(title: string, body: string, target: { game?: number; page?: string }) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: path.join(__dirname, '../../build/icon.ico') });
  liveNotes.add(n);
  n.on('click', () => openWindow(target));
  n.on('close', () => liveNotes.delete(n));
  n.show();
}
function notifyAlerts(list: AlertItem[]) {
  if (!getSettings().alerts) return;
  if (list.length <= 3) {
    for (const a of list) notify(a.title, a.body, { game: a.gameId });
    return;
  }
  const promos = list.filter((a) => a.kind === 'promo').length;
  const out = list.length - promos;
  const parts = [promos ? `${promos} en promotion` : '', out ? `${out} sorti${out > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  notify(`Du nouveau dans « À découvrir »`, `${parts}. Cliquez pour voir le détail.`, { page: 'listes' });
}

/* --------------------------------------------------------------- Arcadia -- */
const ARCADIA_FILE = arcadiaLibraryPath(app.getPath('appData'));
let arcadiaRunning: Promise<any> | null = null;
let arcadiaLast: { at: number; total: number; matched: number; played: number; unmatched: string[]; error?: string } | null = null;

/** Lit la bibliothèque d'Arcadia et met à jour vos signaux (sans toucher à ce que vous avez réglé dans Atlas). */
async function importArcadia() {
  if (arcadiaRunning) return arcadiaRunning;
  arcadiaRunning = (async () => {
    const { mtime } = arcadiaInfo(ARCADIA_FILE);
    const games = await readArcadiaLibrary(ARCADIA_FILE);
    const byAppid = catalog.prepare(`SELECT id FROM games WHERE steam_appid=?`);
    const byNorm = catalog.prepare(`SELECT id FROM games WHERE norm=? ORDER BY rev_count DESC LIMIT 1`);
    const stamp = Date.now();
    const upsert = userDb.prepare(`INSERT INTO ugames(game_id, owned, playtime, source, last_played, recent_min, arc_fav, arc_status, arc_rating, arc_at, updated_at)
      VALUES(@id, 1, @playtime, 'arcadia', @last, @recent, @fav, @status, @rating, @stamp, @stamp)
      ON CONFLICT(game_id) DO UPDATE SET owned=1,
        playtime=MAX(COALESCE(playtime, 0), @playtime),
        source=CASE WHEN COALESCE(playtime, 0) > @playtime THEN source ELSE 'arcadia' END,
        last_played=MAX(COALESCE(last_played, 0), COALESCE(@last, 0)), recent_min=@recent,
        arc_fav=@fav, arc_status=@status, arc_rating=@rating, arc_at=@stamp`);
    let matched = 0;
    let played = 0;
    const unmatched: string[] = [];
    const missingSteam: number[] = [];
    const seen = new Set<number>();
    userDb.transaction(() => {
      for (const g of games) {
        let id = g.appid ? (byAppid.get(g.appid) as any)?.id : undefined;
        if (!id) id = (byNorm.get(normalizeTitle(g.name)) as any)?.id;
        if (!id) {
          if (g.appid) missingSteam.push(g.appid);
          unmatched.push(g.name);
          continue;
        }
        if (seen.has(id)) continue; // doublon (deux entrées Arcadia pour le même jeu)
        seen.add(id);
        matched++;
        if (g.playtime >= 30) played++;
        upsert.run({
          id, playtime: g.playtime, last: g.lastPlayed, recent: g.recentMinutes, fav: g.favorite ? 1 : 0,
          status: g.status === 'none' ? null : g.status, rating: g.rating, stamp,
        });
      }
      // jeux retirés d'Arcadia depuis la dernière lecture : on oublie ce qu'Arcadia en disait
      userDb.prepare(`UPDATE ugames SET arc_fav=NULL, arc_status=NULL, arc_rating=NULL, recent_min=NULL, arc_at=NULL WHERE arc_at IS NOT NULL AND arc_at < ?`).run(stamp);
    })();
    setSettings({ arcadiaMtime: mtime } as any);
    if (missingSteam.length) for (let i = 0; i < missingSteam.length; i += 100) sync.postMessage({ type: 'refreshItems', appids: missingSteam.slice(i, i + 100) });
    arcadiaLast = { at: stamp, total: games.length, matched, played, unmatched: unmatched.slice(0, 50) };
    userChanged();
    return arcadiaLast;
  })()
    .catch((e) => {
      arcadiaLast = { at: Date.now(), total: 0, matched: 0, played: 0, unmatched: [], error: String(e?.message ?? e) };
      throw e;
    })
    .finally(() => (arcadiaRunning = null));
  return arcadiaRunning;
}

/** Relit Arcadia quand sa bibliothèque change (nouvelle session de jeu, favori, statut…). */
function watchArcadia() {
  const check = () => {
    const s = getSettings() as Settings & { arcadiaMtime?: number };
    if (!s.arcadiaSync) return;
    const { found, mtime } = arcadiaInfo(ARCADIA_FILE);
    if (found && mtime !== s.arcadiaMtime) importArcadia().catch((e) => console.error('[arcadia]', e.message));
  };
  setTimeout(check, 8000);
  setInterval(check, 60_000).unref();
}

/* -------------------------------------------------------------- API IPC -- */
const api: Record<string, (p: any) => unknown> = {
  settings: () => getSettings(),
  setSettings: async (p: Partial<Settings>) => {
    const before = getSettings();
    const s = setSettings(p);
    if (p.hideTooDemanding !== undefined && p.hideTooDemanding !== before.hideTooDemanding) {
      await call('setHideHeavy', p.hideTooDemanding);
      send('catalog:changed', { kind: 'full' });
    }
    if (p.hideAdult !== undefined && p.hideAdult !== before.hideAdult) {
      await call('setHideAdult', p.hideAdult);
      send('catalog:changed', { kind: 'full' });
    }
    if (p.launchAtLogin !== undefined) applyLoginItem(p.launchAtLogin);
    if (p.keepInTray !== undefined) (p.keepInTray ? ensureTray() : destroyTray());
    if (p.arcadiaSync && !before.arcadiaSync) importArcadia().catch(() => undefined);
    if (p.autoSync && !before.autoSync) sync.postMessage({ type: 'start', mode: 'auto', enrich: s.enrichReviews });
    return s;
  },
  syncStatus: () => syncStatus,
  syncNow: (mode: 'auto' | 'full') => sync.postMessage({ type: 'start', mode: mode ?? 'auto', enrich: getSettings().enrichReviews }),
  syncPause: (v: boolean) => sync.postMessage({ type: 'pause', value: v }),
  engineStats: () => call('stats'),
  hardware: async () => ({ hw: getSettings().hardware ?? null, ...(await call<{ known: number; heavy: number }>('hardwareInfo')) }),
  dataInfo: async () => {
    const dbSize = fs.existsSync(DATA.catalog) ? fs.statSync(DATA.catalog).size : 0;
    return { dir: DATA.root, catalogBytes: dbSize, images: await imageCacheSize() };
  },
  clearImageCache: async () => {
    await fs.promises.rm(DATA.images, { recursive: true, force: true });
    await fs.promises.mkdir(DATA.images, { recursive: true });
    return imageCacheSize();
  },
  openDataDir: () => shell.openPath(DATA.root),
  search: (p) => call('search', p),
  warmSearch: () => call('warmQuery'),
  explore: (p) => call('explore', p),
  similar: (p) => call('similar', p),
  facets: () => call('facets'),
  collections: (p) => call('collections', p),
  collection: (p) => call('collection', p),
  recommendations: (p) => call('recommendations', p),
  profile: () => call('profile'),
  roulette: (p) => call('roulette', p),
  swipeDeck: (p) => call('swipeDeck', p),
  blind: (p) => call('blind', p),
  tonight: (p) => call('tonight', p),
  gems: (p) => call('gems', p),
  upcoming: (p) => call('upcoming', p),
  graph: (p) => call('graph', p),
  onboarding: (p) => call('onboarding', p),
  cards: (ids: number[]) => call('cards', ids),
  titleSearch: (p) => call('titleSearch', p),
  game: async (id: number) => {
    const row = catalog.prepare(`SELECT * FROM games WHERE id=?`).get(id) as any;
    if (!row) throw new Error('Jeu introuvable dans le catalogue local.');
    const [core, details] = await Promise.all([call('gameCore', id), fetchDetailsJson(catalog, row)]);
    const fresh = catalog.prepare(`SELECT * FROM games WHERE id=?`).get(id) as any;
    const detail = buildDetail(fresh, core, details, userState(id));
    detail.where = buildWhere(fresh, details?.source === 'steam' ? details.data : null, details?.source ?? '');
    detail.forYou = await call('forYou', id).catch(() => []);
    // configuration demandée : synthèse gardée dans le catalogue (filtre « tourne sur mon PC »)
    if (details?.source === 'steam') {
      const req = parseGameReq(details.data?.pc_requirements);
      const json = req ? JSON.stringify(req) : null;
      if (json !== fresh.req || !fresh.req_at) {
        catalog.prepare(`UPDATE games SET req=?, req_at=? WHERE id=?`).run(json, Date.now(), id);
        call('setReq', { id, req }).catch(() => undefined);
      }
      detail.compat = compatOf(req, getSettings().hardware);
    } else if (fresh.req) detail.compat = compatOf(JSON.parse(fresh.req), getSettings().hardware);
    userDb.prepare(`INSERT INTO history(ts, game_id, kind) VALUES(?,?,?)`).run(Date.now(), id, 'vu');
    userChanged();
    if (row.steam_appid && !row.concepts_at && getSettings().enrichReviews) sync.postMessage({ type: 'enrich', ids: [id] });
    return detail;
  },
  deals: (id: number) => {
    const row = catalog.prepare(`SELECT id, name, steam_appid FROM games WHERE id=?`).get(id) as any;
    return row ? dealsFor(catalog, row) : [];
  },
  userStates: (ids: number[]) => {
    const out: Record<number, UserGameState> = {};
    if (!ids?.length) return out;
    const rows = userDb.prepare(`SELECT * FROM ugames WHERE game_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as any[];
    for (const r of rows) out[r.game_id] = { favorite: !!r.favorite, wishlist: !!r.wishlist, done: !!r.done, playing: !!r.playing, hidden: !!r.hidden, owned: !!r.owned, rating: r.rating ?? null, liked: (r.liked ?? 0) as -1 | 0 | 1 };
    return out;
  },
  setUser: ({ id, patch }: { id: number; patch: Partial<UserGameState> }) => {
    const s = setUserState(id, patch);
    userChanged();
    return s;
  },
  userList: async ({ kind, offset = 0, limit = 60 }: { kind: string; offset?: number; limit?: number }) => {
    const where: Record<string, string> = {
      favoris: 'favorite=1', liste: 'wishlist=1', termines: 'done=1', encours: 'playing=1', masques: 'hidden=1', possedes: 'owned=1', notes: 'rating IS NOT NULL', aimes: 'liked=1',
    };
    const w = where[kind] ?? 'favorite=1';
    const order = kind === 'possedes' ? 'COALESCE(playtime,0) DESC' : kind === 'notes' ? 'rating DESC, updated_at DESC' : 'updated_at DESC';
    const total = (userDb.prepare(`SELECT COUNT(*) n FROM ugames WHERE ${w}`).get() as any).n;
    const rows = userDb.prepare(`SELECT game_id FROM ugames WHERE ${w} ORDER BY ${order} LIMIT ? OFFSET ?`).all(limit, offset) as any[];
    // les jeux masqués sont exclus de l'index : on les récupère quand même
    const ids = rows.map((r) => r.game_id);
    const cards = await call('cards', ids);
    return { total, items: cards };
  },
  history: async ({ limit = 80 }: { limit?: number }) => {
    const rows = userDb.prepare(`SELECT ts, game_id, kind FROM history ORDER BY ts DESC LIMIT ?`).all(limit * 3) as any[];
    const seen = new Set<string>();
    const uniq = rows.filter((r) => {
      const k = `${r.game_id}:${r.kind}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, limit);
    const cards = (await call('cards', [...new Set(uniq.map((r) => r.game_id))])) as any[];
    const byId = new Map(cards.map((c) => [c.id, c]));
    return uniq.filter((r) => byId.has(r.game_id)).map((r) => ({ ts: r.ts, kind: r.kind, game: byId.get(r.game_id) }));
  },
  clearHistory: () => {
    userDb.prepare(`DELETE FROM history WHERE kind='vu'`).run();
    userChanged();
  },
  logSearch: (q: string) => {
    if (q?.trim()) userDb.prepare(`INSERT INTO searches(ts, q) VALUES(?,?)`).run(Date.now(), q.trim().slice(0, 200));
  },
  recentSearches: () => {
    const rows = userDb.prepare(`SELECT q, MAX(ts) t FROM searches GROUP BY q ORDER BY t DESC LIMIT 8`).all() as any[];
    return rows.map((r) => r.q);
  },
  arcadiaStatus: () => ({ ...arcadiaInfo(ARCADIA_FILE), running: !!arcadiaRunning, last: arcadiaLast }),
  arcadiaImport: () => importArcadia(),
  importWishlist: (p?: { profile?: string }) => importWishlist(p?.profile),
  alerts: () => ({ items: listAlerts(userDb, 40), unread: unreadAlerts(userDb), checkedAt: (getSettings() as any).alertsAt ?? null }),
  alertsRead: () => {
    markAlertsRead(userDb);
    send('alerts:changed');
  },
  checkAlertsNow: async () => (await checkAlerts()).length,
  importLibrary: ({ kind, arg }: { kind: 'steam-local' | 'steam-online' | 'epic' | 'gog'; arg?: string }) => importLibrary(kind, arg),
  epicFree: async () => {
    const key = 'epic:free';
    const cached = catalog.prepare(`SELECT json, fetched_at FROM cache WHERE k=?`).get(key) as any;
    if (cached && Date.now() - cached.fetched_at < 6 * 3600_000) return JSON.parse(cached.json);
    const list = await epicFreeGames().catch(() => (cached ? JSON.parse(cached.json) : []));
    // rapprochement avec le catalogue local
    const byNorm = catalog.prepare(`SELECT id FROM games WHERE norm=? ORDER BY rev_count DESC LIMIT 1`);
    const out = list.map((g: any) => ({ ...g, gameId: (byNorm.get(normalizeTitle(g.title)) as any)?.id ?? null }));
    catalog.prepare(`INSERT OR REPLACE INTO cache(k, fetched_at, json) VALUES(?,?,?)`).run(key, Date.now(), JSON.stringify(out));
    return out;
  },
  openExternal: (url: string) => {
    if (/^https?:\/\//i.test(url)) return shell.openExternal(url);
    return false;
  },
  exportData: () => {
    const target = path.join(app.getPath('documents'), `atlas-export-${new Date().toISOString().slice(0, 10)}.json`);
    const data = {
      games: userDb.prepare(`SELECT * FROM ugames`).all(),
      settings: userDb.prepare(`SELECT * FROM settings`).all(),
      history: userDb.prepare(`SELECT * FROM history ORDER BY ts DESC LIMIT 5000`).all(),
    };
    fs.writeFileSync(target, JSON.stringify(data, null, 2));
    shell.showItemInFolder(target);
    return target;
  },
  appVersion: () => app.getVersion(),
  updateStatus: () => updateStatus(),
  checkUpdate: () => checkForUpdate(),
  installUpdate: () => installUpdate(() => { quitting = true; destroyTray(); }),
  windowControl: (action: 'min' | 'max' | 'close') => {
    if (!win) return;
    if (action === 'min') win.minimize();
    else if (action === 'max') (win.isMaximized() ? win.unmaximize() : win.maximize());
    else win.close();
  },
};

ipcMain.handle('api', async (_e, method: string, params: unknown) => {
  const h = api[method];
  if (!h) throw new Error(`API inconnue : ${method}`);
  return h(params);
});

/* --------------------------------------------------------------- fenêtre -- */
let quitting = false;
function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1060,
    minHeight: 680,
    backgroundColor: '#07070c',
    show: false,
    title: 'Atlas',
    icon: path.join(__dirname, '../../build/icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#d9d4c7', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const dev = process.env.LANTERNE_DEV_URL;
    if (dev && url.startsWith(dev)) return;
    if (!url.startsWith('file://')) {
      e.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });
  if (process.env.LANTERNE_DEV_URL) win.loadURL(process.env.LANTERNE_DEV_URL);
  else win.loadFile(path.join(__dirname, '../renderer/index.html'));
  win.on('closed', () => (win = null));
}

/** Ouvre (ou recrée) la fenêtre, éventuellement sur une fiche ou une page. */
function openWindow(target?: { game?: number; page?: string }) {
  if (sleepTimer) clearTimeout(sleepTimer);
  if (!win) {
    wakeEngine().then(() => send('catalog:changed', { kind: 'full' })).catch(() => undefined);
    createWindow();
    if (target) win!.webContents.once('did-finish-load', () => setTimeout(() => send('open', target), 900));
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (target) send('open', target);
}

/* ------------------------------------------------- zone de notification -- */
let tray: Tray | null = null;
function ensureTray() {
  if (tray) return;
  tray = new Tray(path.join(__dirname, '../../build/icon.ico'));
  tray.setToolTip('Atlas');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Ouvrir Atlas', click: () => openWindow() },
      { label: 'Vérifier les promos maintenant', click: () => checkAlerts().catch(() => undefined) },
      { type: 'separator' },
      { label: 'Quitter Atlas', click: () => { quitting = true; app.quit(); } },
    ]),
  );
  tray.on('click', () => openWindow());
}
function destroyTray() {
  tray?.destroy();
  tray = null;
}
function applyLoginItem(on: boolean) {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: ['--hidden'] });
}

app.on('second-instance', () => openWindow());

app.whenReady().then(async () => {
  protocol.handle('limg', async (req) => {
    const u = new URL(req.url).searchParams.get('u');
    if (!u) return new Response(null, { status: 400 });
    let target: URL;
    try {
      target = new URL(u);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (target.protocol !== 'https:' || !IMG_HOSTS.test(target.hostname)) return new Response(null, { status: 403 });
    const buf = await getImage(target.toString());
    if (!buf) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(buf), { headers: { 'content-type': sniffType(buf), 'cache-control': 'max-age=31536000', 'access-control-allow-origin': '*' } });
  });
  // CSP stricte pour le rendu
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    if (details.url.startsWith('file://') || (process.env.LANTERNE_DEV_URL && details.url.startsWith(process.env.LANTERNE_DEV_URL))) {
      cb({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self' limg:; img-src 'self' limg: data: blob:; media-src https: blob:; connect-src 'self' limg: https: ws://localhost:5199; style-src 'self' 'unsafe-inline'; script-src 'self'" +
              (process.env.LANTERNE_DEV_URL ? " 'unsafe-inline' 'unsafe-eval'" : '') + "; frame-src https://www.youtube-nocookie.com https://www.youtube.com; font-src 'self' data:",
          ],
        },
      });
    } else cb({ responseHeaders: details.responseHeaders });
  });
  if (startHidden) {
    // ouverture de session : pas de fenêtre ni de moteur, seulement le suivi en arrière-plan
    engineSleeping = true;
  } else {
    startEngine();
    createWindow();
  }
  if (getSettings().keepInTray || startHidden) ensureTray();
  applyLoginItem(getSettings().launchAtLogin);
  // matériel : la dernière détection sert tout de suite, une nouvelle lecture suit en arrière-plan
  const knownHw = getSettings().hardware;
  if (knownHw && !startHidden) call('setHardware', knownHw).catch(() => undefined);
  setTimeout(() => {
    detectHardware()
      .then((hw) => {
        setSettings({ hardware: hw });
        return engineSleeping ? undefined : call('setHardware', hw);
      })
      .catch((e) => console.error('[matériel]', e));
  }, knownHw ? 15_000 : 2000);
  if (!startHidden)
    loadEngineIndex().then((r) => {
      console.log(`[moteur] index chargé (${r.source === 'disk' ? 'copie sur disque' : 'catalogue'}) : ${r.n} jeux en ${r.ms} ms (${r.emb} vecteurs)`);
      send('catalog:changed', { kind: 'full' });
    });
  scheduleEnrichQueue(startHidden ? 120_000 : 20_000);
  startSync();
  watchArcadia();
  initUpdater(path.join(DATA.root, 'mises-a-jour'), (u) => {
    send('update:status', u);
    // fenêtre fermée (Atlas dans la zone de notification) : on prévient une fois par version
    if (u.state === 'ready' && !win && u.version && (getSettings() as any).updateNotified !== u.version) {
      setSettings({ updateNotified: u.version } as any);
      notify(`Atlas ${u.version} est prêt`, 'Ouvrez Atlas pour passer à la nouvelle version (elle s’installera aussi quand vous quitterez Atlas).', {});
    }
  });
  setTimeout(() => pruneImageCache().catch(() => undefined), 60_000);
  // alertes (promos, sorties) : peu après le démarrage, puis toutes les 4 h
  setTimeout(() => checkAlerts().catch((e) => console.error('[alertes]', e)), 3 * 60_000);
  setInterval(() => checkAlerts().catch((e) => console.error('[alertes]', e)), 4 * 3600_000);
  // première fois : la liste de souhaits du compte Steam de ce PC est importée d'office (une seule tentative)
  setTimeout(() => {
    const s = getSettings() as Settings & { wishlistAutoTried?: boolean };
    if (s.wishlistSteamId || s.wishlistAutoTried) return;
    setSettings({ wishlistAutoTried: true } as any);
    importWishlist().catch((e) => console.log('[souhaits]', e.message));
  }, 30_000);
  // liste de souhaits Steam suivie : relue une fois par jour
  setInterval(() => {
    const s = getSettings();
    if (s.wishlistSteamId && Date.now() - (s.wishlistAt ?? 0) > 20 * 3600_000) importWishlist().catch((e) => console.error('[souhaits]', e.message));
  }, 3600_000).unref();
  // la liste des avis prioritaires suit l'évolution du profil et des concepts déjà lus
  setInterval(() => scheduleEnrichQueue(0), 3 * 3600_000).unref();
  // synchronisation incrémentale toutes les 6 h si l'application reste ouverte
  setInterval(() => {
    if (getSettings().autoSync) sync.postMessage({ type: 'start', mode: 'auto', enrich: getSettings().enrichReviews });
  }, 6 * 3600_000);
});

app.on('before-quit', () => {
  quitting = true;
  try {
    sync?.postMessage({ type: 'stopEnrichment' });
  } catch {
    /* ignore */
  }
});
app.on('window-all-closed', () => {
  // fenêtre fermée : Atlas reste dans la zone de notification pour les alertes (si c'est réglé ainsi)
  if (!quitting && getSettings().keepInTray) {
    ensureTray();
    const s = getSettings() as Settings & { trayHintShown?: boolean };
    if (!s.trayHintShown) {
      setSettings({ trayHintShown: true } as any);
      notify('Atlas reste à l’écoute', 'Atlas continue en arrière-plan pour vous prévenir des promos et des sorties. Clic droit sur son icône pour le quitter.', {});
    }
    scheduleEngineSleep();
    return;
  }
  quitting = true;
  app.quit();
});
