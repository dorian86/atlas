import type {
  GameCard, GameDetail, SearchRequest, SearchResult, SimilarRequest, CollectionInfo, TasteProfile, SyncStatus, Settings,
  UserGameState, TonightRequest, RouletteCriteria, GraphNode, GraphEdge, FacetGroup, HistoryEntry, WhereToPlay, TagRef,
} from '../../shared/types';

declare global {
  interface Window {
    lanterne: {
      call: (method: string, params?: unknown) => Promise<any>;
      on: (channel: string, cb: (payload: any) => void) => () => void;
    };
  }
}

export interface AlertItem {
  ts: number;
  gameId: number;
  kind: 'promo' | 'sortie';
  title: string;
  body: string;
  read: boolean;
}

export interface ArcadiaStatus {
  found: boolean;
  mtime: number;
  running: boolean;
  last: { at: number; total: number; matched: number; played: number; unmatched: string[]; error?: string } | null;
}

const c = <T,>(m: string, p?: unknown) => window.lanterne.call(m, p) as Promise<T>;

// Fiches déjà demandées (ou préchargées au survol d'une carte) : l'ouverture devient instantanée.
// Vidé à chaque changement de vos préférences, car la fiche contient votre état (favori, note…).
const gameCache = new Map<number, { t: number; p: Promise<GameDetail> }>();
function cachedGame(id: number, fresh = false): Promise<GameDetail> {
  const hit = gameCache.get(id);
  if (!fresh && hit && Date.now() - hit.t < 10 * 60_000) return hit.p;
  const p = c<GameDetail>('game', id);
  gameCache.set(id, { t: Date.now(), p });
  p.catch(() => gameCache.delete(id));
  if (gameCache.size > 40) gameCache.delete(gameCache.keys().next().value!);
  return p;
}
window.lanterne?.on('user:changed', () => gameCache.clear());

export const api = {
  settings: () => c<Settings>('settings'),
  setSettings: (p: Partial<Settings>) => c<Settings>('setSettings', p),
  syncStatus: () => c<SyncStatus | null>('syncStatus'),
  syncNow: (mode: 'auto' | 'full' = 'auto') => c<void>('syncNow', mode),
  syncPause: (v: boolean) => c<void>('syncPause', v),
  dataInfo: () => c<{ dir: string; catalogBytes: number; images: { bytes: number; count: number } }>('dataInfo'),
  clearImageCache: () => c<{ bytes: number; count: number }>('clearImageCache'),
  openDataDir: () => c<void>('openDataDir'),
  alerts: () => c<{ items: AlertItem[]; unread: number; checkedAt: number | null }>('alerts'),
  alertsRead: () => c<void>('alertsRead'),
  checkAlertsNow: () => c<number>('checkAlertsNow'),
  hardware: () => c<{ hw: import('../../shared/compat').Hardware | null; known: number; heavy: number }>('hardware'),
  engineStats: () => c<{ n: number; emb: number; loadedAt: number }>('engineStats'),
  search: (r: SearchRequest) => c<SearchResult>('search', r),
  warmSearch: () => {
    c('warmSearch').catch(() => undefined);
  },
  explore: (r: SearchRequest) => c<SearchResult>('explore', r),
  similar: (r: SimilarRequest) => c<{ total: number; items: GameCard[]; seedNames: string[] }>('similar', r),
  facets: () => c<FacetGroup[]>('facets'),
  collections: (preview = 8) => c<CollectionInfo[]>('collections', { preview }),
  collection: (id: string, offset = 0, limit = 48, personalize = false) =>
    c<{ info: CollectionInfo | null; total: number; items: GameCard[] }>('collection', { id, offset, limit, personalize }),
  recommendations: (limit = 30, offset = 0) => c<{ total: number; items: GameCard[]; ready: boolean }>('recommendations', { limit, offset }),
  profile: () => c<TasteProfile>('profile'),
  roulette: (cr: RouletteCriteria) => c<{ game: GameCard | null; pool: number; strip: GameCard[] }>('roulette', cr),
  swipeDeck: (n = 20) => c<GameCard[]>('swipeDeck', { n }),
  blind: (personal = true) => c<{ id: number; pitch: string; tags: TagRef[]; era: string; price: string; reviewHint: string } | null>('blind', { personal }),
  tonight: (r: TonightRequest) => c<GameCard[]>('tonight', r),
  gems: (limit = 40, offset = 0) => c<{ total: number; items: GameCard[] }>('gems', { limit, offset }),
  upcoming: (limit = 40, offset = 0) => c<{ total: number; items: GameCard[]; personalized: boolean }>('upcoming', { limit, offset }),
  graph: (id: number, breadth = 12, depth2 = 4) => c<{ nodes: GraphNode[]; edges: GraphEdge[] }>('graph', { id, breadth, depth2 }),
  onboarding: (limit = 60) => c<GameCard[]>('onboarding', { limit }),
  cards: (ids: number[]) => c<GameCard[]>('cards', ids),
  titleSearch: (text: string, limit = 8) => c<GameCard[]>('titleSearch', { text, limit }),
  game: (id: number, fresh = false) => cachedGame(id, fresh),
  /** Prépare la fiche et ses jeux similaires pendant que la souris s'attarde sur une carte. */
  prefetchGame: (id: number) => {
    cachedGame(id).catch(() => undefined);
    c('similar', { ids: [id], limit: 24 }).catch(() => undefined);
  },
  deals: (id: number) => c<WhereToPlay[]>('deals', id),
  userStates: (ids: number[]) => c<Record<number, UserGameState>>('userStates', ids),
  setUser: (id: number, patch: Partial<UserGameState>) => c<UserGameState>('setUser', { id, patch }),
  userList: (kind: string, offset = 0, limit = 60) => c<{ total: number; items: GameCard[] }>('userList', { kind, offset, limit }),
  history: (limit = 80) => c<HistoryEntry[]>('history', { limit }),
  clearHistory: () => c<void>('clearHistory'),
  logSearch: (q: string) => c<void>('logSearch', q),
  recentSearches: () => c<string[]>('recentSearches'),
  arcadiaStatus: () => c<ArcadiaStatus>('arcadiaStatus'),
  arcadiaImport: () => c<NonNullable<ArcadiaStatus['last']>>('arcadiaImport'),
  importLibrary: (kind: 'steam-local' | 'steam-online' | 'epic' | 'gog', arg?: string) =>
    c<{ total: number; matched: number; unmatched: string[] }>('importLibrary', { kind, arg }),
  importWishlist: (profile?: string) => c<{ total: number; matched: number; added: number; pending: number }>('importWishlist', { profile }),
  epicFree: () => c<{ title: string; slug: string | null; image?: string; start: number; end: number; current: boolean; desc: string; gameId: number | null }[]>('epicFree'),
  openExternal: (url: string) => c<void>('openExternal', url),
  exportData: () => c<string>('exportData'),
  updateStatus: () => c<import('../../shared/types').UpdateStatus>('updateStatus'),
  checkUpdate: () => c<import('../../shared/types').UpdateStatus>('checkUpdate'),
  installUpdate: () => c<boolean>('installUpdate'),
};

export const on = (ch: string, cb: (p: any) => void) => window.lanterne.on(ch, cb);
