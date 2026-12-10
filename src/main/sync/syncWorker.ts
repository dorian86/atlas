// Worker de synchronisation : construit et tient à jour le catalogue local.
// Tourne dans un thread séparé pour ne jamais bloquer l'interface.
import { parentPort, workerData } from 'node:worker_threads';
import type Database from 'better-sqlite3';
import { openCatalog, getMeta, setMeta, SRC, NON_STEAM_BASE, normalizeTitle, packTags, parseTags } from '../db/catalog';
import { steamTagList, steamQueryPage, steamItemToRow, steamReviewTexts, steamGetItems, steamAppDetails, type SteamRow } from '../sources/steam';
import { parseGameReq } from '../../shared/compat';
import {
  gogCatalogPage, gogToRow, GOG_TAG_TO_STEAM, gamePassPcIds, msProducts, msToRow, MS_CATEGORY_TO_STEAM,
  wikidataPropertyFast, wikidataWebsites, WD_PROPS, itchBrowse, ITCH_TAG_PAGES, ITCH_GENRE_TO_STEAM, steamSpyAllPage,
} from '../sources/others';
import { fetchText } from '../net/http';
import { embed, quantize, unloadEmbedder, EMB_MODEL } from '../engine/embedder';
import { extractConcepts } from '../engine/conceptExtract';
import { TAG_LABEL_FR, isAdultContent } from '../../shared/taxonomy';
import type { SyncStatus } from '../../shared/types';

const { catalogPath, modelsDir } = workerData as { catalogPath: string; modelsDir: string };
const db = openCatalog(catalogPath);

const DAY = 86400_000;
const status: SyncStatus = {
  phase: 'Prêt',
  running: false,
  progress: 0,
  detail: '',
  counts: { games: 0, withTags: 0, embedded: 0, enriched: 0, sources: {} },
  lastFullSync: Number(getMeta(db, 'steam_full_done')) || null,
  lastIncremental: Number(getMeta(db, 'steam_incr_done')) || null,
  embeddingsReady: false,
  errors: [],
};

let paused = false;
// l'utilisateur se sert d’Atlas : le calcul de fond lui laisse la priorité
let userActive = false;
let stopEnrichment = false;
const priorityEnrich: number[] = [];
// jeux proches de votre profil (calculés par le moteur) : leurs avis sont lus avant les autres
let profileQueue: number[] = [];

