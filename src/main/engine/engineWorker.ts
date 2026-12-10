// Worker du moteur de découverte : garde l'index en mémoire et répond aux
// requêtes du processus principal.
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { openCatalog } from '../db/catalog';
import { openUserDb } from '../db/userdb';
import { Engine } from './engine';
import { CatalogIndex } from './index';
import { embed, unloadEmbedder } from './embedder';
import { CONCEPTS } from '../../shared/concepts';
import { DIMENSIONS, dimensionOf, type DimensionKey } from '../../shared/taxonomy';
import type { TagRef } from '../../shared/types';

const { catalogPath, userPath, modelsDir, hideAdult, hideHeavy } = workerData as { catalogPath: string; userPath: string; modelsDir: string; hideAdult: boolean; hideHeavy?: boolean };
const db = openCatalog(catalogPath, true);
const udb = openUserDb(userPath);
const engine = new Engine(db, udb);
engine.hideAdult = hideAdult !== false;
engine.hideHeavy = !!hideHeavy;

let lastQueryUse = 0;
const qCache = new Map<string, Float32Array>();
engine.queryEmbedder = async (text: string) => {
  const k = text.trim().toLowerCase();
  const c = qCache.get(k);
  if (c) return c;
  lastQueryUse = Date.now();
  const [v] = await embed(modelsDir, [text], 'query', 2);
  qCache.set(k, v);
  if (qCache.size > 200) qCache.delete(qCache.keys().next().value!);
  return v;
};
// libère le modèle après 10 minutes d'inactivité (économie de RAM)
setInterval(() => {
  if (lastQueryUse && Date.now() - lastQueryUse > 10 * 60_000) {
    unloadEmbedder();
    lastQueryUse = 0;
  }
}, 60_000).unref();

function gameCore(id: number) {
  const x = engine.idx;
  const i = x.pos.get(id);
  if (i === undefined) return null;
  const card = engine.cards([i])[0];
  const allTags: TagRef[] = x.tagsOf(i).map((t) => ({ id: t.id, name: x.tagName(t.id), dim: dimensionOf(t.id), weight: Math.round(t.w * 100) }));
  const concepts = CONCEPTS.map((c, k) => ({ id: c.id, label: c.label, score: Math.round(x.conceptOf(i, k) * 100) }))
    .filter((c) => c.score >= 30)
    .sort((a, b) => b.score - a.score);
  const dimsMap = new Map<DimensionKey, TagRef[]>();
  for (const t of allTags) {
    if (t.dim === 'meta' || t.dim === 'adulte') continue;
    const arr = dimsMap.get(t.dim) ?? [];
    arr.push(t);
    dimsMap.set(t.dim, arr);
  }
  const dims = [...dimsMap.entries()].map(([dim, tags]) => ({ dim, label: DIMENSIONS[dim].label, tags }));
  return { card, allTags, concepts, dims, enriched: !!x.enriched[i], playtime: x.playtime[i] };
}

/** Copie de l'index sur disque, à côté du catalogue (voir CatalogIndex.saveSnapshot). */
const SNAPSHOT_FILE = path.join(path.dirname(catalogPath), 'index-moteur.bin');
let saveTimer: NodeJS.Timeout | null = null;
/** Après une construction depuis SQLite, l'index est copié sur disque une fois l'accueil préparé. */
function saveSnapshotSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  const idx = engine.idx;
  const hide = engine.hideAdult;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (engine.idx !== idx) return;
    try {
      idx.saveSnapshot(SNAPSHOT_FILE, hide);
    } catch (e) {
      console.error('[moteur] copie de l’index non écrite :', e instanceof Error ? e.message : e);
    }
  }, 6000);
}
/**
 * from 'disk' : relit la copie de l'index si elle existe (démarrage, réveil, fin d'une reconstruction en arrière-plan),
 * sinon construit depuis le catalogue. from 'db' (par défaut) : construit depuis le catalogue.
 */
function load(p?: { from?: 'disk' | 'db' }) {
  const t0 = Date.now();
  const snap = p?.from === 'disk' ? CatalogIndex.fromSnapshot(SNAPSHOT_FILE, engine.hideAdult) : null;
  engine.load(snap ?? undefined);
  if (!snap) saveSnapshotSoon();
  return { ms: Date.now() - t0, n: engine.idx.n, emb: engine.idx.embCount, source: snap ? 'disk' : 'db' };
}

