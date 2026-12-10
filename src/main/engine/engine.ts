// Moteur de découverte : similarité multi-critères, recherche en langage
// naturel, profil de goûts, collections dynamiques et modes ludiques.
import type Database from 'better-sqlite3';
import { CatalogIndex, CONCEPT_IDS, CONCEPT_INDEX, ST, MODE } from './index';
import { CONCEPTS, CONCEPT_BY_ID } from '../../shared/concepts';
import { DIMENSIONS, dimensionOf, T, type DimensionKey } from '../../shared/taxonomy';
import { LEXICON, CONSOLE_REFERENCES, NEGATION, REFERENCE_INTRO } from './lexicon';
import { normalizeTitle } from '../db/catalog';
import { EMB_DIM } from './embedder';
import type {
  GameCard, SearchFilters, SearchRequest, SearchResult, ParsedIntent, SimilarRequest, TagRef, TasteProfile,
  CollectionInfo, TonightRequest, RouletteCriteria, GraphNode, GraphEdge, FacetGroup, SortKey, UserGameState,
} from '../../shared/types';
import { cardsFor } from './cards';
import { compatOf, type GameReq, type Hardware } from '../../shared/compat';

const C = CONCEPT_IDS.length;
const NOW_YEAR = new Date().getFullYear();

export interface Seed {
  tags: Map<number, number>; // poids normalisés
  concepts: Float32Array;
  emb: Float32Array | null;
  exclude: Set<number>; // positions
  franchises: Set<number>;
  devs: Set<number>;
  names: string[];
  /** titres normalisés des graines, pour reconnaître suites et rééditions */
  norms?: string[];
  negEmb?: Float32Array | null;
  negTags?: Map<number, number>;
  sources?: { pos: number; w: number }[];
}

interface Scored {
  i: number;
  s: number;
  tag: number;
  emb: number;
  con: number;
}

/** État d'un jeu pour l'utilisateur : vos choix dans Atlas, plus ce qu'en dit Arcadia (lanceur). */
export type UserGame = UserGameState & {
  playtime: number | null;
  updated: number;
  lastPlayed: number | null;
  recentMin: number | null;
  arcFav: boolean;
  arcStatus: 'backlog' | 'playing' | 'finished' | 'abandoned' | null;
  arcRating: number | null;
};

export interface UserState {
  games: Map<number, UserGame>;
  seen: Set<number>;
  historyIds: number[];
}

export class Engine {
  idx = new CatalogIndex();
  user: UserState = { games: new Map(), seen: new Set(), historyIds: [] };
  private collectionsCache = new Map<string, number[]>();
  private embStats: { p50: number; p99: number } | null = null;
  hideAdult = true;
  /** « Ça tourne sur mon PC ? » : matériel détecté, configurations connues, verdict par jeu (0 inconnu, 1 trop exigeant, 2 minimum, 3 recommandée) */
  hw: Hardware | null = null;
  hideHeavy = false;
  private reqs = new Map<number, GameReq>();
  compat = new Uint8Array(0);
  queryEmbedder: ((text: string) => Promise<Float32Array | null>) | null = null;

  constructor(public db: Database.Database, public userDb: Database.Database) {}

  /** Remplace l'index : celui fourni (relu sur disque), sinon un index neuf construit depuis le catalogue. */
  load(ready?: CatalogIndex) {
    const t0 = Date.now();
    // toujours un objet neuf : recharger dans l'ancien cumulait les comptes de tags et gardait d'anciennes positions
    const idx = ready ?? new CatalogIndex();
    if (!ready) idx.load(this.db, this.hideAdult);
    this.idx = idx;
    const ms = Date.now() - t0;
    this.loadReqs();
    this.collectionsCache.clear();
    this.embStats = null;
    this.loadUser();
    return ms;
  }