function post(type: string, extra: Record<string, unknown> = {}) {
  parentPort?.postMessage({ type, ...extra });
}
let lastPost = 0;
function report(phase: string, progress: number, detail = '', force = false) {
  status.phase = phase;
  status.progress = progress;
  status.detail = detail;
  const now = Date.now();
  if (force || now - lastPost > 700) {
    lastPost = now;
    // le comptage parcourt toute la table : au plus toutes les 30 s
    if (force || now - lastCount > 30_000) refreshCounts();
    post('status', { status });
  }
}
let lastCount = 0;
function refreshCounts() {
  lastCount = Date.now();
  const c = db.prepare(`SELECT COUNT(*) n, SUM(tags IS NOT NULL AND tags<>'') t, SUM(concepts_at IS NOT NULL) e FROM games`).get() as any;
  const e = db.prepare(`SELECT COUNT(*) n FROM emb`).get() as any;
  status.counts.games = c.n ?? 0;
  status.counts.withTags = c.t ?? 0;
  status.counts.enriched = c.e ?? 0;
  status.counts.embedded = e.n ?? 0;
  status.counts.profileQueue = profileQueue.length;
  const s = db.prepare(`SELECT SUM(sources&1>0) steam, SUM(sources&2>0) gog, SUM(gamepass>0) gamepass, SUM(sources&16>0) itch, SUM(sources&32>0) wikidata, SUM(epic_slug IS NOT NULL) epic FROM games`).get() as any;
  status.counts.sources = s;
  // gardés pour le prochain démarrage : l'interface les affiche avant le premier comptage
  try {
    setMeta(db, 'counts_cache', JSON.stringify(status.counts));
  } catch {
    /* catalogue occupé : ce sera pour la prochaine fois */
  }
}
function logError(where: string, e: unknown) {
  const msg = `${where} : ${e instanceof Error ? e.message : String(e)}`;
  status.errors = [msg, ...status.errors].slice(0, 12);
  post('log', { msg });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitIfPaused() {
  while (paused) await sleep(500);
}

/* ------------------------------------------------------------ Upserts -- */

const upsertSteam = db.prepare(`
  INSERT INTO games (id, steam_appid, name, norm, short_desc, devs, pubs, franchise, release_ts, coming_soon, release_text, is_free,
    price, price_initial, discount, rev_count, rev_pct, rev_count_fr, tags, cats, controller, deck, platforms, langs, descriptors,
    assets, adult, software, sources, updated_at)
  VALUES (@id, @steam_appid, @name, @norm, @short_desc, @devs, @pubs, @franchise, @release_ts, @coming_soon, @release_text, @is_free,
    @price, @price_initial, @discount, @rev_count, @rev_pct, @rev_count_fr, @tags, @cats, @controller, @deck, @platforms, @langs,
    @descriptors, @assets, @adult, @software, 1, @now)
  ON CONFLICT(id) DO UPDATE SET name=excluded.name, norm=excluded.norm, short_desc=excluded.short_desc, devs=excluded.devs,
    pubs=excluded.pubs, franchise=excluded.franchise, release_ts=excluded.release_ts, coming_soon=excluded.coming_soon,
    release_text=excluded.release_text, is_free=excluded.is_free, price=excluded.price, price_initial=excluded.price_initial,
    discount=excluded.discount, rev_count=excluded.rev_count, rev_pct=excluded.rev_pct, rev_count_fr=excluded.rev_count_fr,
    tags=excluded.tags, cats=excluded.cats, controller=excluded.controller, deck=excluded.deck, platforms=excluded.platforms,
    langs=excluded.langs, descriptors=excluded.descriptors, assets=excluded.assets, adult=excluded.adult, software=excluded.software,
    sources=games.sources|1, updated_at=excluded.updated_at
`);
const ftsDel = db.prepare(`DELETE FROM games_fts WHERE rowid=?`);
const ftsIns = db.prepare(`INSERT INTO games_fts(rowid, name, devs) VALUES(?,?,?)`);
function ftsUpsert(id: number, name: string, devs: string | null) {
  ftsDel.run(id);
  let d = '';
  try {
    d = (JSON.parse(devs ?? '[]') as string[]).join(' ');
  } catch {
    /* ignore */
  }
  ftsIns.run(id, name, d);
}

const saveSteamRows = db.transaction((rows: SteamRow[]) => {
  const now = Date.now();
  for (const r of rows) {
    upsertSteam.run({ ...r, now });
    ftsUpsert(r.id, r.name, r.devs);
  }
});

function nextNonSteamId(): number {
  const r = db.prepare(`SELECT MAX(id) m FROM games WHERE id >= ?`).get(NON_STEAM_BASE) as { m: number | null };
  return Math.max(NON_STEAM_BASE, (r.m ?? NON_STEAM_BASE - 1) + 1);
}

/** Index titre normalisé → jeux, pour rapprocher les boutiques sans créer de doublons. */
function buildNormIndex() {
  const m = new Map<string, { id: number; year: number | null; rev: number }[]>();
  for (const r of db.prepare(`SELECT id, norm, release_ts, rev_count FROM games`).iterate() as Iterable<any>) {
    if (!r.norm) continue;
    const arr = m.get(r.norm) ?? [];
    arr.push({ id: r.id, year: r.release_ts ? new Date(r.release_ts * 1000).getUTCFullYear() : null, rev: r.rev_count ?? 0 });
    m.set(r.norm, arr);
  }
  return m;
}
function matchByTitle(idx: ReturnType<typeof buildNormIndex>, norm: string, releaseTs: number | null): number | null {
  const c = idx.get(norm);
  if (!c?.length) return null;
  const y = releaseTs ? new Date(releaseTs * 1000).getUTCFullYear() : null;
  // les dates varient d'une boutique à l'autre (portages, sorties PC tardives) :
  // l'année ne sert qu'à départager plusieurs homonymes
  const steamFirst = (a: { id: number }, b: { id: number }) => (a.id < NON_STEAM_BASE ? 0 : 1) - (b.id < NON_STEAM_BASE ? 0 : 1);
  if (y == null) return [...c].sort((a, b) => steamFirst(a, b) || b.rev - a.rev)[0].id;
  const near = c.filter((x) => x.year == null || Math.abs(x.year - y) <= 1);
  if (near.length) return near.sort((a, b) => steamFirst(a, b) || b.rev - a.rev)[0].id;
  if (c.length === 1) return c[0].id;
  const close = c.filter((x) => x.year != null && Math.abs(x.year - y) <= 4).sort((a, b) => Math.abs(a.year! - y) - Math.abs(b.year! - y) || b.rev - a.rev);
  return close[0]?.id ?? null;
}

/** Recalcule les titres normalisés quand la règle de normalisation évolue. */
const NORM_VERSION = '2';
function migrateNorms() {
  if (getMeta(db, 'norm_version') === NORM_VERSION) return;
  const upd = db.prepare(`UPDATE games SET norm=? WHERE id=?`);
  db.transaction(() => {
    for (const r of db.prepare(`SELECT id, name, norm FROM games`).all() as any[]) {
      const n = normalizeTitle(r.name ?? '');
      if (n !== r.norm) upd.run(n, r.id);
    }
  })();
  setMeta(db, 'norm_version', NORM_VERSION);
}

/** Recalcule l'indicateur « adulte » quand la règle évolue. */
const ADULT_VERSION = '2';
function migrateAdult() {
  if (getMeta(db, 'adult_version') === ADULT_VERSION) return;
  const upd = db.prepare(`UPDATE games SET adult=? WHERE id=?`);
  db.transaction(() => {
    for (const r of db.prepare(`SELECT id, descriptors, tags, adult FROM games WHERE steam_appid IS NOT NULL`).all() as any[]) {
      const d = String(r.descriptors ?? '').split(',').filter(Boolean).map(Number);
      const a = isAdultContent(d, parseTags(r.tags)) ? 1 : 0;
      if (a !== r.adult) upd.run(a, r.id);
    }
  })();
  setMeta(db, 'adult_version', ADULT_VERSION);
}

/** Fusionne dans la fiche Steam les jeux découverts ailleurs (GOG, Game Pass, Wikidata, itch) qui sont en fait les mêmes. */
const MERGE_COLS = ['gog_id', 'gog_slug', 'ms_id', 'epic_slug', 'itch_url', 'wikidata', 'ubisoft_id', 'bnet_id', 'humble_id', 'website', 'hltb_id', 'gog_rating', 'gog_reviews'];
let mergeStmts: { merge: Database.Statement; moveExt: Database.Statement; del: Database.Statement; delEmb: Database.Statement } | null = null;
function mergeInto(oldId: number, newId: number) {
  if (!mergeStmts) {
  const cols = new Set((db.prepare(`PRAGMA table_info(games)`).all() as any[]).map((c) => c.name));
  const mcols = MERGE_COLS.filter((c) => cols.has(c));
  const setSql = mcols.map((c) => `${c}=COALESCE(${c}, (SELECT ${c} FROM games WHERE id=@old))`).join(', ');
  const merge = db.prepare(`UPDATE games SET ${setSql}, gamepass=MAX(gamepass, (SELECT gamepass FROM games WHERE id=@old)),
      sources=sources | (SELECT sources FROM games WHERE id=@old) WHERE id=@new`);
  const moveExt = db.prepare(`UPDATE OR REPLACE ext SET game_id=? WHERE game_id=?`);
  const del = db.prepare(`DELETE FROM games WHERE id=?`);
  const delEmb = db.prepare(`DELETE FROM emb WHERE id=?`);
  mergeStmts = { merge, moveExt, del, delEmb };
  }
  const m = mergeStmts;
  m.merge.run({ old: oldId, new: newId });
  m.moveExt.run(newId, oldId);
  m.del.run(oldId);
  m.delEmb.run(oldId);
  ftsDel.run(oldId);
}

function mergeDuplicates() {
  const idx = buildNormIndex();
  let merged = 0;
  db.transaction(() => {
    for (const r of db.prepare(`SELECT id, norm, release_ts FROM games WHERE id >= ? AND norm IS NOT NULL AND norm != ''`).all(NON_STEAM_BASE) as any[]) {
      const c = (idx.get(r.norm) ?? []).filter((x) => x.id < NON_STEAM_BASE);
      if (!c.length) continue;
      const y = r.release_ts ? new Date(r.release_ts * 1000).getUTCFullYear() : null;
      let target = c.sort((a, b) => b.rev - a.rev)[0];
      if (y != null && c.length > 1) {
        const near = c.filter((x) => x.year != null && Math.abs(x.year - y) <= 4).sort((a, b) => Math.abs(a.year! - y) - Math.abs(b.year! - y));
        if (near.length) target = near[0];
      }
      mergeInto(r.id, target.id);
      merged++;
    }
  })();
  if (merged) post('log', { msg: `${merged} doublons fusionnés` });
  return merged;
}

/* ------------------------------------------------------------- Phases -- */

async function syncTags() {
  report('Tags Steam', 0, 'Récupération de la liste des tags', true);
  const [fr, en] = await Promise.all([steamTagList('french'), steamTagList('english')]);
  const enMap = new Map(en.map((t) => [t.tagid, t.name]));
  const ins = db.prepare(`INSERT OR REPLACE INTO tags(id, name_fr, name_en) VALUES(?,?,?)`);
  db.transaction(() => {
    for (const t of fr) ins.run(t.tagid, TAG_LABEL_FR[t.tagid] ?? t.name.trim(), enMap.get(t.tagid)?.trim() ?? t.name);
  })();
}

async function syncSteamFull() {
  let start = Number(getMeta(db, 'steam_full_cursor')) || 0;
  const pageSize = 1000;
  let total = Number(getMeta(db, 'steam_total')) || 200000;
  report('Catalogue Steam', start / total, `${start.toLocaleString('fr-FR')} jeux parcourus`, true);
  for (;;) {
    await waitIfPaused();
    let page;
    try {
      page = await steamQueryPage({ start, count: pageSize, sort: 2 });
    } catch (e) {
      logError('Steam', e);
      await sleep(15000);
      continue;
    }
    total = page.total || total;
    setMeta(db, 'steam_total', total);
    const rows = page.items.map(steamItemToRow).filter((r): r is SteamRow => !!r);
    saveSteamRows(rows);
    start += pageSize;
    setMeta(db, 'steam_full_cursor', start);
    report('Catalogue Steam', Math.min(1, start / total), `${Math.min(start, total).toLocaleString('fr-FR')} / ${total.toLocaleString('fr-FR')} jeux`);
    if (page.items.length < pageSize || start >= total) break;
  }
  setMeta(db, 'steam_full_cursor', 0);
  setMeta(db, 'steam_full_done', Date.now());
  status.lastFullSync = Date.now();
  post('catalogChanged');
}

async function syncSteamIncremental() {
  // nouveautés, prochaines sorties, meilleures ventes : prix et avis à jour
  const plans: { sort: number; pages: number; coming?: boolean; label: string }[] = [
    { sort: 20, pages: 3, label: 'Nouveautés' },
    { sort: 11, pages: 2, label: 'Meilleures ventes' },
    { sort: 10, pages: 2, label: 'Tendances' },
    { sort: 0, pages: 4, coming: true, label: 'Prochaines sorties' },
  ];
  let i = 0;
  const totalPages = plans.reduce((a, p) => a + p.pages, 0);
  for (const p of plans) {
    for (let k = 0; k < p.pages; k++) {
      await waitIfPaused();
      try {
        const page = await steamQueryPage({ start: k * 1000, count: 1000, sort: p.sort, comingSoonOnly: p.coming });
        saveSteamRows(page.items.map(steamItemToRow).filter((r): r is SteamRow => !!r));
      } catch (e) {
        logError(`Steam (${p.label})`, e);
      }
      report('Mise à jour Steam', ++i / totalPages, p.label);
    }
  }
  setMeta(db, 'steam_incr_done', Date.now());
  status.lastIncremental = Date.now();
  post('catalogChanged');
}

function mapTagNames(names: string[], table: Record<string, number>): string {
  const seen = new Set<number>();
  const out: { id: number; w: number }[] = [];
  names.forEach((n, i) => {
    const id = table[n] ?? table[n.toLowerCase()];
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push({ id, w: Math.max(50, 500 - i * 40) });
    }
  });
  return packTags(out);
}

