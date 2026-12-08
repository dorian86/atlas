import type { DimensionKey } from './taxonomy';

export interface TagRef {
  id: number;
  name: string;
  dim: DimensionKey;
  weight?: number;
}

export interface GameImages {
  capsule?: string; // 616x353
  header?: string; // 460x215
  portrait?: string; // 600x900
  hero?: string; // 1920x620
  logo?: string;
  background?: string;
}

export interface GameCard {
  id: number;
  name: string;
  img: GameImages;
  releaseTs: number | null;
  releaseText?: string | null;
  comingSoon: boolean;
  reviewPct: number | null;
  reviewCount: number;
  priceCents: number | null;
  initialPriceCents?: number | null;
  discountPct: number;
  isFree: boolean;
  developers: string[];
  tags: TagRef[];
  shortDesc?: string;
  stores: string[]; // 'steam' | 'gog' | 'gamepass' | 'epic' | 'itch' | 'msstore' ...
  playtimeMedian?: number | null; // minutes (SteamSpy)
  deck?: number; // 0 inconnu, 1 non supporté, 2 jouable, 3 vérifié
  controller?: number; // 0 inconnu, 1 partiel, 2 complet
  /** score de pertinence 0..100 quand le jeu sort d'un classement */
  score?: number;
  reasons?: string[];
  matched?: { label: string; dim: DimensionKey }[];
}

export interface Screenshot { thumb: string; full: string }
export interface Trailer { name: string; thumb: string; mp4?: string; webm?: string; hls?: string; dash?: string; youtube?: string }

export interface WhereToPlay {
  kind: 'store' | 'subscription' | 'free' | 'demo' | 'official' | 'deal' | 'info';
  store: string;
  label: string;
  url: string;
  price?: string | null;
  note?: string | null;
}

export interface GameDetail extends GameCard {
  publishers: string[];
  franchise?: string | null;
  descriptionHtml?: string | null;
  descriptionLang?: 'fr' | 'en' | 'autre' | null;
  aboutText?: string | null;
  screenshots: Screenshot[];
  trailers: Trailer[];
  allTags: TagRef[];
  concepts: { id: string; label: string; score: number }[];
  requirements?: { minimum?: string | null; recommended?: string | null } | null;
  languages?: { name: string; interface: boolean; audio: boolean; subtitles: boolean }[] | null;
  languagesHtml?: string | null;
  features: string[];
  metacritic?: { score: number; url?: string } | null;
  website?: string | null;
  ageRating?: string | null;
  where: WhereToPlay[];
  hltb?: { main?: number | null; extra?: number | null; complete?: number | null; url?: string } | null;
  playtimeAvg?: number | null;
  detailsStatus: 'ok' | 'partiel' | 'hors-ligne';
  user: UserGameState;
  forYou?: string[];
  /** comparaison avec le matériel de ce PC (estimation) */
  compat?: import('./compat').CompatResult;
  dims?: { dim: DimensionKey; label: string; tags: TagRef[] }[];
  sources: string[];
}

export interface UserGameState {
  favorite: boolean;
  wishlist: boolean;
  done: boolean;
  playing: boolean;
  hidden: boolean;
  owned: boolean;
  rating: number | null; // 0.5 .. 5
  liked: -1 | 0 | 1;
}

export interface SearchFilters {
  /** écarter les jeux dont la configuration minimale dépasse ce PC */
  fitsPc?: boolean;
  tagsAll?: number[];
  tagsAny?: number[];
  tagsNot?: number[];
  yearMin?: number;
  yearMax?: number;
  priceMax?: number | null; // en centimes
  freeOnly?: boolean;
  onSale?: boolean;
  minReviewPct?: number;
  minReviews?: number;
  maxReviews?: number;
  durationMax?: number | null; // heures (temps de jeu médian)
  durationMin?: number | null;
  stores?: string[];
  languages?: string[]; // codes langue Steam : 'french', 'english'...
  frenchAudio?: boolean;
  modes?: ('solo' | 'coop' | 'multi' | 'local')[];
  controller?: boolean;
  deckVerified?: boolean;
  indie?: 'indie' | 'aaa' | null;
  includeUpcoming?: boolean;
  upcomingOnly?: boolean;
  hideOwned?: boolean;
  hideSeen?: boolean;
  concepts?: string[];
}

export type SortKey = 'pertinence' | 'note' | 'popularite' | 'recent' | 'ancien' | 'prix' | 'nom' | 'pepite' | 'hasard';