  loadReqs() {
    this.reqs.clear();
    try {
      for (const r of this.db.prepare(`SELECT id, req FROM games WHERE req IS NOT NULL`).iterate() as Iterable<{ id: number; req: string }>) {
        try {
          this.reqs.set(r.id, JSON.parse(r.req));
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* catalogue pas encore migré */
    }
    this.computeCompat();
  }
  setReq(id: number, req: GameReq | null) {
    if (req) this.reqs.set(id, req);
    else this.reqs.delete(id);
    const i = this.idx.pos.get(id);
    if (i !== undefined && this.compat.length === this.idx.n) this.compat[i] = req ? compatOf(req, this.hw).level : 0;
  }
  setHardware(hw: Hardware | null) {
    this.hw = hw;
    this.computeCompat();
  }
  private computeCompat() {
    this.compat = new Uint8Array(this.idx.n);
    if (!this.hw) return;
    for (const [id, req] of this.reqs) {
      const i = this.idx.pos.get(id);
      if (i !== undefined) this.compat[i] = compatOf(req, this.hw).level;
    }
  }

  loadUser() {
    const games = new Map<number, UserGame>();
    for (const r of this.userDb.prepare(`SELECT * FROM ugames`).all() as any[]) {
      games.set(r.game_id, {
        favorite: !!r.favorite, wishlist: !!r.wishlist, done: !!r.done, playing: !!r.playing, hidden: !!r.hidden,
        owned: !!r.owned, rating: r.rating ?? null, liked: (r.liked ?? 0) as -1 | 0 | 1, playtime: r.playtime ?? null,
        updated: r.updated_at ?? 0,
        lastPlayed: r.last_played || null, recentMin: r.recent_min ?? null, arcFav: !!r.arc_fav, arcStatus: r.arc_status ?? null, arcRating: r.arc_rating ?? null,
      });
    }
    const hist = this.userDb.prepare(`SELECT game_id FROM history ORDER BY ts DESC LIMIT 3000`).all() as { game_id: number }[];
    this.user = { games, seen: new Set(hist.map((h) => h.game_id)), historyIds: hist.map((h) => h.game_id) };
  }

  cards(positions: number[], extra?: Map<number, Partial<GameCard>>): GameCard[] {
    return cardsFor(this, positions, extra);
  }

  /* ------------------------------------------------------- utilitaires -- */

  private interacted(id: number) {
    const g = this.user.games.get(id);
    return !!g && (g.favorite || g.hidden || g.done || g.rating != null || g.liked !== 0 || g.wishlist || g.owned || g.playing);
  }
  private isHidden(id: number) {
    return !!this.user.games.get(id)?.hidden;
  }

  passes(i: number, f: SearchFilters | undefined): boolean {
    const x = this.idx;
    if (this.isHidden(x.ids[i])) return false;
    if ((this.hideHeavy || f?.fitsPc) && this.compat[i] === 1) return false;
    if (!f) return !x.upcoming[i];
    if (f.upcomingOnly) {
      if (!x.upcoming[i]) return false;
    } else if (!f.includeUpcoming && x.upcoming[i]) return false;
    if (f.yearMin && (!x.year[i] || x.year[i] < f.yearMin)) return false;
    if (f.yearMax && (!x.year[i] || x.year[i] > f.yearMax)) return false;
    if (f.freeOnly && !(x.free[i] || x.price[i] === 0)) return false;
    if (f.priceMax != null && f.priceMax >= 0 && !(x.free[i] || (x.price[i] >= 0 && x.price[i] <= f.priceMax))) return false;
    if (f.onSale && x.discount[i] < 10) return false;
    if (f.minReviewPct && (x.revPct[i] < f.minReviewPct || x.revCount[i] < 10)) return false;
    if (f.minReviews && x.revCount[i] < f.minReviews) return false;
    if (f.maxReviews && x.revCount[i] > f.maxReviews) return false;
    if (f.durationMax) {
      const pt = x.playtime[i];
      const short = x.hasTag(i, T.SHORT) > 0;
      const long = x.hasTag(i, T.OPEN_WORLD) > 0.4 || x.hasTag(i, T.MMO) > 0 || x.hasTag(i, T.GRAND_STRATEGY) > 0.4;
      if (!(short || (pt > 0 && pt <= f.durationMax * 60 * 0.8 && !long))) return false;
    }
    if (f.durationMin) {
      const pt = x.playtime[i];
      const longTags = x.hasTag(i, T.REPLAY) + x.hasTag(i, T.ADDICTIVE) + x.hasTag(i, T.SANDBOX) + x.hasTag(i, T.MMO) > 0.6;
      if (!(pt >= f.durationMin * 60 || (pt === 0 && longTags) || (longTags && pt >= f.durationMin * 20))) return false;
    }
    if (f.stores?.length) {
      let ok = false;
      for (const s of f.stores) if (x.stores[i] & ((ST as any)[s] ?? 0)) ok = true;
      if (!ok) return false;
    }
    if (f.languages?.length) {
      for (const l of f.languages) {
        const bit = LANG_BITS[l];
        if (bit !== undefined && !(x.langMask[i] & (1 << bit))) return false;
      }
    }
    if (f.frenchAudio && !(x.langAudio[i] & (1 << 2))) return false;
    if (f.modes?.length) {
      let ok = false;
      for (const m of f.modes) if (x.modes[i] & MODE[m]) ok = true;
      if (!ok) return false;
    }
    if (f.controller && x.controller[i] < 1) return false;
    if (f.deckVerified && x.deck[i] !== 3) return false;
    if (f.indie === 'indie' && x.indie[i] !== 1) return false;
    if (f.indie === 'aaa' && (x.indie[i] !== 2 || x.revCount[i] < 2000)) return false;
    if (f.hideOwned && this.user.games.get(x.ids[i])?.owned) return false;
    if (f.hideSeen && this.user.seen.has(x.ids[i])) return false;
    if (f.tagsAll?.length) for (const t of f.tagsAll) if (!x.hasTag(i, t)) return false;
    if (f.tagsAny?.length && !f.tagsAny.some((t) => x.hasTag(i, t) > 0)) return false;
    if (f.tagsNot?.length) for (const t of f.tagsNot) if (x.hasTag(i, t) > 0.3) return false;
    if (f.concepts?.length) for (const c of f.concepts) if (this.conceptValue(i, CONCEPT_INDEX.get(c) ?? -1) < 0.3) return false;
    return true;
  }

  /** Valeur d'un concept : mesurée (avis) ou déduite des tags. */
  conceptValue(i: number, c: number): number {
    if (c < 0) return 0;
    const v = this.idx.conceptOf(i, c);
    if (v > 0) return v;
    const def = CONCEPTS[c];
    if (!def.tags) return 0;
    let best = 0;
    for (const t of def.tags) best = Math.max(best, this.idx.hasTag(i, t));
    return best * (this.idx.enriched[i] ? 0.35 : 0.5);
  }

  private embStatsGet() {
    if (this.embStats) return this.embStats;
    // estimation : similarités entre paires aléatoires de jeux
    const x = this.idx;
    const sims: number[] = [];
    const withEmb: number[] = [];
    for (let i = 0; i < x.n && withEmb.length < 400; i += Math.max(1, Math.floor(x.n / 2000))) if (x.hasEmb[i]) withEmb.push(i);
    for (let a = 0; a < withEmb.length; a += 4) {
      const va = x.embVec(withEmb[a]);
      if (!va) continue;
      for (let b = 1; b < withEmb.length; b += 7) if (a !== b) sims.push(x.embSim(withEmb[b], va));
    }
    sims.sort((p, q) => p - q);
    const p50 = sims.length ? sims[Math.floor(sims.length * 0.5)] : 0.78;
    const p99 = sims.length ? sims[Math.floor(sims.length * 0.995)] : 0.92;
    this.embStats = { p50, p99: Math.max(p99, p50 + 0.05) };
    return this.embStats;
  }
  private normEmb(sim: number) {
    if (!Number.isFinite(sim)) return NaN;
    const { p50, p99 } = this.embStatsGet();
    return Math.max(0, Math.min(1, (sim - p50) / (p99 - p50)));
  }

  /* ------------------------------------------------------------ graines -- */

  seedFromGames(positions: { pos: number; w: number }[]): Seed {
    const x = this.idx;
    const tags = new Map<number, number>();
    const concepts = new Float32Array(C);
    const emb = new Float32Array(EMB_DIM);
    let embW = 0;
    let wSum = 0;
    const exclude = new Set<number>();
    const franchises = new Set<number>();
    const devs = new Set<number>();
    const names: string[] = [];
    for (const { pos: i, w } of positions) {
      exclude.add(i);
      if (x.franchise[i] >= 0) franchises.add(x.franchise[i]);
      if (x.dev[i] >= 0) devs.add(x.dev[i]);
      names.push(x.names[i]);
      const norm = x.tagNorm[i];
      for (let j = x.tagOff[i]; j < x.tagOff[i + 1]; j++) tags.set(x.tagId[j], (tags.get(x.tagId[j]) ?? 0) + (w * x.tagVecW[j]) / norm);
      for (let c = 0; c < C; c++) concepts[c] += w * this.conceptValue(i, c);
      const v = x.embVec(i);
      if (v) {
        for (let d = 0; d < EMB_DIM; d++) emb[d] += w * v[d];
        embW += w;
      }
      wSum += w;
    }
    for (const [k, v] of tags) tags.set(k, v / wSum);
    for (let c = 0; c < C; c++) concepts[c] /= wSum;
    return { tags, concepts, emb: embW > 0 ? normalize(emb) : null, exclude, franchises, devs, names, norms: positions.map((p) => x.norms[p.pos]), sources: positions };
  }

  /** Score de similarité d'un ensemble de candidats par rapport à une graine. */
  scoreAgainst(seed: Seed, opts: { filters?: SearchFilters; audace?: number; limit: number; excludeFranchise?: boolean; candidatePool?: number[]; lite?: boolean }): Scored[] {
    const x = this.idx;
    const n = x.n;
    // 1. candidats par tags (index inversé)
    const acc = new Float32Array(n);
    let seedNorm = 0;
    for (const v of seed.tags.values()) seedNorm += v * v;
    seedNorm = Math.sqrt(seedNorm) || 1;
    const seedTags = [...seed.tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40);
    const candidates = new Set<number>();
    if (opts.candidatePool) for (const i of opts.candidatePool) candidates.add(i);
    else {
      // graine large (profil de centaines de jeux) : trop de porteurs de tags « rares » pour tous les
      // évaluer ; on garde alors les meilleurs par score de tags (plus bas) et par sémantique
      let rareTotal = 0;
      for (const [tag] of seedTags) {
        const len = x.postings.get(tag)?.length ?? 0;
        if (len <= n * 0.12) rareTotal += len;
      }
      const addRare = rareTotal <= 40000;
      for (const [tag, sw] of seedTags) {
        const post = x.postings.get(tag);
        const pw = x.postingW.get(tag);
        if (!post || !pw) continue;
        const common = !addRare || post.length > n * 0.12;
        for (let k = 0; k < post.length; k++) {
          const i = post[k];
          acc[i] += sw * pw[k]; // poids du tag dans le candidat, précalculé
          if (!common) candidates.add(i);
        }
      }
    }
    // 2. embeddings (balayage complet, très rapide en int8)
    const embScores = new Float32Array(n).fill(NaN);
    // mode léger (voisins de second rang de la constellation) : pas de balayage sémantique complet,
    // la similarité sémantique n'est calculée que pour les candidats trouvés par les tags
    if (seed.emb && x.emb && opts.lite) {
      const tagTop: number[] = [];
      for (let i = 0; i < n; i++) if (acc[i] > 0.05) tagTop.push(i);
      tagTop.sort((a, b) => acc[b] - acc[a]);
      for (const i of tagTop.slice(0, 4000)) {
        candidates.add(i);
        embScores[i] = x.embSim(i, seed.emb);
      }
    } else if (seed.emb && x.emb) {
      const top: number[] = [];
      let threshold = -1;
      const E = x.emb;
      const q = seed.emb;
      const has = x.hasEmb;
      const scl = x.embScale;
      const D = q.length;
      for (let i = 0; i < n; i++) {
        if (!has[i]) continue;
        // produit scalaire en ligne (int8 × float), sans appel de fonction par jeu
        let acc2 = 0;
        for (let d = 0, off = i * D; d < D; d++, off++) acc2 += E[off] * q[d];
        const s = acc2 * scl[i];
        embScores[i] = s;
        if (!opts.candidatePool && s > threshold) {
          top.push(i);
          if (top.length > 1600) {
            top.sort((a, b) => embScores[b] - embScores[a]);
            top.length = 800;
            threshold = embScores[top[799]];
          }
        }
      }
      if (!opts.candidatePool) for (const i of top) candidates.add(i);
    }
    // ajoute aussi les meilleurs candidats « tags » parmi les tags communs
    if (!opts.candidatePool && !opts.lite) {
      const tagTop: number[] = [];
      for (let i = 0; i < n; i++) if (acc[i] > 0.05) tagTop.push(i);
      tagTop.sort((a, b) => acc[b] - acc[a]);
      for (const i of tagTop.slice(0, 6000)) candidates.add(i);
    }
    const hasConcepts = seed.concepts.some((v) => v > 0.15);
    const conceptDen = seed.concepts.reduce((a, v, c) => a + v * CONCEPTS[c].weight, 0) || 1;
    const audace = opts.audace ?? 0.3;
    const out: Scored[] = [];
    for (const i of candidates) {
      if (seed.exclude.has(i)) continue;
      if (!this.passes(i, opts.filters)) continue;
      if (x.tagOff[i + 1] === x.tagOff[i] && !x.hasEmb[i]) continue;
      const tagCos = acc[i] / seedNorm;
      const embN = this.normEmb(embScores[i]);
      let con = 0;
      if (hasConcepts) {
        let num = 0;
        for (let c = 0; c < C; c++) {
          const sv = seed.concepts[c];
          if (sv <= 0) continue;
          num += Math.min(sv, this.conceptValue(i, c)) * CONCEPTS[c].weight;
        }
        con = Math.min(1, num / conceptDen);
      }
      let wT = 0.55;
      let wE = 0.3;
      let wC = hasConcepts ? 0.2 : 0;
      if (!hasConcepts) {
        wT = 0.62;
        wE = 0.38;
      }
      let base: number;
      if (Number.isNaN(embN)) base = (tagCos * wT + con * wC) / (wT + wC);
      else base = tagCos * wT + embN * wE + con * wC;
      if (seed.negEmb && x.hasEmb[i]) {
        const neg = this.normEmb(x.embSim(i, seed.negEmb));
        if (neg > 0.5) base *= 1 - (neg - 0.5) * 0.5;
      }
      if (seed.negTags) {
        let pen = 0;
        for (let j = x.tagOff[i]; j < x.tagOff[i + 1]; j++) pen += (seed.negTags.get(x.tagId[j]) ?? 0) * x.tagW[j];
        base *= Math.max(0.4, 1 - pen * 1.2);
      }
      const conf = x.confidence[i];
      const q = conf * x.quality[i] + (1 - conf) * 0.6;
      let s = base * (0.6 + 0.5 * q);
      s *= 1 - audace * 0.55 * x.popularity[i];
      // un jeu presque sans avis est une hypothèse, pas une recommandation sûre
      const known = Math.min(1, Math.log10(1 + x.revCount[i]) / 4);
      s *= 1 - (1 - audace) * 0.55 * (1 - known);
      if (audace > 0.6 && x.revCount[i] < 20) s *= 0.8;
      if ((x.franchise[i] >= 0 && seed.franchises.has(x.franchise[i])) || (seed.norms && seed.norms.some((sn) => sameSeries(sn, x.norms[i]))))
        s *= opts.excludeFranchise ? 0 : 0.55;
      if (x.dev[i] >= 0 && seed.devs.has(x.dev[i])) s *= 0.93;
      if (x.upcoming[i]) s *= 0.85;
      if (s <= 0) continue;
      out.push({ i, s, tag: tagCos, emb: embN, con });
    }
    out.sort((a, b) => b.s - a.s);
    return out.slice(0, opts.limit);
  }

  /** Transforme un score brut en pourcentage de pertinence lisible. */
  pertinence(sc: Scored, best: number): number {
    const raw = 0.6 * sc.tag + 0.25 * (Number.isNaN(sc.emb) ? sc.tag : sc.emb) + 0.15 * (sc.con || sc.tag);
    const rel = best > 0 ? sc.s / best : 0;
    return Math.max(1, Math.min(99, Math.round(100 * Math.min(1, raw * 0.85 + 0.25) * (0.55 + 0.45 * rel))));
  }

  /** Raisons lisibles d'une recommandation. */
  explain(i: number, seed: Seed, sc?: Scored): { reasons: string[]; matched: { label: string; dim: DimensionKey }[] } {
    const x = this.idx;
    const byDim = new Map<DimensionKey, { tag: number; v: number }[]>();
    for (let j = x.tagOff[i]; j < x.tagOff[i + 1]; j++) {
      const tag = x.tagId[j];
      const sv = seed.tags.get(tag);
      if (!sv) continue;
      const dim = dimensionOf(tag);
      if (dim === 'meta' || dim === 'adulte') continue;
      const v = sv * x.tagVecW[j];
      const arr = byDim.get(dim) ?? [];
      arr.push({ tag, v });
      byDim.set(dim, arr);
    }
    const dims = [...byDim.entries()]
      .map(([d, arr]) => ({ d, arr: arr.sort((a, b) => b.v - a.v), sum: arr.reduce((a, b) => a + b.v, 0) }))
      .sort((a, b) => b.sum - a.sum);
    const reasons: string[] = [];
    const matched: { label: string; dim: DimensionKey }[] = [];
    // concepts partagés (les plus parlants en premier)
    const conceptsShared: { c: number; v: number }[] = [];
    for (let c = 0; c < C; c++) {
      const sv = seed.concepts[c];
      if (sv < 0.25) continue;
      const cv = this.conceptValue(i, c);
      if (cv >= 0.3) conceptsShared.push({ c, v: Math.min(sv, cv) * CONCEPTS[c].weight });
    }
    conceptsShared.sort((a, b) => b.v - a.v);
    for (const { c } of conceptsShared.slice(0, 2)) {
      const def = CONCEPTS[c];
      const measured = x.conceptOf(i, c) > 0;
      reasons.push(capitalize(def.reason) + (measured ? ' (selon ses joueurs)' : ''));
      matched.push({ label: def.label, dim: def.dim });
    }
    for (const { d, arr } of dims.slice(0, 3)) {
      // évite les redites du type « action et rpg, rpg »
      const names: string[] = [];
      for (const a of arr) {
        const n = x.tagName(a.tag).toLowerCase();
        if (names.some((m) => m.includes(n) || n.includes(m))) continue;
        names.push(n);
        if (names.length === 3) break;
      }
      reasons.push(`${capitalize(DIMENSIONS[d].reason)} : ${names.join(', ')}`);
      for (const a of arr.slice(0, 2)) matched.push({ label: x.tagName(a.tag), dim: d });
    }
    if (sc && !Number.isNaN(sc.emb) && sc.emb > 0.72) reasons.push('Un pitch et un ton très proches dans leur présentation');
    if (seed.sources && seed.sources.length > 1) {
      // quel jeu de la graine ressemble le plus ?
      let best = -1;
      let bestV = 0;
      for (const { pos } of seed.sources) {
        if (pos === i) continue; // un jeu de votre liste ne se recommande pas « parce que vous l'aimez » lui-même
        const v = this.tagCos(pos, i);
        if (v > bestV) {
          bestV = v;
          best = pos;
        }
      }
      if (best >= 0 && bestV > 0.35) reasons.unshift(`Parce que vous aimez ${x.names[best]}`);
    }
    return { reasons: reasons.slice(0, 4), matched: matched.slice(0, 7) };
  }

  tagCos(a: number, b: number): number {
    const x = this.idx;
    let s = 0;
    for (let j = x.tagOff[a]; j < x.tagOff[a + 1]; j++) {
      const t = x.tagId[j];
      for (let k = x.tagOff[b]; k < x.tagOff[b + 1]; k++)
        if (x.tagId[k] === t) {
          s += x.tagVecW[j] * x.tagVecW[k];
          break;
        }
    }
    return s / (x.tagNorm[a] * x.tagNorm[b]);
  }

  /* ---------------------------------------------------------- similaires -- */

  similar(req: SimilarRequest) {
    const x = this.idx;
    const positions = req.ids.map((id) => x.pos.get(id)).filter((p): p is number => p !== undefined);
    if (!positions.length) return { total: 0, items: [] as GameCard[], seedNames: [] as string[] };
    const seed = this.seedFromGames(positions.map((pos) => ({ pos, w: 1 })));
    const limit = (req.offset ?? 0) + (req.limit ?? 40);
    let scored = this.scoreAgainst(seed, {
      filters: req.filters, audace: req.audace ?? 0.25, limit: Math.max(limit, 60), excludeFranchise: req.excludeFranchise,
    });
    const best = scored[0]?.s ?? 1;
    // diversité : pas plus de deux jeux du même studio ou de la même série d'affilée en tête
    const kept: Scored[] = [];
    const later: Scored[] = [];
    const perDev = new Map<number, number>();
    const stems = new Map<string, number>();
    for (const sc of scored) {
      const d = x.dev[sc.i];
      const st = x.norms[sc.i].split(' ').slice(0, 2).join(' ');
      const nd = d >= 0 ? perDev.get(d) ?? 0 : 0;
      const ns = st.length >= 6 ? stems.get(st) ?? 0 : 0;
      if (nd >= 2 || ns >= 2) later.push(sc);
      else {
        kept.push(sc);
        if (d >= 0) perDev.set(d, nd + 1);
        if (st.length >= 6) stems.set(st, ns + 1);
      }
    }
    scored = [...kept, ...later];
    const page = scored.slice(req.offset ?? 0, limit);
    const extra = new Map<number, Partial<GameCard>>();
    for (const sc of page) {
      const e = this.explain(sc.i, seed, sc);
      extra.set(sc.i, { score: this.pertinence(sc, best), reasons: e.reasons, matched: e.matched });
    }
    return { total: scored.length, items: this.cards(page.map((s) => s.i), extra), seedNames: seed.names };
  }

  /* ------------------------------------------------------------ recherche -- */

  titleSearch(text: string, limit = 12): number[] {
    const toks = normalizeTitle(text)
      .split(' ')
      .filter((t) => t.length > 0)
      .slice(0, 8);
    if (!toks.length) return [];
    const q = toks.map((t) => `"${t.replace(/"/g, '')}"*`).join(' AND ');
    let rows: { rowid: number; rank: number }[] = [];
    try {
      rows = this.db.prepare(`SELECT rowid, rank FROM games_fts WHERE games_fts MATCH ? ORDER BY rank LIMIT 300`).all(q) as any[];
    } catch {
      return [];
    }
    const norm = normalizeTitle(text);
    const x = this.idx;
    return rows
      .map((r) => ({ i: x.pos.get(r.rowid), rank: r.rank }))
      .filter((r): r is { i: number; rank: number } => r.i !== undefined && !this.isHidden(x.ids[r.i]))
      .map((r) => {
        const nn = x.norms[r.i];
        let s = -r.rank * 0.3 + x.popularity[r.i] * 6 + x.quality[r.i];
        if (nn === norm) s += 12;
        else if (nn.startsWith(norm)) s += 5;
        return { i: r.i, s };
      })
      .sort((a, b) => b.s - a.s)
      .slice(0, limit)
      .map((r) => r.i);
  }

  parseIntent(text: string): ParsedIntent & { sort?: 'pepite' | 'note' | 'recent'; tagW: Map<number, number>; explicitTags: Map<number, number>; conceptW: Map<string, number>; negTags: number[]; refPositions: number[]; consoleRefs: typeof CONSOLE_REFERENCES } {
    const raw = ` ${text} `;
    const q = raw
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[’']/g, "'");
    const tagW = new Map<number, number>();
    const explicitTags = new Map<number, number>();
    const conceptW = new Map<string, number>();
    const negTags: number[] = [];
    const filters: SearchFilters = {};
    const summary: string[] = [];
    let sort: 'pepite' | 'note' | 'recent' | undefined;
    const consumed: [number, number][] = [];
    const overlaps = (a: number, b: number) => consumed.some(([s, e]) => a < e && b > s);
    // références à d'autres jeux
    const refPositions: number[] = [];
    const references: { id: number; name: string }[] = [];
    const consoleRefs: typeof CONSOLE_REFERENCES = [];
    const refMatch = q.match(REFERENCE_INTRO);
    if (refMatch) {
      const refText = refMatch[1].trim();
      const cons = CONSOLE_REFERENCES.find((c) => c.re.test(` ${refText} `));
      const start = q.indexOf(refMatch[0]);
      if (cons) {
        consoleRefs.push(cons);
        references.push({ id: -1, name: cons.name });
        consumed.push([start, start + refMatch[0].length]);
      } else {
        const hits = this.titleSearch(refText, 5);
        const nRef = normalizeTitle(refText);
        const strong = hits.find((i) => {
          const nn = this.idx.norms[i];
          return nn === nRef || (nn.startsWith(nRef) && nRef.length >= 4) || (nRef.length >= 5 && nn.includes(nRef) && this.idx.revCount[i] > 300);
        });
        if (strong !== undefined) {
          refPositions.push(strong);
          references.push({ id: this.idx.ids[strong], name: this.idx.names[strong] });
          consumed.push([start, start + refMatch[0].length]);
        }
      }
    }
    if (!consoleRefs.length) {
      for (const c of CONSOLE_REFERENCES) {
        const m = q.match(c.re);
        if (m && /zelda|mario|pokemon|animal crossing|bloodborne|minecraft|xenoblade|splatoon|kirby|fire emblem|metroid|genshin|valorant|fortnite/.test(m[0])) {
          consoleRefs.push(c);
          references.push({ id: -1, name: c.name });
          const st = q.indexOf(m[0]);
          consumed.push([st, st + m[0].length]);
          break;
        }
      }
    }
    for (const e of LEXICON) {
      const m = q.match(e.re);
      if (!m || m.index === undefined) continue;
      const st = m.index;
      const en = st + m[0].length;
      if (overlaps(st, en)) continue;
      consumed.push([st, en]);
      const before = q.slice(Math.max(0, st - 22), st + 1);
      const neg = !e.noNeg && NEGATION.test(before.trimEnd() + ' ') ? true : !e.noNeg && NEGATION.test(before);
      if (neg) {
        for (const [t] of e.tags ?? []) negTags.push(t);
        summary.push(`sans ${e.label}`);
        continue;
      }
      for (const [t, wt] of e.tags ?? []) {
        tagW.set(t, Math.max(tagW.get(t) ?? 0, wt));
        explicitTags.set(t, Math.max(explicitTags.get(t) ?? 0, wt));
      }
      for (const [c, wt] of e.concepts ?? []) conceptW.set(c, Math.max(conceptW.get(c) ?? 0, wt));
      const f = typeof e.filters === 'function' ? e.filters(m) : e.filters;
      if (f) {
        for (const [k, v] of Object.entries(f)) {
          if (k === 'modes') filters.modes = [...new Set([...(filters.modes ?? []), ...(v as any[])])];
          else (filters as any)[k] = v;
        }
      }
      if (e.sort) sort = e.sort;
      summary.push(e.label);
    }
    if (negTags.length) filters.tagsNot = negTags;
    for (const c of consoleRefs) {
      for (const [t, wt] of c.tags) tagW.set(t, Math.max(tagW.get(t) ?? 0, wt));
      for (const [k, wt] of c.concepts ?? []) conceptW.set(k, Math.max(conceptW.get(k) ?? 0, wt));
    }
    const x = this.idx;
    return {
      summary,
      references,
      tags: [...tagW.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => ({ id, name: x.tagName(id), dim: dimensionOf(id) })),
      concepts: [...conceptW.keys()].map((id) => ({ id, label: CONCEPT_BY_ID.get(id)?.label ?? id })),
      filters,
      semantic: true,
      sort,
      tagW,
      explicitTags,
      conceptW,
      negTags,
      refPositions,
      consoleRefs,
    };
  }

  async search(req: SearchRequest): Promise<SearchResult> {
    const text = (req.text ?? '').trim();
    const limit = req.limit ?? 48;
    const offset = req.offset ?? 0;
    if (!text) return this.explore(req);
    const intent = this.parseIntent(text);
    const words = text.split(/\s+/).length;
    const understood = intent.tagW.size + intent.conceptW.size + intent.references.length + Object.keys(intent.filters).length;
    const titleHits = this.titleSearch(text, 40);
    // requête courte sans intention → recherche par titre
    if ((understood === 0 && words <= 5 && titleHits.length) || (words <= 3 && titleHits.length && this.idx.norms[titleHits[0]] === normalizeTitle(text))) {
      const filtered = titleHits.filter((i) => this.passes(i, { includeUpcoming: true, ...(req.filters ?? {}) }));
      return { total: filtered.length, items: this.cards(filtered.slice(offset, offset + limit)), mode: 'titre' };
    }
    const filters: SearchFilters = { ...intent.filters, ...(req.filters ?? {}) };
    if (intent.filters.tagsNot || req.filters?.tagsNot) filters.tagsNot = [...(intent.filters.tagsNot ?? []), ...(req.filters?.tagsNot ?? [])];
    // embedding de la requête (modèle local)
    let qEmb: Float32Array | null = null;
    if (this.queryEmbedder && this.idx.embCount > 0) {
      try {
        qEmb = await this.queryEmbedder(text);
      } catch {
        qEmb = null;
      }
    }
    const x = this.idx;
    // graine « virtuelle » construite à partir de l'intention
    const tags = new Map<number, number>();
    // racine de l'IDF : un tag courant demandé explicitement (« monde ouvert ») ne doit pas être écrasé
    for (const [t, wt] of intent.tagW) tags.set(t, wt * Math.sqrt(x.idf.get(t) ?? 1) * DIMENSIONS[dimensionOf(t)].weight * (intent.explicitTags.has(t) ? 1.4 : 1));
    const concepts = new Float32Array(C);
    for (const [c, wt] of intent.conceptW) {
      const ci = CONCEPT_INDEX.get(c);
      if (ci !== undefined) concepts[ci] = Math.min(1, wt);
    }
    let seed: Seed;
    if (intent.refPositions.length) {
      seed = this.seedFromGames(intent.refPositions.map((pos) => ({ pos, w: 1 })));
      // l'intention explicite s'ajoute au modèle
      const sNorm = Math.sqrt([...seed.tags.values()].reduce((a, v) => a + v * v, 0)) || 1;
      const iNorm = Math.sqrt([...tags.values()].reduce((a, v) => a + v * v, 0)) || 1;
      for (const [t, v] of tags) seed.tags.set(t, (seed.tags.get(t) ?? 0) / sNorm + (v / iNorm) * 0.8);
      for (let c = 0; c < C; c++) seed.concepts[c] = Math.max(seed.concepts[c], concepts[c]);
      if (qEmb && seed.emb) seed.emb = normalize(seed.emb.map((v, d) => v * 0.6 + qEmb![d] * 0.4));
      else if (qEmb) seed.emb = qEmb;
    } else {
      seed = { tags, concepts, emb: qEmb, exclude: new Set(), franchises: new Set(), devs: new Set(), names: [] };
    }
    const hasSignal = seed.tags.size > 0 || seed.concepts.some((v) => v > 0) || !!seed.emb;
    let scored: Scored[] = [];
    if (hasSignal) {
      // candidats supplémentaires : jeux porteurs des concepts demandés
      let pool: number[] | undefined;
      if (seed.tags.size === 0 && seed.concepts.some((v) => v > 0)) {
        pool = [];
        for (let i = 0; i < x.n; i++) {
          for (let c = 0; c < C; c++)
            if (seed.concepts[c] > 0 && this.conceptValue(i, c) > 0.25) {
              pool.push(i);
              break;
            }
        }
        if (seed.emb) {
          const top = this.topByEmb(seed.emb, 1500);
          pool.push(...top);
        }
      }
      const audace = intent.sort === 'pepite' ? 0.75 : 0.2;
      scored = this.scoreAgainst(seed, { filters, audace, limit: 600, candidatePool: pool });
      // pour une intention purement « tags », on renforce la couverture des tags demandés
      if (!intent.refPositions.length && intent.tagW.size) {
        const want = intent.explicitTags.size ? intent.explicitTags : intent.tagW;
        const totalW = [...want.values()].reduce((a, b) => a + b, 0);
        for (const sc of scored) {
          let cov = 0;
          for (const [t, wt] of want) cov += Math.min(1, x.hasTag(sc.i, t) * 1.6) * wt;
          sc.s *= 0.3 + 0.9 * (cov / totalW);
        }
      }
      if (intent.sort === 'note') for (const sc of scored) sc.s *= 0.6 + 0.6 * x.quality[sc.i] * x.confidence[sc.i];
      if (intent.sort === 'recent') for (const sc of scored) sc.s *= x.year[sc.i] >= NOW_YEAR - 1 ? 1.2 : 0.8;
      scored.sort((a, b) => b.s - a.s);
    }
    const best = scored[0]?.s ?? 1;
    const sortKey = req.sort && req.sort !== 'pertinence' ? req.sort : null;
    let order = scored.map((s) => s.i);
    if (sortKey) order = this.sortPositions(order, sortKey);
    const page = order.slice(offset, offset + limit);
    const byI = new Map(scored.map((s) => [s.i, s]));
    const extra = new Map<number, Partial<GameCard>>();
    for (const i of page) {
      const sc = byI.get(i);
      if (!sc) continue;
      const e = this.explain(i, seed, sc);
      extra.set(i, { score: this.pertinence(sc, best), reasons: e.reasons, matched: e.matched });
    }
    const { tagW, explicitTags, conceptW, negTags, refPositions, consoleRefs, sort, ...publicIntent } = intent;
    void tagW; void explicitTags; void conceptW; void negTags; void refPositions; void consoleRefs; void sort;
    publicIntent.semantic = !!qEmb;
    const items = this.cards(page, extra);
    return { total: order.length, items, intent: publicIntent, mode: 'langage' };
  }

  topByEmb(q: Float32Array, k: number): number[] {
    const x = this.idx;
    const res: { i: number; s: number }[] = [];
    let thr = -1;
    for (let i = 0; i < x.n; i++) {
      if (!x.hasEmb[i]) continue;
      const s = x.embSim(i, q);
      if (s <= thr) continue;
      res.push({ i, s });
      if (res.length > k * 2) {
        res.sort((a, b) => b.s - a.s);
        res.length = k;
        thr = res[k - 1].s;
      }
    }
    res.sort((a, b) => b.s - a.s);
    return res.slice(0, k).map((r) => r.i);
  }

  sortPositions(list: number[], sort: SortKey): number[] {
    const x = this.idx;
    const key: (i: number) => number = {
      pertinence: (i: number) => -x.quality[i] * (0.3 + x.confidence[i]),
      note: (i: number) => -(x.quality[i] * x.confidence[i] + x.quality[i] * 0.2),
      popularite: (i: number) => -x.revCount[i],
      recent: (i: number) => -(x.releaseTs[i] || 0),
      ancien: (i: number) => x.releaseTs[i] || 9e12,
      prix: (i: number) => (x.free[i] ? 0 : x.price[i] < 0 ? 9e9 : x.price[i]),
      nom: () => 0,
      pepite: (i: number) => -(x.quality[i] * x.confidence[i] * (1 - 0.6 * x.popularity[i])),
      hasard: () => Math.random(),
    }[sort];
    if (sort === 'nom') return [...list].sort((a, b) => x.names[a].localeCompare(x.names[b], 'fr'));
    return [...list].sort((a, b) => key(a) - key(b));
  }

  explore(req: SearchRequest): SearchResult {
    const x = this.idx;
    const f = req.filters ?? {};
    const out: number[] = [];
    for (let i = 0; i < x.n; i++) if (this.passes(i, f) && (x.revCount[i] > 0 || f.upcomingOnly || f.includeUpcoming || f.stores?.length)) out.push(i);
    const sorted = this.sortPositions(out, req.sort ?? 'pertinence');
    const offset = req.offset ?? 0;
    const limit = req.limit ?? 48;
    return { total: sorted.length, items: this.cards(sorted.slice(offset, offset + limit)), mode: 'filtres' };
  }

  facets(): FacetGroup[] {
    const x = this.idx;
    const groups = new Map<DimensionKey, (TagRef & { count: number })[]>();
    for (const [tag, count] of x.tagCount) {
      if (count < 25) continue;
      const dim = dimensionOf(tag);
      if (dim === 'adulte' && this.hideAdult) continue;
      const arr = groups.get(dim) ?? [];
      arr.push({ id: tag, name: x.tagName(tag), dim, count });
      groups.set(dim, arr);
    }
    const order: DimensionKey[] = ['genre', 'ambiance', 'emotion', 'narration', 'theme', 'mecanique', 'visuel', 'mode', 'difficulte', 'rejouabilite', 'meta'];
    return order
      .filter((d) => groups.has(d))
      .map((d) => ({ dim: d, label: DIMENSIONS[d].label, tags: groups.get(d)!.sort((a, b) => b.count - a.count) }));
  }

  /* -------------------------------------------------------------- profil -- */

  private profileWeights(): { pos: number; w: number }[] {
    const x = this.idx;
    const out: { pos: number; w: number }[] = [];
    const now = Date.now();
    for (const [id, g] of this.user.games) {
      const pos = x.pos.get(id);
      if (pos === undefined) continue;
      let w = 0;
      // vos choix dans Atlas priment ; Arcadia complète (favori, note, statut tenus dans le lanceur)
      if (g.favorite || g.arcFav) w += 3;
      const rating = g.rating ?? g.arcRating;
      const done = g.done || g.arcStatus === 'finished';
      if (rating != null) w += (rating - 2.75) * 1.4;
      else if (done) w += 0.8;
      if (g.liked === 1) w += 1.6;
      if (g.liked === -1) w -= 1.4;
      if (g.wishlist) w += 1.0;
      if (g.playing || g.arcStatus === 'playing') w += 1.0;
      if (g.arcStatus === 'backlog') w += 0.5;
      if (g.owned) {
        const pt = g.playtime ?? 0;
        w += pt > 0 ? Math.min(1.6, Math.log10(pt / 60 + 1) * 0.9) : 0.05; // possédé mais jamais lancé : signal faible (offerts, bibliothèque familiale…)
        // temps de jeu comparé à celui des autres joueurs (médiane SteamSpy) : un jeu « dévoré » compte plus
        const med = x.playtime[pos];
        if (pt > 0 && med > 0) {
          const ratio = pt / med;
          if (ratio >= 3) w += 0.8;
          else if (ratio >= 1.5) w += 0.45;
          // lancé puis délaissé depuis longtemps, bien avant la durée habituelle : intérêt faible
          else if (pt < 45 && med > 300 && g.lastPlayed && now - g.lastPlayed > 30 * 86400_000 && !done && rating == null && !(g.favorite || g.arcFav)) w -= 0.35;
        }
        // goûts du moment : ce à quoi vous jouez en ce moment pèse davantage
        if (g.recentMin && g.recentMin >= 60) w += Math.min(0.9, 0.3 + Math.log10(g.recentMin / 60 + 1) * 0.4);
        else if (g.lastPlayed && now - g.lastPlayed < 30 * 86400_000) w += 0.25;
      }
      if (g.arcStatus === 'abandoned' && rating == null && !(g.favorite || g.arcFav)) w -= 1.2;
      if (g.hidden) w -= 1.6;
      if (w !== 0) out.push({ pos, w });
    }
    return out;
  }

  profileSeed(): Seed | null {
    const weights = this.profileWeights();
    const pos = weights.filter((p) => p.w > 0);
    if (pos.length < 1) return null;
    const seed = this.seedFromGames(pos);
    const neg = weights.filter((p) => p.w < 0);
    if (neg.length) {
      const ns = this.seedFromGames(neg.map((p) => ({ pos: p.pos, w: -p.w })));
      seed.negEmb = ns.emb;
      // tags rejetés qui ne sont pas aussi aimés
      const negTags = new Map<number, number>();
      for (const [t, v] of ns.tags) {
        const liked = seed.tags.get(t) ?? 0;
        if (v > liked * 1.5) negTags.set(t, Math.min(0.5, v - liked));
      }
      seed.negTags = negTags;
    }
    // exclure tous les jeux déjà connus
    for (const [id] of this.user.games) {
      const p = this.idx.pos.get(id);
      if (p !== undefined) seed.exclude.add(p);
    }
    seed.franchises.clear();
    // pas de pénalité « même série » sur un profil : avec des centaines de jeux possédés elle
    // coûterait des millions de comparaisons de titres, et le profil ne doit pas bouder les suites
    seed.norms = undefined;
    seed.devs.clear();
    seed.sources = pos.sort((a, b) => b.w - a.w).slice(0, 40);
    return seed;
  }

  profile(): TasteProfile {
    const x = this.idx;
    const weights = this.profileWeights();
    const stats = { favorites: 0, rated: 0, done: 0, wishlist: 0, hidden: 0, owned: 0, liked: 0 };
    for (const g of this.user.games.values()) {
      if (g.favorite || g.arcFav) stats.favorites++;
      if (g.rating != null || g.arcRating != null) stats.rated++;
      if (g.done || g.arcStatus === 'finished') stats.done++;
      if (g.wishlist) stats.wishlist++;
      if (g.hidden) stats.hidden++;
      if (g.owned) stats.owned++;
      if (g.liked === 1) stats.liked++;
    }
    const tagScore = new Map<number, number>();
    const conceptScore = new Float32Array(C);
    let wPos = 0;
    for (const { pos, w } of weights) {
      for (let j = x.tagOff[pos]; j < x.tagOff[pos + 1]; j++) {
        const t = x.tagId[j];
        const d = dimensionOf(t);
        if (d === 'meta' || d === 'adulte') continue;
        tagScore.set(t, (tagScore.get(t) ?? 0) + w * x.tagW[j] * Math.min(2.2, x.idf.get(t) ?? 1));
      }
      if (w > 0) {
        for (let c = 0; c < C; c++) conceptScore[c] += w * this.conceptValue(pos, c);
        wPos += w;
      }
    }
    const sorted = [...tagScore.entries()].sort((a, b) => b[1] - a[1]);
    const max = sorted[0]?.[1] || 1;
    const topTags = sorted.filter(([, v]) => v > 0).slice(0, 24).map(([id, v]) => ({ id, name: x.tagName(id), dim: dimensionOf(id), score: Math.round((v / max) * 100) }));
    const avoided = sorted.filter(([, v]) => v < 0).reverse().slice(0, 10).map(([id, v]) => ({ id, name: x.tagName(id), dim: dimensionOf(id), score: Math.round((-v / max) * 100) }));
    const dimSum = new Map<DimensionKey, { s: number; tags: string[] }>();
    for (const t of topTags) {
      const e = dimSum.get(t.dim) ?? { s: 0, tags: [] };
      e.s += t.score;
      if (e.tags.length < 4) e.tags.push(t.name);
      dimSum.set(t.dim, e);
    }
    const dmax = Math.max(1, ...[...dimSum.values()].map((d) => d.s));
    const dims = (['genre', 'ambiance', 'emotion', 'narration', 'theme', 'mecanique', 'visuel', 'mode', 'difficulte', 'rejouabilite'] as DimensionKey[]).map((d) => ({
      dim: d, label: DIMENSIONS[d].label, score: Math.round(((dimSum.get(d)?.s ?? 0) / dmax) * 100), tags: dimSum.get(d)?.tags ?? [],
    }));
    const concepts = CONCEPTS.map((c, k) => ({ id: c.id, label: c.label, score: wPos ? Math.round((conceptScore[k] / wPos) * 100) : 0 }))
      .filter((c) => c.score >= 15)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
    const signals = weights.length;
    return { ready: weights.some((w) => w.w > 0), signals, topTags, avoided, dims, concepts, persona: persona(topTags, avoided), stats };
  }

  recommendations(limit = 30, offset = 0, filters?: SearchFilters) {
    const seed = this.profileSeed();
    if (!seed) return { total: 0, items: [] as GameCard[], ready: false };
    const scored = this.scoreAgainst(seed, { filters, audace: 0.35, limit: 400 });
    // diversité : pas plus de 2 jeux d'une même franchise ou d'un même studio
    const seenF = new Map<number, number>();
    const seenD = new Map<number, number>();
    const diverse: Scored[] = [];
    for (const sc of scored) {
      const f = this.idx.franchise[sc.i];
      const d = this.idx.dev[sc.i];
      if (f >= 0 && (seenF.get(f) ?? 0) >= 2) continue;
      if (d >= 0 && (seenD.get(d) ?? 0) >= 2) continue;
      if (f >= 0) seenF.set(f, (seenF.get(f) ?? 0) + 1);
      if (d >= 0) seenD.set(d, (seenD.get(d) ?? 0) + 1);
      diverse.push(sc);
    }
    const best = diverse[0]?.s ?? 1;
    const page = diverse.slice(offset, offset + limit);
    const extra = new Map<number, Partial<GameCard>>();
    for (const sc of page) {
      const e = this.explain(sc.i, seed, sc);
      extra.set(sc.i, { score: this.pertinence(sc, best), reasons: e.reasons, matched: e.matched });
    }
    return { total: diverse.length, items: this.cards(page.map((s) => s.i), extra), ready: true };
  }

  /**
   * Jeux dont il faut lire les avis en premier : ceux qui composent votre profil (leurs concepts
   * nourrissent vos goûts), puis les meilleurs candidats à vous être recommandés.
   */
  enrichTargets(limit = 3000): number[] {
    const x = this.idx;
    const ok = (i: number) => !x.enriched[i] && (x.stores[i] & ST.steam) !== 0 && x.revCount[i] >= 20;
    const out = new Set<number>();
    const weights = [...this.profileWeights()].sort((a, b) => Math.abs(b.w) - Math.abs(a.w));
    for (const { pos } of weights) if (ok(pos)) out.add(x.ids[pos]);
    const seed = this.profileSeed();
    if (seed) for (const sc of this.scoreAgainst(seed, { audace: 0.35, limit })) if (ok(sc.i)) out.add(x.ids[sc.i]);
    return [...out];
  }

  /** Pourquoi ce jeu pourrait plaire (fiche détaillée). */
  forYou(id: number): string[] {
    const i = this.idx.pos.get(id);
    const seed = this.profileSeed();
    if (i === undefined || !seed) return [];
    seed.exclude.delete(i);
    const sc = this.scoreAgainst(seed, { limit: 1, candidatePool: [i], filters: { includeUpcoming: true } })[0];
    if (!sc) return [];
    const e = this.explain(i, seed, sc);
    const pct = this.pertinence(sc, Math.max(sc.s, 0.5));
    return [`Correspondance avec vos goûts : ${pct} %`, ...e.reasons];
  }

  /* ---------------------------------------------------------- collections -- */

  collectionDefs(): (CollectionInfo & { pick: (i: number) => number })[] {
    const x = this.idx;
    const cv = (i: number, c: string) => this.conceptValue(i, CONCEPT_INDEX.get(c) ?? -1);
    const q = (i: number) => x.quality[i] * (0.4 + 0.6 * x.confidence[i]);
    const tg = (i: number, t: number) => x.hasTag(i, t);
    const yearsAgo = (i: number) => (x.year[i] ? NOW_YEAR - x.year[i] : 0);
    const rp = (i: number) => x.revPct[i];
    const rc = (i: number) => x.revCount[i];
    return [
      { id: 'pepites', title: 'Les pépites cachées', subtitle: 'Adorées par leurs joueurs, ignorées du grand public', icon: 'gem', accent: '#f2b84b',
        pick: (i) => (rp(i) >= 93 && rc(i) >= 80 && rc(i) <= 4000 ? q(i) * (1.2 - x.popularity[i]) + cv(i, 'underrated') * 0.3 : 0) },
      { id: 'quatrieme-mur', title: 'Ils brisent le quatrième mur', subtitle: 'Des jeux qui savent que vous êtes là', icon: 'scan-eye', accent: '#e05d7a',
        pick: (i) => { const v = Math.max(x.conceptOf(i, CONCEPT_INDEX.get('fourth_wall')!), x.conceptOf(i, CONCEPT_INDEX.get('meta')!) * 0.85); return v >= 0.3 && rp(i) >= 75 ? v * (0.5 + q(i)) : 0; } },
      { id: 'cerveau', title: 'Ils retournent le cerveau', subtitle: 'Twists, vertiges et réalités qui vacillent', icon: 'brain', accent: '#9b7bff',
        pick: (i) => { const v = Math.max(x.conceptOf(i, CONCEPT_INDEX.get('mind_bending')!), x.conceptOf(i, CONCEPT_INDEX.get('plot_twist')!) * 0.9) + (tg(i, T.PSYCHOLOGICAL) + tg(i, T.SURREAL) + tg(i, T.PHILOSOPHICAL)) * 0.15; return v >= 0.35 && rp(i) >= 85 && rc(i) >= 100 ? v * q(i) : 0; } },
      { id: 'emotions', title: 'Émotionnellement marquants', subtitle: 'Ceux qui laissent une trace longtemps après le générique', icon: 'heart-crack', accent: '#ff7a6b',
        pick: (i) => { const v = cv(i, 'tearjerker') + tg(i, T.EMOTIONAL) * 0.5 + cv(i, 'bittersweet') * 0.3; return v >= 0.5 && rp(i) >= 88 && rc(i) >= 150 ? v * q(i) : 0; } },
      { id: 'originaux', title: 'Les concepts les plus originaux', subtitle: 'Des idées que vous n’avez jamais vues ailleurs', icon: 'sparkles', accent: '#4fd1c5',
        pick: (i) => { const v = cv(i, 'original') + tg(i, T.EXPERIMENTAL) * 0.6 + cv(i, 'weird') * 0.2; return v >= 0.5 && rp(i) >= 88 && rc(i) >= 100 ? v * q(i) : 0; } },
      { id: 'courts', title: 'Courts mais mémorables', subtitle: 'Une soirée suffit, le souvenir reste', icon: 'hourglass', accent: '#ffb86b',
        pick: (i) => { const short = tg(i, T.SHORT) > 0.3 || cv(i, 'one_sitting') > 0.4 || (x.playtime[i] > 0 && x.playtime[i] <= 200); return short && rp(i) >= 92 && rc(i) >= 200 ? q(i) * (1 + cv(i, 'tearjerker') * 0.2 + cv(i, 'original') * 0.2) : 0; } },
      { id: 'addictifs', title: 'Extrêmement addictifs', subtitle: '« Encore une partie » — et il est 3 h du matin', icon: 'infinity', accent: '#f06292',
        pick: (i) => { const v = cv(i, 'addictive') + tg(i, T.ADDICTIVE) * 0.5 + tg(i, T.REPLAY) * 0.3 + (x.playtime[i] > 3000 ? 0.3 : 0); return v >= 0.6 && rp(i) >= 88 && rc(i) >= 500 ? v * q(i) : 0; } },
      { id: 'gratuits-meconnus', title: 'Les meilleurs gratuits dont personne ne parle', subtitle: '0 €, et pourtant…', icon: 'gift', accent: '#7bd88f',
        pick: (i) => (x.free[i] && rp(i) >= 88 && rc(i) >= 60 && rc(i) <= 6000 && !tg(i, T.MMO) ? q(i) * (1.15 - x.popularity[i] * 0.6) : 0) },
      { id: 'oublies', title: 'Injustement oubliés', subtitle: 'Des merveilles d’hier passées sous les radars', icon: 'archive-restore', accent: '#c9a26b',
        pick: (i) => (yearsAgo(i) >= 8 && rp(i) >= 90 && rc(i) >= 100 && rc(i) <= 3000 ? q(i) * (1.1 - x.popularity[i] * 0.5) : 0) },
      { id: 'frissons', title: 'L’horreur qui hante', subtitle: 'Malaise, tension, et nuits blanches', icon: 'ghost', accent: '#b3261e',
        pick: (i) => { const v = tg(i, T.HORROR) + tg(i, T.PSY_HORROR) + cv(i, 'unsettling') * 0.6 + cv(i, 'terrifying') * 0.4; return v >= 0.8 && rp(i) >= 88 && rc(i) >= 200 ? v * q(i) : 0; } },
      { id: 'douceur', title: 'Bulles de douceur', subtitle: 'Des jeux qui font du bien', icon: 'cloud-sun', accent: '#8fd3ff',
        pick: (i) => { const v = tg(i, T.COZY) + tg(i, T.RELAXING) * 0.7 + tg(i, T.WHOLESOME) * 0.7 + cv(i, 'cozy') * 0.5; return v >= 0.8 && rp(i) >= 90 && rc(i) >= 150 && !tg(i, T.HORROR) ? v * q(i) : 0; } },
      { id: 'canape', title: 'À deux sur le canapé', subtitle: 'Coop locale et écran partagé', icon: 'sofa', accent: '#ffcf5c',
        pick: (i) => (x.modes[i] & MODE.local && rp(i) >= 88 && rc(i) >= 300 ? q(i) * (1 + tg(i, T.LOCAL_COOP) * 0.3) : 0) },
      { id: 'coop', title: 'Soirées coop entre amis', subtitle: 'Le plaisir de jouer ensemble, en ligne', icon: 'users', accent: '#6bc1ff',
        pick: (i) => (x.modes[i] & MODE.coop && rp(i) >= 88 && rc(i) >= 500 ? q(i) * (1 + cv(i, 'with_friends') * 0.3 + tg(i, T.ONLINE_COOP) * 0.2) : 0) },
      { id: 'chefs-doeuvre', title: 'Chefs-d’œuvre incontestés', subtitle: 'Le panthéon, selon des centaines de milliers de joueurs', icon: 'crown', accent: '#ffd36b',
        pick: (i) => (rp(i) >= 95 && rc(i) >= 15000 ? x.quality[i] + x.popularity[i] * 0.2 : 0) },
      { id: 'petits-prix', title: 'Grands jeux, petits prix', subtitle: 'Moins de 5 € (prix au dernier relevé)', icon: 'coins', accent: '#9ee37d',
        pick: (i) => (!x.free[i] && x.price[i] > 0 && x.price[i] <= 500 && rp(i) >= 93 && rc(i) >= 500 ? q(i) : 0) },
      { id: 'promos', title: 'Belles promotions du moment', subtitle: 'Au moins −50 % sur Steam (dernière synchronisation)', icon: 'badge-percent', accent: '#ff9f43',
        pick: (i) => (x.discount[i] >= 50 && rp(i) >= 85 && rc(i) >= 300 ? q(i) * (1 + x.discount[i] / 200) : 0) },
      { id: 'mondes', title: 'Mondes à explorer librement', subtitle: 'Partir droit devant, juste pour voir', icon: 'compass', accent: '#5fd4a0',
        pick: (i) => { const v = tg(i, T.OPEN_WORLD) + tg(i, T.EXPLORATION) + cv(i, 'exploration_freedom') * 0.5; return v >= 1 && rp(i) >= 88 && rc(i) >= 500 ? v * q(i) : 0; } },
      { id: 'histoires', title: 'Des histoires qui restent', subtitle: 'Écriture, choix et personnages inoubliables', icon: 'book-open', accent: '#e2b07a',
        pick: (i) => { const v = tg(i, T.STORY_RICH) + tg(i, T.CHOICES) * 0.5 + cv(i, 'writing') * 0.6; return v >= 0.9 && rp(i) >= 92 && rc(i) >= 300 ? v * q(i) : 0; } },
      { id: 'etranges', title: 'Délicieusement étranges', subtitle: 'Surréalistes, oniriques, inclassables', icon: 'orbit', accent: '#d98cff',
        pick: (i) => { const v = tg(i, T.SURREAL) + tg(i, T.PSYCHEDELIC) + tg(i, T.ABSTRACT) * 0.5 + cv(i, 'weird') * 0.5; return v >= 0.8 && rp(i) >= 88 && rc(i) >= 80 ? v * q(i) : 0; } },
      { id: 'enquetes', title: 'Enquêtes et mystères', subtitle: 'Indices, déductions et vérités cachées', icon: 'search', accent: '#7aa7ff',
        pick: (i) => { const v = tg(i, T.DETECTIVE) + tg(i, T.INVESTIGATION) + tg(i, T.MYSTERY) * 0.6 + cv(i, 'secrets') * 0.3; return v >= 0.9 && rp(i) >= 88 && rc(i) >= 150 ? v * q(i) : 0; } },
      { id: 'enigmes', title: 'Énigmes de génie', subtitle: 'Pour les moments « eurêka »', icon: 'puzzle', accent: '#66e0d0',
        pick: (i) => { const v = tg(i, T.PUZZLE) + cv(i, 'aha_puzzles') * 0.8 + tg(i, T.LOGIC) * 0.4; return v >= 0.9 && rp(i) >= 93 && rc(i) >= 300 ? v * q(i) : 0; } },
      { id: 'tenaces', title: 'Pour les âmes tenaces', subtitle: 'Difficiles, justes, gratifiants', icon: 'swords', accent: '#ff6b6b',
        pick: (i) => { const v = tg(i, T.DIFFICULT) + tg(i, T.SOULSLIKE) + tg(i, T.UNFORGIVING) * 0.6 + cv(i, 'brutal') * 0.4; return v >= 0.9 && rp(i) >= 88 && rc(i) >= 500 ? v * q(i) : 0; } },
      { id: 'recents', title: 'Sorties récentes acclamées', subtitle: 'Les nouveautés que les joueurs adorent déjà', icon: 'flame', accent: '#ff8a5c',
        pick: (i) => { const age = Date.now() / 1000 - x.releaseTs[i]; return !x.upcoming[i] && age > 0 && age < 200 * 86400 && rp(i) >= 90 && rc(i) >= 80 ? q(i) + x.popularity[i] * 0.3 : 0; } },
      { id: 'gamepass', title: 'Inclus dans le PC Game Pass', subtitle: 'Déjà dans votre abonnement si vous l’avez', icon: 'library', accent: '#7cc576',
        pick: (i) => (x.stores[i] & ST.gamepass ? 0.3 + q(i) + x.popularity[i] * 0.3 : 0) },
      { id: 'itch', title: 'Trésors d’itch.io', subtitle: 'La crème de la scène indépendante', icon: 'feather', accent: '#fa5c5c',
        pick: (i) => (x.stores[i] & ST.itch && !(x.stores[i] & ST.steam) && rc(i) >= 20 ? x.quality[i] * (0.5 + x.popularity[i]) : 0) },
      { id: 'pixel', title: 'Le pixel art à son sommet', subtitle: 'Chaque pixel à sa place', icon: 'grid-3x3', accent: '#ffcc66',
        pick: (i) => (tg(i, T.PIXEL) > 0.4 && rp(i) >= 94 && rc(i) >= 500 ? q(i) * (1 + tg(i, T.BEAUTIFUL) * 0.3 + tg(i, T.GREAT_OST) * 0.2) : 0) },
      { id: 'soiree-histoire', title: 'Une soirée, une histoire', subtitle: 'Des récits complets en quelques heures', icon: 'moon-star', accent: '#a8b4ff',
        pick: (i) => { const short = tg(i, T.SHORT) > 0.3 || (x.playtime[i] > 0 && x.playtime[i] <= 240); const story = tg(i, T.STORY_RICH) + tg(i, T.NARRATIVE) + tg(i, T.WALKING_SIM) * 0.5; return short && story >= 0.6 && rp(i) >= 90 && rc(i) >= 150 ? q(i) * story : 0; } },
    ];
  }

  private collectionList(id: string): number[] {
    const cached = this.collectionsCache.get(id);
    if (cached) return cached;
    const def = this.collectionDefs().find((c) => c.id === id);
    if (!def) return [];
    const x = this.idx;
    const res: { i: number; s: number }[] = [];
    for (let i = 0; i < x.n; i++) {
      if (x.upcoming[i]) continue;
      const s = def.pick(i);
      if (s > 0) res.push({ i, s });
    }
    res.sort((a, b) => b.s - a.s);
    const list = res.slice(0, 600).map((r) => r.i);
    this.collectionsCache.set(id, list);
    return list;
  }

  collections(withPreview = 8): CollectionInfo[] {
    return this.collectionDefs()
      .map(({ pick, ...info }) => {
        void pick;
        const list = this.collectionList(info.id).filter((i) => !this.isHidden(this.idx.ids[i]));
        return { ...info, count: list.length, preview: withPreview ? this.cards(list.slice(0, withPreview)) : undefined };
      })
      .filter((c) => (c.count ?? 0) >= 4);
  }

  collection(id: string, offset = 0, limit = 48, personalize = false) {
    let list = this.collectionList(id).filter((i) => !this.isHidden(this.idx.ids[i]));
    if (personalize) {
      const seed = this.profileSeed();
      if (seed) {
        const scored = this.scoreAgainst(seed, { candidatePool: list, limit: list.length, filters: { includeUpcoming: true } });
        const rank = new Map(scored.map((s, k) => [s.i, k]));
        list = [...list].sort((a, b) => (rank.get(a) ?? 1e9) * 0.7 + list.indexOf(a) * 0.3 - ((rank.get(b) ?? 1e9) * 0.7 + list.indexOf(b) * 0.3));
      }
    }
    const info = this.collectionDefs().find((c) => c.id === id);
    return { info: info ? { ...info, pick: undefined, count: list.length } : null, total: list.length, items: this.cards(list.slice(offset, offset + limit)) };
  }

  /* -------------------------------------------------- modes de découverte -- */

  private weightedPick(list: { i: number; w: number }[]): number | null {
    const total = list.reduce((a, b) => a + b.w, 0);
    if (total <= 0) return null;
    let r = Math.random() * total;
    for (const e of list) {
      r -= e.w;
      if (r <= 0) return e.i;
    }
    return list[list.length - 1]?.i ?? null;
  }

  roulette(c: RouletteCriteria): { game: GameCard | null; pool: number; strip: GameCard[] } {
    const x = this.idx;
    const f: SearchFilters = {
      tagsAny: c.tagsAny?.length ? c.tagsAny : undefined,
      priceMax: c.maxPriceCents ?? undefined,
      freeOnly: c.freeOnly,
      minReviewPct: c.minReviewPct ?? 80,
      minReviews: c.obscure ? 30 : 100,
      maxReviews: c.obscure ? 3000 : undefined,
      durationMax: c.maxHours ?? undefined,
      modes: c.modes?.length ? c.modes : undefined,
      yearMin: c.yearMin,
    };
    let seed: Seed | null = null;
    if (c.personalized) seed = this.profileSeed();
    const pool: { i: number; w: number }[] = [];
    if (seed) {
      for (const sc of this.scoreAgainst(seed, { filters: f, limit: 300, audace: c.obscure ? 0.7 : 0.3 })) pool.push({ i: sc.i, w: sc.s });
    } else {
      for (let i = 0; i < x.n; i++) {
        if (this.user.games.has(x.ids[i])) continue;
        if (!this.passes(i, f)) continue;
        pool.push({ i, w: Math.pow(x.quality[i], 4) * (0.3 + x.confidence[i]) });
      }
    }
    const pick = this.weightedPick(pool);
    const strip: number[] = [];
    for (let k = 0; k < 18 && pool.length; k++) strip.push(pool[Math.floor(Math.random() * pool.length)].i);
    return { game: pick != null ? this.cards([pick])[0] : null, pool: pool.length, strip: this.cards(strip) };
  }

  swipeDeck(n = 20): GameCard[] {
    const x = this.idx;
    const seed = this.profileSeed();
    const out: number[] = [];
    const used = new Set<number>();
    const ok = (i: number) => !used.has(i) && !this.user.games.has(x.ids[i]) && !this.user.seen.has(x.ids[i]) && x.hasDesc[i];
    if (seed) {
      const scored = this.scoreAgainst(seed, { limit: 400, audace: 0.45, filters: { minReviewPct: 75, minReviews: 50 } });
      for (const sc of scored) {
        if (out.length >= Math.round(n * 0.6)) break;
        if (Math.random() < 0.35 || !ok(sc.i)) continue;
        out.push(sc.i);
        used.add(sc.i);
      }
    }
    let guard = 0;
    while (out.length < n && guard++ < 20000) {
      const i = Math.floor(Math.random() * x.n);
      if (!ok(i) || x.revCount[i] < 300 || x.revPct[i] < 85 || x.upcoming[i]) continue;
      out.push(i);
      used.add(i);
    }
    // mélange
    for (let k = out.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [out[k], out[j]] = [out[j], out[k]];
    }
    return this.cards(out);
  }

  blind(personal = true): { id: number; pitch: string; tags: TagRef[]; era: string; price: string; reviewHint: string } | null {
    const x = this.idx;
    const seed = personal ? this.profileSeed() : null;
    let pick: number | null = null;
    if (seed) {
      const s = this.scoreAgainst(seed, { limit: 120, audace: 0.5, filters: { minReviewPct: 85, minReviews: 200 } }).filter((sc) => x.hasDesc[sc.i]);
      pick = this.weightedPick(s.map((sc) => ({ i: sc.i, w: sc.s })));
    }
    for (let guard = 0; pick == null && guard < 30000; guard++) {
      const i = Math.floor(Math.random() * x.n);
      if (x.revCount[i] >= 500 && x.revPct[i] >= 88 && x.hasDesc[i] && !this.user.games.has(x.ids[i]) && !x.upcoming[i]) pick = i;
    }
    if (pick == null) return null;
    const row = this.db.prepare(`SELECT short_desc, franchise FROM games WHERE id=?`).get(x.ids[pick]) as { short_desc: string; franchise: string | null };
    let pitch = String(row?.short_desc ?? '');
    const words = new Set<string>();
    for (const part of [x.names[pick], row?.franchise ?? ''].join(' ').split(/[\s:–\-—,.!?™®]+/)) if (part.length >= 3) words.add(part);
    for (const w of [...words].sort((a, b) => b.length - a.length)) pitch = pitch.replace(new RegExp(escapeRe(w), 'gi'), '▇▇▇');
    const tags = x.tagsOf(pick)
      .filter((t) => !['meta', 'adulte'].includes(dimensionOf(t.id)))
      .slice(0, 7)
      .map((t) => ({ id: t.id, name: x.tagName(t.id), dim: dimensionOf(t.id) }));
    const y = x.year[pick];
    const era = y ? `${Math.floor(y / 5) * 5} – ${Math.floor(y / 5) * 5 + 4}` : 'date inconnue';
    const price = x.free[pick] ? 'Gratuit' : x.price[pick] <= 0 ? 'Prix inconnu' : x.price[pick] < 1000 ? 'Moins de 10 €' : x.price[pick] < 2500 ? 'Entre 10 et 25 €' : 'Plus de 25 €';
    const reviewHint = x.revPct[pick] >= 95 ? 'Acclamé par ses joueurs' : x.revPct[pick] >= 90 ? 'Très apprécié' : 'Apprécié';
    return { id: x.ids[pick], pitch, tags, era, price, reviewHint };
  }

  tonight(r: TonightRequest) {
    const x = this.idx;
    const MOODS: Record<string, { tags: [number, number][]; concepts?: [string, number][] }> = {
      frissonner: { tags: [[T.HORROR, 1], [T.PSY_HORROR, 0.8], [T.THRILLER, 0.5]], concepts: [['unsettling', 0.8], ['terrifying', 0.8]] },
      rire: { tags: [[T.FUNNY, 1], [T.COMEDY, 0.9], [T.PARTY_GAME, 0.3]], concepts: [['hilarious', 1]] },
      reflechir: { tags: [[T.PUZZLE, 1], [T.LOGIC, 0.6], [T.STRATEGY, 0.5]], concepts: [['aha_puzzles', 1]] },
      emotion: { tags: [[T.EMOTIONAL, 1], [T.STORY_RICH, 0.7]], concepts: [['tearjerker', 1], ['bittersweet', 0.5]] },
      decompresser: { tags: [[T.COZY, 1], [T.RELAXING, 1], [T.CASUAL, 0.5], [T.WHOLESOME, 0.6]], concepts: [['cozy', 1]] },
      adrenaline: { tags: [[T.FAST, 1], [T.ACTION, 0.7], [T.ACTION_ROGUELIKE, 0.5], [T.FPS, 0.4]] },
      explorer: { tags: [[T.EXPLORATION, 1], [T.OPEN_WORLD, 0.7], [T.ATMOSPHERIC, 0.6]], concepts: [['exploration_freedom', 0.8]] },
      histoire: { tags: [[T.STORY_RICH, 1], [T.NARRATIVE, 0.7], [T.CHOICES, 0.5]], concepts: [['writing', 0.8]] },
      creer: { tags: [[T.BUILDING, 1], [T.SANDBOX, 0.8], [T.CRAFTING, 0.6], [T.AUTOMATION, 0.5], [T.CITY_BUILDER, 0.5]] },
      surprendre: { tags: [[T.EXPERIMENTAL, 1], [T.SURREAL, 0.7]], concepts: [['original', 1], ['weird', 0.6], ['mind_bending', 0.5]] },
    };
    const mood = MOODS[r.mood] ?? MOODS.surprendre;
    const f: SearchFilters = { minReviewPct: 80, minReviews: 50 };
    const sessionTags: [number, number][] = [];
    if (r.time === '30min') sessionTags.push([T.ROGUELIKE, 0.4], [T.ROGUELITE, 0.4], [T.CARD, 0.3], [T.PUZZLE, 0.2], [5154, 0.3], [T.CASUAL, 0.3]);
    if (r.time === '1-2h') sessionTags.push([T.SHORT, 0.4], [T.ROGUELITE, 0.3]);
    if (r.time === 'soiree') f.durationMax = 4;
    if (r.time === 'weekend') f.durationMax = 15;
    if (r.time === 'long') f.durationMin = 30;
    if (r.social === 'solo') f.modes = ['solo'];
    if (r.social === 'amis') f.modes = ['coop', 'multi'];
    if (r.budget === 'gratuit') f.freeOnly = true;
    const tags = new Map<number, number>();
    for (const [t, w] of [...mood.tags, ...sessionTags]) tags.set(t, Math.max(tags.get(t) ?? 0, w) * (x.idf.get(t) ?? 1) * DIMENSIONS[dimensionOf(t)].weight);
    if (r.energy === 'calme') tags.set(T.RELAXING, (tags.get(T.RELAXING) ?? 0) + 0.5);
    if (r.energy === 'intense') tags.set(T.FAST, (tags.get(T.FAST) ?? 0) + 0.5);
    const concepts = new Float32Array(C);
    for (const [c, w] of mood.concepts ?? []) concepts[CONCEPT_INDEX.get(c)!] = w;
    const seed: Seed = { tags, concepts, emb: null, exclude: new Set(), franchises: new Set(), devs: new Set(), names: [] };
    const prof = this.profileSeed();
    if (prof?.emb) seed.emb = prof.emb; // la personnalité de l'utilisateur colore les résultats
    let pool: number[] | undefined;
    if (r.budget === 'possede') {
      pool = [];
      for (const [id, g] of this.user.games) if (g.owned && !g.hidden) { const p = x.pos.get(id); if (p !== undefined) pool.push(p); }
    }
    const scored = this.scoreAgainst(seed, { filters: f, limit: 200, audace: 0.3, candidatePool: pool });
    // privilégie les jeux possédés non terminés
    for (const sc of scored) {
      const g = this.user.games.get(x.ids[sc.i]);
      if (g?.owned && !g.done && g.arcStatus !== 'finished' && g.arcStatus !== 'abandoned') sc.s *= g.arcStatus === 'backlog' || g.arcStatus === 'playing' ? 1.5 : 1.35;
      if (g?.done || g?.hidden || g?.arcStatus === 'finished' || g?.arcStatus === 'abandoned') sc.s *= 0.2;
      if (this.user.seen.has(x.ids[sc.i])) sc.s *= 0.9;
    }
    scored.sort((a, b) => b.s - a.s);
    // un peu de hasard parmi les meilleurs pour varier chaque soir
    const top = scored.slice(0, 40);
    for (let k = top.length - 1; k > 0; k--) {
      if (Math.random() < 0.35) {
        const j = Math.max(0, k - 1 - Math.floor(Math.random() * 4));
        [top[k], top[j]] = [top[j], top[k]];
      }
    }
    const page = top.slice(0, 12);
    const best = page[0]?.s ?? 1;
    const extra = new Map<number, Partial<GameCard>>();
    for (const sc of page) {
      const e = this.explain(sc.i, seed, sc);
      const g = this.user.games.get(x.ids[sc.i]);
      const reasons = [...(g?.owned ? ['Déjà dans votre bibliothèque'] : []), ...e.reasons];
      extra.set(sc.i, { score: this.pertinence(sc, best), reasons, matched: e.matched });
    }
    return this.cards(page.map((s) => s.i), extra);
  }

  gemsRadar(limit = 40, offset = 0) {
    const x = this.idx;
    const seed = this.profileSeed();
    const filters: SearchFilters = { minReviewPct: 92, minReviews: 40, maxReviews: 3000 };
    let order: { i: number; s: number; sc?: Scored }[];
    if (seed) {
      order = this.scoreAgainst(seed, { filters, audace: 0.85, limit: 400 }).map((sc) => ({ i: sc.i, s: sc.s * (0.6 + x.quality[sc.i]), sc }));
    } else {
      order = [];
      for (let i = 0; i < x.n; i++) if (this.passes(i, filters)) order.push({ i, s: x.quality[i] * x.confidence[i] * (1.2 - x.popularity[i]) });
    }
    order.sort((a, b) => b.s - a.s);
    const page = order.slice(offset, offset + limit);
    const extra = new Map<number, Partial<GameCard>>();
    for (const p of page) {
      const reasons = [`${x.revPct[p.i]} % d’avis positifs sur ${x.revCount[p.i].toLocaleString('fr-FR')} évaluations`];
      if (seed && p.sc) reasons.push(...this.explain(p.i, seed, p.sc).reasons.slice(0, 2));
      extra.set(p.i, { reasons, score: p.sc ? this.pertinence(p.sc, order[0].sc?.s ?? 1) : undefined });
    }
    return { total: order.length, items: this.cards(page.map((p) => p.i), extra) };
  }

  upcomingRadar(limit = 40, offset = 0) {
    const x = this.idx;
    const seed = this.profileSeed();
    const filters: SearchFilters = { upcomingOnly: true };
    let order: { i: number; s: number; sc?: Scored }[] = [];
    const now = Date.now() / 1000;
    const known = (i: number) => x.releaseTs[i] > now && x.releaseTs[i] < now + 2 * 365 * 86400;
    if (seed) {
      order = this.scoreAgainst(seed, { filters, audace: 0, limit: 600 })
        .filter((sc) => x.hasDesc[sc.i])
        .map((sc) => ({ i: sc.i, s: sc.s * (known(sc.i) ? 1.15 : 1), sc }));
    } else {
      for (let i = 0; i < x.n; i++) {
        if (!x.upcoming[i] || !x.hasDesc[i] || !this.passes(i, filters)) continue;
        const tags = x.tagOff[i + 1] - x.tagOff[i];
        if (tags < 8) continue; // les fiches bien renseignées ont plus de tags
        order.push({ i, s: tags / 20 + (known(i) ? 0.5 : 0) + (x.stores[i] & ST.gamepass ? 0.3 : 0) });
      }
    }
    order.sort((a, b) => b.s - a.s);
    const page = order.slice(offset, offset + limit);
    const extra = new Map<number, Partial<GameCard>>();
    for (const p of page) {
      if (seed && p.sc) {
        const e = this.explain(p.i, seed, p.sc);
        extra.set(p.i, { reasons: e.reasons, matched: e.matched, score: this.pertinence(p.sc, order[0].sc?.s ?? 1) });
      }
    }
    return { total: order.length, items: this.cards(page.map((p) => p.i), extra), personalized: !!seed };
  }

  graph(id: number, breadth = 12, depth2 = 4): { nodes: GraphNode[]; edges: GraphEdge[] } {
    const x = this.idx;
    const center = x.pos.get(id);
    if (center === undefined) return { nodes: [], edges: [] };
    const nodes = new Map<number, { score: number; depth: number }>();
    const edges: GraphEdge[] = [];
    nodes.set(center, { score: 100, depth: 0 });
    const first = this.scoreAgainst(this.seedFromGames([{ pos: center, w: 1 }]), { limit: breadth, audace: 0.2, filters: { minReviews: 20 } });
    const best = first[0]?.s ?? 1;
    for (const sc of first) {
      nodes.set(sc.i, { score: this.pertinence(sc, best), depth: 1 });
      edges.push({ a: x.ids[center], b: x.ids[sc.i], w: sc.s / best });
    }
    for (const sc of first.slice(0, Math.min(first.length, 9))) {
      const second = this.scoreAgainst(this.seedFromGames([{ pos: sc.i, w: 1 }]), { limit: depth2 + 3, audace: 0.2, filters: { minReviews: 20 }, lite: true });
      const b2 = second[0]?.s ?? 1;
      let added = 0;
      for (const s2 of second) {
        if (s2.i === center) continue;
        if (!nodes.has(s2.i)) {
          if (added >= depth2) continue;
          nodes.set(s2.i, { score: this.pertinence(s2, b2), depth: 2 });
          added++;
        }
        edges.push({ a: x.ids[sc.i], b: x.ids[s2.i], w: (s2.s / b2) * 0.8 });
      }
    }
    const positions = [...nodes.keys()];
    const cards = this.cards(positions);
    const outNodes: GraphNode[] = cards.map((c, k) => ({
      id: c.id, name: c.name, img: c.img, score: nodes.get(positions[k])!.score, depth: nodes.get(positions[k])!.depth,
      reviewPct: c.reviewPct, reviewCount: c.reviewCount, tags: c.tags.slice(0, 3).map((t) => t.name),
    }));
    // dédoublonne les arêtes
    const seen = new Set<string>();
    const uniq = edges.filter((e) => {
      const k = e.a < e.b ? `${e.a}-${e.b}` : `${e.b}-${e.a}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { nodes: outNodes, edges: uniq };
  }

  /** Sélection de jeux populaires pour l'accueil du premier lancement. */
  onboardingPicks(limit = 60): GameCard[] {
    const x = this.idx;
    const res: { i: number; s: number }[] = [];
    for (let i = 0; i < x.n; i++) {
      if (x.revCount[i] < 20000 || x.revPct[i] < 80 || x.upcoming[i]) continue;
      res.push({ i, s: x.popularity[i] + x.quality[i] * 0.5 });
    }
    res.sort((a, b) => b.s - a.s);
    // diversité des genres : on évite d'en avoir trop d'un même genre principal
    const byGenre = new Map<number, number>();
    const out: number[] = [];
    for (const r of res) {
      const g = x.tagId[x.tagOff[r.i]] ?? 0;
      if ((byGenre.get(g) ?? 0) >= 6) continue;
      byGenre.set(g, (byGenre.get(g) ?? 0) + 1);
      out.push(r.i);
      if (out.length >= limit) break;
    }
    return this.cards(out);
  }
}

export const LANG_BITS: Record<string, number> = {
  english: 0, german: 1, french: 2, italian: 3, koreana: 4, spanish: 5, schinese: 6, tchinese: 7, russian: 8, thai: 9, japanese: 10,
  portuguese: 11, polish: 12, brazilian: 22, latam: 27,
};

function normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  const o = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) o[i] = v[i] / n;
  return o;
}
function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function persona(top: { id: number; score: number }[], avoided: { name: string }[]) {
  if (!top.length) return null;
  const has = (ids: number[]) => top.filter((t) => ids.includes(t.id)).reduce((a, t) => a + t.score, 0);
  const archetypes: { title: string; ids: number[]; text: string }[] = [
    { title: 'Chasseur de frissons', ids: [T.HORROR, T.PSY_HORROR, T.SURVIVAL_HORROR, T.THRILLER, T.LOVECRAFT, T.DARK], text: 'Vous cherchez la tension, le malaise et ce petit frisson qui reste après avoir éteint l’écran.' },
    { title: 'Dévoreur d’histoires', ids: [T.STORY_RICH, T.NARRATIVE, 3799, T.CHOICES, T.MULTIPLE_ENDINGS, T.DIALOGUE, T.INTERACTIVE_FICTION], text: 'Pour vous, un jeu est d’abord un récit : des personnages, des choix et une écriture qui marque.' },
    { title: 'Explorateur de mondes', ids: [T.EXPLORATION, T.OPEN_WORLD, T.ATMOSPHERIC, T.SANDBOX, T.METROIDVANIA], text: 'Vous aimez vous perdre, partir à l’aventure sans carte et découvrir ce qui se cache derrière la colline.' },
    { title: 'Stratège patient', ids: [T.STRATEGY, T.FOURX, T.GRAND_STRATEGY, 1741, 14139, T.MANAGEMENT, T.CITY_BUILDER, T.COLONY_SIM], text: 'Vous planifiez, optimisez et savourez la satisfaction d’un plan qui se déroule sans accroc.' },
    { title: 'Esprit d’énigme', ids: [T.PUZZLE, T.LOGIC, 5537, T.DETECTIVE, T.MYSTERY], text: 'Les casse-têtes vous appellent : rien ne vaut le déclic d’une solution trouvée seul.' },
    { title: 'Âme tenace', ids: [T.DIFFICULT, T.SOULSLIKE, T.UNFORGIVING, T.ROGUELIKE, T.ROGUELITE, T.PERMADEATH], text: 'L’échec ne vous fait pas peur : chaque défaite vous rapproche de la victoire.' },
    { title: 'Amateur de douceur', ids: [T.COZY, T.RELAXING, T.CUTE, T.WHOLESOME, T.FAMILY, T.LIFE_SIM], text: 'Vous jouez pour vous sentir bien : des mondes apaisants, bienveillants et réconfortants.' },
    { title: 'Curieux de l’étrange', ids: [T.EXPERIMENTAL, T.SURREAL, T.ABSTRACT, T.PSYCHEDELIC, T.PSYCHOLOGICAL, T.PHILOSOPHICAL], text: 'Vous êtes attiré par l’inclassable : les jeux qui surprennent, dérangent ou font réfléchir.' },
    { title: 'Joueur social', ids: [T.MULTI, T.COOP, T.ONLINE_COOP, T.PVP, T.LOCAL_COOP, T.PARTY_GAME, T.COMPETITIVE], text: 'Le jeu se vit à plusieurs : coopération, rivalité et fous rires entre amis.' },
    { title: 'Bâtisseur', ids: [T.BUILDING, T.CRAFTING, T.AUTOMATION, T.BASE_BUILDING, T.CITY_BUILDER, T.SANDBOX], text: 'Vous aimez créer, construire et voir naître quelque chose de vos mains.' },
    { title: 'Adrénaline pure', ids: [T.ACTION, T.FPS, T.FAST, T.ACTION_ROGUELIKE, 1774, 4158], text: 'Réflexes, rythme et action : vous aimez quand ça va vite et que ça répond au doigt et à l’œil.' },
    { title: 'Cœur sensible', ids: [T.EMOTIONAL, T.BEAUTIFUL, T.GREAT_OST], text: 'Vous cherchez l’émotion : la beauté, la musique et les moments qui serrent la gorge.' },
    { title: 'Aventurier rôliste', ids: [T.RPG, 4231, 4434, 4474, 10695, T.DARK_FANTASY], text: 'Vous aimez faire grandir un héros, explorer un univers riche et vivre une épopée.' },
  ];
  let best = archetypes[0];
  let bestS = -1;
  for (const a of archetypes) {
    const s = has(a.ids);
    if (s > bestS) {
      bestS = s;
      best = a;
    }
  }
  const avoid = avoided.slice(0, 2).map((a) => a.name.toLowerCase());
  return { title: best.title, text: best.text + (avoid.length ? ` Vous fuyez plutôt : ${avoid.join(' et ')}.` : '') };
}

/** Deux titres normalisés appartiennent-ils à la même série (suite, réédition, épisode) ? */
export function sameSeries(a: string, b: string): boolean {
  if (!a || !b || a === b) return !!a && a === b;
  if ((b.startsWith(a + ' ') && a.length >= 5) || (a.startsWith(b + ' ') && b.length >= 5)) return true;
  const wa = a.split(' ');
  const wb = b.split(' ');
  const k = Math.min(3, wa.length - 1, wb.length - 1);
  if (k < 2) return false;
  const pa = wa.slice(0, k).join(' ');
  return pa.length >= 10 && pa === wb.slice(0, k).join(' ');
}