async function syncGog() {
  report('GOG', 0, 'Catalogue GOG', true);
  const idx = buildNormIndex();
  let page = 1;
  let pages = 1;
  let nextId = nextNonSteamId();
  const linkExt = db.prepare(`INSERT OR REPLACE INTO ext(source, ext_id, game_id) VALUES('gog', ?, ?)`);
  const findExt = db.prepare(`SELECT game_id FROM ext WHERE source='gog' AND ext_id=?`);
  const upd = db.prepare(`UPDATE games SET gog_id=?, gog_slug=?, gog_rating=?, gog_reviews=?, sources=sources|2 WHERE id=?`);
  const insNew = db.prepare(`INSERT INTO games (id, gog_id, gog_slug, name, norm, devs, pubs, release_ts, is_free, price, price_initial, discount,
      gog_rating, gog_reviews, tags, assets, sources, controller, updated_at, short_desc, platforms)
    VALUES (@id, @gog_id, @gog_slug, @name, @norm, @devs, @pubs, @release_ts, @is_free, @price, @price_initial, @discount, @gog_rating,
      @gog_reviews, @tags, @assets, 2, @controller, @now, NULL, 1)
    ON CONFLICT(id) DO UPDATE SET price=excluded.price, price_initial=excluded.price_initial, discount=excluded.discount,
      gog_rating=excluded.gog_rating, gog_reviews=excluded.gog_reviews, tags=excluded.tags, assets=excluded.assets, updated_at=excluded.updated_at`);
  do {
    await waitIfPaused();
    let res;
    try {
      res = await gogCatalogPage(page);
    } catch (e) {
      logError('GOG', e);
      break;
    }
    pages = res.pages;
    db.transaction(() => {
      for (const p of res.products) {
        const g = gogToRow(p);
        if (!g.name) continue;
        const known = findExt.get(g.gog_id) as { game_id: number } | undefined;
        const match = known?.game_id ?? matchByTitle(idx, g.norm, g.release_ts);
        if (match && match < NON_STEAM_BASE) {
          upd.run(g.gog_id, g.gog_slug, g.gog_rating, g.gog_reviews, match);
          linkExt.run(g.gog_id, match);
        } else {
          const id = match ?? nextId++;
          insNew.run({
            ...g,
            id,
            tags: mapTagNames(g.tagNames, GOG_TAG_TO_STEAM),
            assets: JSON.stringify({ u: { p: g.cover, hero: g.banner, c: g.banner, h: g.banner, logo: g.logo }, shots: g.screenshots }),
            controller: g.features.includes('controller_support') ? 2 : 0,
            now: Date.now(),
          });
          linkExt.run(g.gog_id, id);
          ftsUpsert(id, g.name, g.devs);
        }
      }
    })();
    report('GOG', page / Math.max(pages, 1), `Page ${page} / ${pages}`);
    page++;
  } while (page <= pages);
  setMeta(db, 'gog_done', Date.now());
}