const handlers: Record<string, (p: any) => unknown> = {
  load,
  stats: () => ({ n: engine.idx.n, emb: engine.idx.embCount, loadedAt: engine.idx.loadedAt }),
  reloadUser: () => engine.loadUser(),
  reloadEmbeddings: () => {
    engine.idx.loadEmbeddings(db, true);
    return engine.idx.embCount;
  },
  reloadConcepts: () => {
    engine.idx.reloadConcepts(db);
    engine.loadReqs();
  },
  setHardware: (hw) => engine.setHardware(hw),
  setReq: (p) => engine.setReq(p.id, p.req),
  setHideHeavy: (v: boolean) => {
    engine.hideHeavy = !!v;
  },
  hardwareInfo: () => {
    let known = 0;
    let heavy = 0;
    for (const v of engine.compat) {
      if (v) known++;
      if (v === 1) heavy++;
    }
    return { known, heavy };
  },
  setHideAdult: (v: boolean) => {
    engine.hideAdult = v;
    return load();
  },
  search: (p) => engine.search(p),
  explore: (p) => engine.explore(p),
  similar: (p) => engine.similar(p),
  facets: () => engine.facets(),
  collections: (p) => engine.collections(p?.preview ?? 8),
  collection: (p) => engine.collection(p.id, p.offset, p.limit, p.personalize),
  recommendations: (p) => engine.recommendations(p?.limit, p?.offset, p?.filters),
  profile: () => engine.profile(),
  forYou: (id: number) => engine.forYou(id),
  roulette: (p) => engine.roulette(p),
  swipeDeck: (p) => engine.swipeDeck(p?.n ?? 20),
  blind: (p) => engine.blind(p?.personal ?? true),
  tonight: (p) => engine.tonight(p),
  gems: (p) => engine.gemsRadar(p?.limit, p?.offset),
  upcoming: (p) => engine.upcomingRadar(p?.limit, p?.offset),
  graph: (p) => engine.graph(p.id, p.breadth, p.depth2),
  onboarding: (p) => engine.onboardingPicks(p?.limit ?? 60),
  cards: (ids: number[]) => engine.cards(ids.map((id) => engine.idx.pos.get(id)).filter((p): p is number => p !== undefined)),
  titleSearch: (p) => engine.cards(engine.titleSearch(p.text, p.limit ?? 8)),
  gameCore: (id: number) => gameCore(id),
  enrichTargets: (p) => engine.enrichTargets(p?.limit ?? 3000),
  // charge le modèle de langage avant la première recherche (sans rien calculer d'utile)
  warmQuery: async () => {
    await engine.queryEmbedder?.('recherche');
    return true;
  },
};

// Cache des résultats déterministes : revenir sur une page déjà vue est instantané.
// Vidé dès que le catalogue, les embeddings, les concepts ou les préférences changent.
const CACHEABLE = new Set(['search', 'explore', 'similar', 'facets', 'collections', 'collection', 'recommendations', 'profile', 'forYou', 'gems', 'upcoming', 'graph', 'onboarding', 'gameCore']);
const INVALIDATE = new Set(['load', 'reloadUser', 'reloadEmbeddings', 'reloadConcepts', 'setHideAdult', 'setHardware', 'setHideHeavy']);
const cache = new Map<string, unknown>();
let generation = 0;
const keyOf = (method: string, params: unknown) => method + ':' + JSON.stringify(params ?? null);
// Préchauffage : l'accueil (mêmes paramètres que l'interface) est calculé d'avance, en tâche de fond,
// un calcul à la fois pour ne jamais faire attendre une vraie demande.
const WARM: [string, unknown][] = [
  ['recommendations', { limit: 24, offset: 0 }],
  ['collections', { preview: 14 }],
  ['gems', { limit: 16, offset: 0 }],
  ['upcoming', { limit: 16, offset: 0 }],
  ['profile', undefined],
];
let warmTimer: NodeJS.Timeout | null = null;
let lastRequest = 0;
function warmUp() {
  if (warmTimer) clearTimeout(warmTimer);
  const gen = generation;
  let k = 0;
  const next = () => {
    warmTimer = null;
    if (gen !== generation || k >= WARM.length) return;
    // une vraie demande vient d'arriver : on laisse la place et on réessaie plus tard
    if (Date.now() - lastRequest < 1200) return void (warmTimer = setTimeout(next, 600));
    const [method, params] = WARM[k++];
    const key = keyOf(method, params);
    if (cache.has(key)) return void (warmTimer = setTimeout(next, 30));
    Promise.resolve()
      .then(() => handlers[method](params))
      .then((r) => {
        if (gen === generation) cache.set(key, r);
      })
      .catch(() => undefined)
      .finally(() => (warmTimer = setTimeout(next, 30)));
  };
  warmTimer = setTimeout(next, 1500);
}
parentPort?.on('message', async (m: { id: number; method: string; params: unknown }) => {
  const t0 = Date.now();
  if (!INVALIDATE.has(m.method) && m.method !== 'stats') lastRequest = t0;
  try {
    const h = handlers[m.method];
    if (!h) throw new Error(`Méthode inconnue : ${m.method}`);
    if (INVALIDATE.has(m.method)) {
      cache.clear();
      generation++;
    }
    const key = CACHEABLE.has(m.method) ? keyOf(m.method, m.params) : '';
    let result: unknown;
    if (key && cache.has(key)) {
      result = cache.get(key);
      cache.delete(key); // LRU : remis en fin de file
      cache.set(key, result);
    } else {
      result = await h(m.params);
      if (key) {
        cache.set(key, result);
        if (cache.size > 80) cache.delete(cache.keys().next().value!);
      }
    }
    parentPort?.postMessage({ id: m.id, result, ms: Date.now() - t0 });
    if (INVALIDATE.has(m.method) && m.method !== 'setHideAdult') warmUp();
  } catch (e) {
    parentPort?.postMessage({ id: m.id, error: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 });
  }
});
parentPort?.postMessage({ ready: true });