export interface SearchRequest {
  text?: string;
  filters?: SearchFilters;
  sort?: SortKey;
  offset?: number;
  limit?: number;
}

export interface ParsedIntent {
  summary: string[]; // ce qu’Atlas a compris
  references: { id: number; name: string }[];
  tags: TagRef[];
  concepts: { id: string; label: string }[];
  filters: SearchFilters;
  semantic: boolean;
}

export interface SearchResult {
  total: number;
  items: GameCard[];
  intent?: ParsedIntent;
  mode: 'titre' | 'langage' | 'filtres';
}

export interface SimilarRequest {
  ids: number[];
  limit?: number;
  offset?: number;
  filters?: SearchFilters;
  /** 0 = colle au modèle, 1 = ose l'inattendu */
  audace?: number;
  excludeFranchise?: boolean;
}

export interface CollectionInfo {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  accent: string;
  count?: number;
  preview?: GameCard[];
}

export interface TasteProfile {
  ready: boolean;
  signals: number;
  topTags: (TagRef & { score: number })[];
  avoided: (TagRef & { score: number })[];
  dims: { dim: DimensionKey; label: string; score: number; tags: string[] }[];
  concepts: { id: string; label: string; score: number }[];
  persona: { title: string; text: string } | null;
  stats: { favorites: number; rated: number; done: number; wishlist: number; hidden: number; owned: number; liked: number };
}

/** État des mises à jour automatiques (versions publiées sur GitHub). */
export interface UpdateStatus {
  state: 'dev' | 'idle' | 'checking' | 'none' | 'downloading' | 'ready' | 'error';
  current: string;
  version?: string;
  percent?: number;
  notes?: string;
  error?: string;
  checkedAt?: number;
}

export interface SyncStatus {
  phase: string;
  running: boolean;
  progress: number; // 0..1
  detail: string;
  counts: { games: number; withTags: number; embedded: number; enriched: number; profileQueue?: number; sources: Record<string, number> };
  lastFullSync: number | null;
  lastIncremental: number | null;
  embeddingsReady: boolean;
  errors: string[];
}

export interface GraphNode { id: number; name: string; img: GameImages; score: number; depth: number; reviewPct: number | null; reviewCount: number; tags: string[] }
export interface GraphEdge { a: number; b: number; w: number; label?: string }

export interface TonightRequest {
  mood: string;
  time: string;
  social: 'solo' | 'amis' | 'peu-importe';
  energy?: 'calme' | 'intense' | 'peu-importe';
  budget?: 'gratuit' | 'possede' | 'peu-importe';
}

export interface RouletteCriteria {
  tagsAny?: number[];
  maxPriceCents?: number | null;
  freeOnly?: boolean;
  minReviewPct?: number;
  maxHours?: number | null;
  modes?: ('solo' | 'coop' | 'multi')[];
  obscure?: boolean;
  personalized?: boolean;
  yearMin?: number;
}

export interface Settings {
  hideAdult: boolean;
  country: string;
  language: string;
  imageCacheMb: number;
  autoSync: boolean;
  steamId?: string;
  onboardingDone: boolean;
  reduceMotion: boolean;
  enrichReviews: boolean;
  /** lire automatiquement la bibliothèque d'Arcadia (temps de jeu, favoris, statuts, notes) */
  arcadiaSync: boolean;
  /** SteamID64 dont la liste de souhaits est suivie (relue chaque jour) */
  wishlistSteamId?: string;
  wishlistAt?: number;
  /** jeux de la liste de souhaits déjà ajoutés une fois : un jeu retiré d'« À découvrir » n'y revient pas */
  wishlistSeen?: number[];
  /** notifications Windows : promos et sorties des jeux « À découvrir » */
  alerts: boolean;
  /** remise minimale (en %) pour signaler une promo */
  alertMinDiscount: number;
  /** fermer la fenêtre garde Atlas dans la zone de notification */
  keepInTray: boolean;
  /** lancer Atlas (discrètement) à l'ouverture de session Windows */
  launchAtLogin: boolean;
  /** masquer les jeux trop exigeants pour ce PC (Explorer, recommandations) */
  hideTooDemanding: boolean;
  /** matériel détecté (mis à jour à chaque démarrage) */
  hardware?: import('./compat').Hardware | null;
  /** interface Atlas+ (animée) ; absent : activée si la carte graphique le permet */
  atlasPlus?: boolean;
}

export interface HistoryEntry { ts: number; kind: string; game: GameCard }

export interface FacetGroup { dim: DimensionKey; label: string; tags: (TagRef & { count: number })[] }