async function syncGamePass() {
  report('PC Game Pass', 0, 'Liste des jeux inclus', true);
  let ids: string[];
  try {
    ids = await gamePassPcIds();
  } catch (e) {
    logError('Game Pass', e);
    return;
  }
  const idx = buildNormIndex();
  let nextId = nextNonSteamId();
  db.prepare(`UPDATE games SET gamepass=0 WHERE gamepass=1`).run();
  const setGp = db.prepare(`UPDATE games SET gamepass=1, ms_id=COALESCE(ms_id, ?), sources=sources|4 WHERE id=?`);
  const findExt = db.prepare(`SELECT game_id FROM ext WHERE source='ms' AND ext_id=?`);
  const linkExt = db.prepare(`INSERT OR REPLACE INTO ext(source, ext_id, game_id) VALUES('ms', ?, ?)`);
  const insNew = db.prepare(`INSERT INTO games (id, ms_id, name, norm, short_desc, devs, pubs, release_ts, tags, assets, gamepass, sources,
      rev_count, rev_pct, updated_at, platforms)
    VALUES (@id, @ms_id, @name, @norm, @short_desc, @devs, @pubs, @release_ts, @tags, @assets, 1, 4, @rev_count, @rev_pct, @now, 1)
    ON CONFLICT(id) DO UPDATE SET gamepass=1, short_desc=COALESCE(games.short_desc, excluded.short_desc), assets=COALESCE(games.assets, excluded.assets)`);
  for (let i = 0; i < ids.length; i += 20) {
    await waitIfPaused();
    let prods: any[] = [];
    try {
      prods = await msProducts(ids.slice(i, i + 20));
    } catch (e) {
      logError('Microsoft Store', e);
      continue;
    }
    db.transaction(() => {
      for (const p of prods) {
        const r = msToRow(p);
        if (!r.name) continue;
        const known = findExt.get(r.ms_id) as { game_id: number } | undefined;
        const tm = matchByTitle(idx, r.norm, r.release_ts) ?? (r.altNorm ? matchByTitle(idx, r.altNorm, r.release_ts) : null);
        let match = tm != null && tm < NON_STEAM_BASE ? tm : known?.game_id ?? tm;
        if (known && known.game_id >= NON_STEAM_BASE && match != null && match < NON_STEAM_BASE && known.game_id !== match) mergeInto(known.game_id, match);
        if (match != null && !db.prepare(`SELECT 1 FROM games WHERE id=?`).get(match)) match = null;
        if (match) {
          setGp.run(r.ms_id, match);
          linkExt.run(r.ms_id, match);
          if (match >= NON_STEAM_BASE) db.prepare(`UPDATE games SET short_desc=COALESCE(short_desc, ?) WHERE id=?`).run(r.short_desc, match);
        } else {
          const id = nextId++;
          const tags = mapTagNames(r.cats, MS_CATEGORY_TO_STEAM);
          insNew.run({
            ...r,
            id,
            tags,
            assets: JSON.stringify({ u: { p: r.cover, hero: r.banner, c: r.capsule, h: r.capsule, logo: r.logo }, shots: r.screenshots }),
            rev_count: r.rating?.count ?? 0,
            rev_pct: r.rating?.count ? Math.round((r.rating.avg / 5) * 100) : null,
            now: Date.now(),
          });
          linkExt.run(r.ms_id, id);
          ftsUpsert(id, r.name, r.devs);
        }
      }
    })();
    report('PC Game Pass', Math.min(1, (i + 20) / ids.length), `${Math.min(i + 20, ids.length)} / ${ids.length} jeux`);
  }
  setMeta(db, 'gamepass_done', Date.now());
}

async function syncWikidata() {
  report('Wikidata', 0, 'Identifiants entre boutiques', true);
  const byItem = new Map<string, Record<string, string>>();
  const keys = Object.keys(WD_PROPS);
  let k = 0;
  for (const key of keys) {
    await waitIfPaused();
    try {
      // P856 (site officiel) existe sur des millions d'éléments : requête restreinte aux jeux Steam
      const rows = key === 'website' ? await wikidataWebsites() : await wikidataPropertyFast(WD_PROPS[key]);
      for (const [q, v] of rows) {
        const o = byItem.get(q) ?? {};
        if (!o[key]) o[key] = v;
        byItem.set(q, o);
      }
    } catch (e) {
      logError(`Wikidata (${key})`, e);
    }
    report('Wikidata', ++k / (keys.length + 1), `Propriété ${key}`);
  }
  const upd = db.prepare(`UPDATE games SET wikidata=?, epic_slug=COALESCE(?, epic_slug), ubisoft_id=COALESCE(?, ubisoft_id),
      bnet_id=COALESCE(?, bnet_id), itch_url=COALESCE(itch_url, ?), humble_id=COALESCE(?, humble_id), hltb_id=COALESCE(?, hltb_id),
      website=COALESCE(?, website), ms_id=COALESCE(ms_id, ?), gog_id=COALESCE(gog_id, ?), sources=sources|32 WHERE steam_appid=?`);
  db.transaction(() => {
    for (const [q, o] of byItem) {
      if (!o.steam) continue;
      const appid = Number(o.steam);
      if (!appid) continue;
      upd.run(q, o.epic ?? null, o.ubisoft ?? null, o.bnet ?? null, o.itch ?? null, o.humble ?? null, o.hltb ?? null, o.website ?? null,
        o.msstore ?? null, o.gog ?? null, appid);
    }
  })();
  // Jeux PC hors Steam (Battle.net, Ubisoft, Epic…) : informations de base depuis Wikidata
  try {
    await wikidataNonSteam();
  } catch (e) {
    logError('Wikidata (jeux hors Steam)', e);
  }
  setMeta(db, 'wikidata_done', Date.now());
}

const WD_GENRE_TO_STEAM: Record<string, number> = {
  'first-person shooter': 1663, 'role-playing video game': 122, 'action role-playing game': 4231, 'real-time strategy': 1676,
  'massively multiplayer online role-playing game': 1754, 'multiplayer online battle arena': 1718, 'battle royale game': 176981,
  'action-adventure game': 4106, 'adventure game': 21, 'action game': 19, 'strategy video game': 9, 'platform game': 1625,
  'survival horror': 3978, 'horror video game': 1667, 'racing video game': 699, 'sports video game': 701, 'fighting game': 1743,
  'collectible card game': 9271, 'digital collectible card game': 9271, 'hero shooter': 620519, 'puzzle video game': 1664,
  'open world': 1695, 'hack and slash': 1646, 'tactical shooter': 1708, 'third-person shooter': 3814, 'stealth game': 1687,
  'simulation video game': 599, 'city-building game': 4328, 'roguelike': 1716, 'metroidvania': 1628, 'visual novel': 3799,
  'turn-based strategy': 1741, 'survival game': 1662, 'sandbox game': 3810, 'tower defense': 1645,
};

async function wikidataNonSteam() {
  const q = `SELECT ?item (SAMPLE(?l) AS ?label) (SAMPLE(?epic) AS ?e) (SAMPLE(?ubi) AS ?u) (SAMPLE(?bnet) AS ?b) (SAMPLE(?ms) AS ?m)
    (MIN(?date) AS ?d) (SAMPLE(?web) AS ?w) (GROUP_CONCAT(DISTINCT ?gl; separator="|") AS ?genres) (SAMPLE(?devl) AS ?dev) WHERE {
    { ?item wdt:P6278 ?epic } UNION { ?item wdt:P8268 ?ubi } UNION { ?item wdt:P13193 ?bnet }
    FILTER NOT EXISTS { ?item wdt:P1733 [] }
    OPTIONAL { ?item rdfs:label ?l FILTER(LANG(?l) IN ("fr","en","mul")) }
    OPTIONAL { ?item wdt:P5885 ?ms }
    OPTIONAL { ?item wdt:P577 ?date }
    OPTIONAL { ?item wdt:P856 ?web }
    OPTIONAL { ?item wdt:P136 ?g . ?g rdfs:label ?gl FILTER(LANG(?gl)="en") }
    OPTIONAL { ?item wdt:P178 ?dv . ?dv rdfs:label ?devl FILTER(LANG(?devl) IN ("en","mul")) }
  } GROUP BY ?item`;
  const txt = await fetchText(`https://query.wikidata.org/sparql?query=${encodeURIComponent(q)}`, {
    headers: { Accept: 'application/sparql-results+json' },
    timeoutMs: 90000,
  });
  const rows = JSON.parse(txt.replace(/[\x00-\x1f]/g, " ")).results?.bindings ?? [];
  const idx = buildNormIndex();
  let nextId = nextNonSteamId();
  const findExt = db.prepare(`SELECT game_id FROM ext WHERE source='wd' AND ext_id=?`);
  const linkExt = db.prepare(`INSERT OR REPLACE INTO ext(source, ext_id, game_id) VALUES('wd', ?, ?)`);
  const updLinks = db.prepare(`UPDATE games SET wikidata=?, epic_slug=COALESCE(epic_slug, ?), ubisoft_id=COALESCE(ubisoft_id, ?),
     bnet_id=COALESCE(bnet_id, ?), website=COALESCE(website, ?), ms_id=COALESCE(ms_id, ?), sources=sources|32 WHERE id=?`);
  const ins = db.prepare(`INSERT INTO games (id, wikidata, name, norm, devs, pubs, release_ts, tags, epic_slug, ubisoft_id, bnet_id, website,
      ms_id, sources, updated_at, platforms) VALUES (@id, @wikidata, @name, @norm, @devs, '[]', @release_ts, @tags, @epic, @ubi, @bnet, @web, @ms, 32, @now, 1)`);
  db.transaction(() => {
    for (const b of rows) {
      const name = b.label?.value;
      if (!name || /^Q\d+$/.test(name)) continue;
      const qid = String(b.item.value).split('/').pop()!;
      const d = b.d?.value ? Math.round(Date.parse(b.d.value) / 1000) : null;
      const norm = normalizeTitle(name);
      const known = findExt.get(qid) as { game_id: number } | undefined;
      const match = known?.game_id ?? matchByTitle(idx, norm, d);
      if (match) {
        updLinks.run(qid, b.e?.value ?? null, b.u?.value ?? null, b.b?.value ?? null, b.w?.value ?? null, b.m?.value ?? null, match);
        linkExt.run(qid, match);
        continue;
      }
      const genres = String(b.genres?.value ?? '').split('|').filter(Boolean);
      const id = nextId++;
      ins.run({
        id, wikidata: qid, name, norm, devs: JSON.stringify(b.dev?.value ? [b.dev.value] : []), release_ts: d,
        tags: mapTagNames(genres, WD_GENRE_TO_STEAM), epic: b.e?.value ?? null, ubi: b.u?.value ?? null, bnet: b.b?.value ?? null,
        web: b.w?.value ?? null, ms: b.m?.value ?? null, now: Date.now(),
      });
      linkExt.run(qid, id);
      ftsUpsert(id, name, JSON.stringify(b.dev?.value ? [b.dev.value] : []));
    }
  })();
}

async function syncItch() {
  report('itch.io', 0, 'Jeux indépendants les mieux notés', true);
  const found = new Map<string, { g: Awaited<ReturnType<typeof itchBrowse>>[number]; tags: Map<number, number> }>();
  const pagesTop = 30;
  const tagPages = 2;
  const total = pagesTop + ITCH_TAG_PAGES.length * tagPages;
  let done = 0;
  const add = (list: Awaited<ReturnType<typeof itchBrowse>>, tag: number, w: number) => {
    for (const g of list) {
      const e = found.get(g.itchId) ?? { g, tags: new Map() };
      if (tag) e.tags.set(tag, Math.max(e.tags.get(tag) ?? 0, w));
      const gt = g.genre ? ITCH_GENRE_TO_STEAM[g.genre] : 0;
      if (gt) e.tags.set(gt, Math.max(e.tags.get(gt) ?? 0, 450));
      found.set(g.itchId, e);
    }
  };
  for (let p = 1; p <= pagesTop; p++) {
    await waitIfPaused();
    try {
      add(await itchBrowse('games/top-rated/platform-windows', p), 0, 0);
    } catch (e) {
      logError('itch.io', e);
      break;
    }
    report('itch.io', ++done / total, `Meilleures notes, page ${p}`);
  }
  flushItch(found);
  let refused = 0;
  for (const [slug, tag] of ITCH_TAG_PAGES) {
    if (refused >= 4) break;
    for (let p = 1; p <= tagPages; p++) {
      await waitIfPaused();
      try {
        add(await itchBrowse(`games/top-rated/tag-${slug}`, p), tag, 400 - p * 50);
        refused = 0;
      } catch (e) {
        logError('itch.io', e);
        if (++refused >= 4) break;
      }
      report('itch.io', ++done / total, `Tag ${slug}`);
    }
  }
  flushItch(found);
  setMeta(db, 'itch_done', Date.now());
}

function flushItch(found: Map<string, { g: Awaited<ReturnType<typeof itchBrowse>>[number]; tags: Map<number, number> }>) {
  const idx = buildNormIndex();
  let nextId = nextNonSteamId();
  const findExt = db.prepare(`SELECT game_id FROM ext WHERE source='itch' AND ext_id=?`);
  const linkExt = db.prepare(`INSERT OR REPLACE INTO ext(source, ext_id, game_id) VALUES('itch', ?, ?)`);
  const updSteam = db.prepare(`UPDATE games SET itch_url=COALESCE(itch_url, ?), sources=sources|16 WHERE id=?`);
  const upsert = db.prepare(`INSERT INTO games (id, itch_url, name, norm, short_desc, devs, pubs, tags, assets, sources, is_free, price,
      rev_count, rev_pct, updated_at, platforms) VALUES (@id, @url, @name, @norm, @desc, @devs, @devs, @tags, @assets, 16, @free, @price, @rc, @rp, @now, 1)
    ON CONFLICT(id) DO UPDATE SET tags=excluded.tags, short_desc=excluded.short_desc, rev_count=excluded.rev_count, rev_pct=excluded.rev_pct,
      assets=excluded.assets, is_free=excluded.is_free, price=excluded.price, updated_at=excluded.updated_at`);
  db.transaction(() => {
    for (const { g, tags } of found.values()) {
      const norm = normalizeTitle(g.title);
      const known = findExt.get(g.itchId) as { game_id: number } | undefined;
      const match = known?.game_id ?? matchByTitle(idx, norm, null);
      if (match && match < NON_STEAM_BASE) {
        updSteam.run(g.url, match);
        linkExt.run(g.itchId, match);
        continue;
      }
      const priceNum = g.price ? Math.round(parseFloat(g.price.replace(/[^0-9.,]/g, '').replace(',', '.')) * 100) : 0;
      const id = match ?? nextId++;
      const tagList = [...tags.entries()].sort((a, b) => b[1] - a[1]).map(([id2, w]) => ({ id: id2, w }));
      upsert.run({
        id, url: g.url, name: g.title, norm, desc: g.desc || null, devs: JSON.stringify(g.author ? [g.author] : []),
        tags: packTags(tagList), assets: JSON.stringify({ u: { c: g.cover, h: g.cover, p: g.cover } }), free: priceNum ? 0 : 1,
        price: priceNum || 0, rc: g.ratingCount, rp: g.rating != null ? Math.round((g.rating / 5) * 100) : null, now: Date.now(),
      });
      linkExt.run(g.itchId, id);
      ftsUpsert(id, g.title, JSON.stringify([g.author]));
    }
  })();
}

async function syncSteamSpy() {
  let page = Number(getMeta(db, 'steamspy_cursor')) || 0;
  const upd = db.prepare(`UPDATE games SET playtime_median=?, playtime_avg=?, owners=?, ccu=?, sources=sources|128 WHERE steam_appid=?`);
  for (;;) {
    await waitIfPaused();
    let data: Record<string, any> | null = null;
    // SteamSpy répond parfois « Connection failed » (texte brut) quand il est surchargé : on patiente et on réessaie
    for (let attempt = 0; attempt < 5 && !data; attempt++) {
      try {
        data = await steamSpyAllPage(page);
      } catch (e) {
        if (attempt === 4) {
          logError('SteamSpy', e);
          return; // progression conservée, reprise au prochain cycle
        }
        await sleep(120000 * (attempt + 1));
      }
    }
    const vals = Object.values(data ?? {});
    if (!vals.length) break;
    db.transaction(() => {
      for (const g of vals) upd.run(g.median_forever || null, g.average_forever || null, g.owners ?? null, g.ccu ?? null, g.appid);
    })();
    page++;
    setMeta(db, 'steamspy_cursor', page);
    report('Temps de jeu (SteamSpy)', Math.min(1, page / 90), `Page ${page}`);
    // SteamSpy limite les requêtes « all » à une par minute
    await sleep(61000);
  }
  setMeta(db, 'steamspy_cursor', 0);
  setMeta(db, 'steamspy_done', Date.now());
}

/* --------------------------------------------------------- Embeddings -- */

function embedText(r: any, tagNames: Map<number, string>): string {
  const tags = parseTags(r.tags)
    .slice(0, 12)
    .map((t) => tagNames.get(t.id))
    .filter(Boolean)
    .join(', ');
  const desc = String(r.short_desc ?? '').replace(/\s+/g, ' ').slice(0, 600);
  return `${r.name}. ${desc} Tags : ${tags}.`;
}

async function syncEmbeddings() {
  const tagNames = new Map(
    (db.prepare(`SELECT id, name_fr FROM tags`).all() as { id: number; name_fr: string }[]).map((t) => [t.id, t.name_fr]),
  );
  const todo = db
    .prepare(`SELECT g.id, g.name, g.short_desc, g.tags FROM games g LEFT JOIN emb e ON e.id = g.id
      WHERE e.id IS NULL AND g.adult = 0 AND g.software = 0 AND (g.short_desc IS NOT NULL OR g.tags IS NOT NULL)
      ORDER BY (g.rev_count >= 10) DESC, g.rev_count DESC`)
    .all() as any[];
  if (!todo.length) {
    status.embeddingsReady = true;
    return;
  }
  report('Analyse sémantique', 0, 'Chargement du modèle de langage local (première fois : ~120 Mo)', true);
  const ins = db.prepare(`INSERT OR REPLACE INTO emb(id, scale, v, model) VALUES(?,?,?,?)`);
  const t0 = Date.now();
  for (let i = 0; i < todo.length; ) {
    await waitIfPaused();
    // lots courts et pauses quand l'utilisateur navigue : l'interface reste fluide ; pleine vitesse sinon
    const batch = userActive ? 8 : 32;
    if (userActive) await sleep(600);
    const slice = todo.slice(i, i + batch);
    i += slice.length;
    let vecs: Float32Array[];
    try {
      vecs = await embed(modelsDir, slice.map((r) => embedText(r, tagNames)), 'passage', 3);
    } catch (e) {
      logError('Modèle sémantique', e);
      return;
    }
    db.transaction(() => {
      slice.forEach((r, j) => {
        const { scale, q } = quantize(vecs[j]);
        ins.run(r.id, scale, Buffer.from(q.buffer), EMB_MODEL);
      });
    })();
    const done = i;
    const rate = done / ((Date.now() - t0) / 1000);
    const left = Math.round((todo.length - done) / Math.max(rate, 1) / 60);
    report('Analyse sémantique', done / todo.length, `${done.toLocaleString('fr-FR')} / ${todo.length.toLocaleString('fr-FR')} jeux · ~${left} min restantes`);
    if (done % 4096 < slice.length) post('embeddingsProgress');
  }
  status.embeddingsReady = true;
  post('embeddingsProgress');
  unloadEmbedder(); // ~300 Mo rendus au système une fois l'analyse terminée
}

/* ------------------------------------------- Enrichissement par avis -- */

const saveConcepts = () => db.prepare(`UPDATE games SET concepts=?, concepts_at=? WHERE id=?`);

async function enrichOne(id: number) {
  const r = db.prepare(`SELECT id, steam_appid, short_desc, req_at FROM games WHERE id=?`).get(id) as any;
  if (!r?.steam_appid) {
    saveConcepts().run(r?.short_desc ? JSON.stringify(extractConcepts([], [r.short_desc])) : '{}', Date.now(), id);
    return;
  }
  const en = await steamReviewTexts(r.steam_appid, 'english', 100).catch(() => [] as string[]);
  const fr = await steamReviewTexts(r.steam_appid, 'french', 40).catch(() => [] as string[]);
  const details = db.prepare(`SELECT json FROM details WHERE id=?`).get(id) as { json: string } | undefined;
  let data: any = null;
  if (details) {
    try {
      data = JSON.parse(details.json);
    } catch {
      /* ignore */
    }
  }
  // configuration demandée (« Ça tourne sur mon PC ? ») : lue une fois sur la fiche Steam, seule la synthèse est gardée
  if (!data && !r.req_at) data = await steamAppDetails(r.steam_appid, 'french').catch(() => null);
  if (!r.req_at && data) {
    const req = parseGameReq(data.pc_requirements);
    db.prepare(`UPDATE games SET req=?, req_at=? WHERE id=?`).run(req ? JSON.stringify(req) : null, Date.now(), id);
  }
  const descs = [r.short_desc ?? ''];
  if (data?.about_the_game) descs.push(String(data.about_the_game).replace(/<[^>]+>/g, ' '));
  const c = extractConcepts([...en, ...fr], descs);
  saveConcepts().run(JSON.stringify(c), Date.now(), id);
}

async function enrichmentLoop() {
  const next = db.prepare(`SELECT id FROM games WHERE concepts_at IS NULL AND steam_appid IS NOT NULL AND rev_count >= 150 AND adult=0
     ORDER BY rev_count DESC LIMIT 50`);
  const isEnriched = db.prepare(`SELECT 1 FROM games WHERE id=? AND concepts_at IS NOT NULL`).pluck();
  let sinceReport = 0;
  while (!stopEnrichment) {
    await waitIfPaused();
    const prio = priorityEnrich.shift();
    if (prio) {
      try {
        await enrichOne(prio);
        post('enriched', { id: prio });
      } catch (e) {
        logError('Avis Steam', e);
      }
      continue;
    }
    const queued = profileQueue.splice(0, 50).filter((id) => !isEnriched.get(id));
    const batch = queued.length ? queued.map((id) => ({ id })) : (next.all() as { id: number }[]);
    if (!batch.length) {
      await sleep(60_000);
      continue;
    }
    for (const b of batch) {
      if (stopEnrichment || priorityEnrich.length) break;
      await waitIfPaused();
      try {
        await enrichOne(b.id);
      } catch (e) {
        logError('Avis Steam', e);
        await sleep(30_000);
      }
      if (++sinceReport >= 25) {
        sinceReport = 0;
        refreshCounts();
        post('status', { status });
        post('conceptsProgress');
      }
      await sleep(2500);
    }
  }
}

/* -------------------------------------------------------- Orchestration -- */

async function run(mode: 'auto' | 'full') {
  if (status.running) return;
  status.running = true;
  status.errors = [];
  try {
    const gamesCount = (db.prepare(`SELECT COUNT(*) n FROM games WHERE steam_appid IS NOT NULL`).get() as any).n as number;
    const lastFull = Number(getMeta(db, 'steam_full_done')) || 0;
    const cursor = Number(getMeta(db, 'steam_full_cursor')) || 0;
    if (mode === 'full' || !getMeta(db, 'tags_done') || Date.now() - (Number(getMeta(db, 'tags_done')) || 0) > 30 * DAY) {
      await syncTags().catch((e) => logError('Tags', e));
      setMeta(db, 'tags_done', Date.now());
    }
    if (mode === 'full' || gamesCount < 1000 || cursor > 0 || Date.now() - lastFull > 7 * DAY) {
      await syncSteamFull();
    } else if (Date.now() - (Number(getMeta(db, 'steam_incr_done')) || 0) > DAY / 2) {
      await syncSteamIncremental();
    }
    migrateNorms();
    migrateAdult();
    post('catalogChanged');
    if (mode === 'full' || Date.now() - (Number(getMeta(db, 'gamepass_done')) || 0) > 2 * DAY) await syncGamePass();
    if (mode === 'full' || Date.now() - (Number(getMeta(db, 'gog_done')) || 0) > 5 * DAY) await syncGog();
    if (mode === 'full' || Date.now() - (Number(getMeta(db, 'wikidata_done')) || 0) > 20 * DAY) await syncWikidata();
    if (mode === 'full' || Date.now() - (Number(getMeta(db, 'itch_done')) || 0) > 7 * DAY) await syncItch();
    mergeDuplicates();
    post('catalogChanged');
    // temps de jeu (réseau, lent) en parallèle de l'analyse sémantique (calcul local)
    if (Date.now() - (Number(getMeta(db, 'steamspy_done')) || 0) > 10 * DAY && !steamSpyRunning) {
      steamSpyRunning = true;
      syncSteamSpy()
        .then(() => post('catalogChanged'))
        .catch((e) => logError('SteamSpy', e))
        .finally(() => (steamSpyRunning = false));
    }
    await syncEmbeddings();
    report('À jour', 1, 'Catalogue synchronisé', true);
  } catch (e) {
    logError('Synchronisation', e);
  } finally {
    status.running = false;
    report(status.errors.length ? 'À jour (avec avertissements)' : 'À jour', 1, '', true);
    post('catalogChanged');
  }
}
let steamSpyRunning = false;

let enrichmentStarted = false;
parentPort?.on('message', (m: any) => {
  if (m.type === 'start') {
    run(m.mode ?? 'auto');
    if (!enrichmentStarted && m.enrich !== false) {
      enrichmentStarted = true;
      enrichmentLoop().catch((e) => logError('Enrichissement', e));
    }
  } else if (m.type === 'pause') paused = !!m.value;
  else if (m.type === 'userActive') userActive = !!m.value;
  else if (m.type === 'enrich') {
    for (const id of m.ids as number[]) if (!priorityEnrich.includes(id)) priorityEnrich.unshift(id);
  } else if (m.type === 'profileQueue') {
    profileQueue = (m.ids as number[]).slice(0, 5000);
  } else if (m.type === 'checkItems') {
    // alertes : prix et dates à jour pour les jeux suivis (et le catalogue en profite)
    (async () => {
      const appids = m.appids as number[];
      const out: any[] = [];
      for (let i = 0; i < appids.length; i += 100) {
        const items = await steamGetItems(appids.slice(i, i + 100));
        const rows = items.map(steamItemToRow).filter((r): r is SteamRow => !!r);
        saveSteamRows(rows);
        for (const r of rows) out.push({ id: r.id, name: r.name, price: r.price, price_initial: r.price_initial, discount: r.discount, coming_soon: r.coming_soon, is_free: r.is_free });
        if (i + 100 < appids.length) await sleep(1500);
      }
      post('checkedItems', { reqId: m.reqId, rows: out });
    })().catch((e) => {
      logError('Alertes', e);
      post('checkedItems', { reqId: m.reqId, rows: null });
    });
  } else if (m.type === 'refreshItems') {
    steamGetItems(m.appids as number[])
      .then((items) => saveSteamRows(items.map(steamItemToRow).filter((r): r is SteamRow => !!r)))
      .then(() => post('itemsRefreshed', { appids: m.appids }))
      .catch((e) => logError('Steam', e));
  } else if (m.type === 'status') {
    refreshCounts();
    post('status', { status });
  } else if (m.type === 'stopEnrichment') stopEnrichment = true;
});

// derniers chiffres connus tout de suite (le comptage complet parcourt toute la table : jusqu'à plusieurs secondes à froid)
try {
  const known = JSON.parse(getMeta(db, 'counts_cache') ?? 'null');
  if (known?.games) {
    status.counts = { ...status.counts, ...known };
    status.embeddingsReady = status.counts.embedded > 0;
    post('status', { status });
  }
} catch {
  /* ignore */
}
refreshCounts();
status.embeddingsReady = status.counts.embedded > 0;
post('status', { status });
post('ready');
