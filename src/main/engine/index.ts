// Index en mémoire du catalogue : structures compactes (tableaux typés) pour
// filtrer, classer et comparer ~200 000 jeux en quelques millisecondes.
import fs from 'node:fs';
import type Database from 'better-sqlite3';
import { parseTags } from '../db/catalog';
import { DIMENSIONS, dimensionOf, T, type DimensionKey } from '../../shared/taxonomy';
import { CONCEPTS } from '../../shared/concepts';
import { EMB_DIM } from './embedder';

export const CONCEPT_IDS = CONCEPTS.map((c) => c.id);
export const CONCEPT_INDEX = new Map(CONCEPT_IDS.map((c, i) => [c, i]));

// bits de stores
export const ST = { steam: 1, gog: 2, gamepass: 4, epic: 8, itch: 16, msstore: 32, ubisoft: 64, bnet: 128, humble: 256 } as const;
// bits de modes
export const MODE = { solo: 1, coop: 2, multi: 4, local: 8 } as const;

/** Copie de l'index sur disque : à changer dès que la structure de l'index ou son calcul change. */
const SNAP_MAGIC = 'ATLASIDX';
const SNAP_VERSION = 1;
const SNAP_ARRAYS = [
  'ids', 'year', 'releaseTs', 'upcoming', 'revCount', 'revPct', 'price', 'discount', 'free', 'adult', 'controller', 'deck', 'stores',
  'modes', 'langMask', 'langAudio', 'playtime', 'indie', 'franchise', 'dev', 'quality', 'confidence', 'popularity', 'hasDesc',
  'tagOff', 'tagId', 'tagW', 'tagVecW', 'tagNorm', 'concepts', 'enriched', 'emb', 'embScale', 'hasEmb',
] as const;
const TYPED: Record<string, any> = { Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array };

export class CatalogIndex {
  n = 0;
  ids!: Int32Array;
  pos = new Map<number, number>();
  names: string[] = [];
  norms: string[] = [];
  year!: Int16Array;
  releaseTs!: Float64Array;
  upcoming!: Uint8Array;
  revCount!: Int32Array;
  revPct!: Int8Array; // -1 = inconnu
  price!: Int32Array; // -1 = inconnu
  discount!: Uint8Array;
  free!: Uint8Array;
  adult!: Uint8Array;
  controller!: Uint8Array;
  deck!: Uint8Array;
  stores!: Uint16Array;
  modes!: Uint8Array;
  langMask!: Uint32Array;
  langAudio!: Uint32Array;
  playtime!: Int32Array; // minutes, 0 = inconnu
  indie!: Uint8Array;
  franchise!: Int32Array;
  dev!: Int32Array;
  quality!: Float32Array; // 0..1 (note bayésienne)
  confidence!: Float32Array; // 0..1
  popularity!: Float32Array; // 0..1
  hasDesc!: Uint8Array;
  // tags (format CSR)
  tagOff!: Int32Array;
  tagId!: Int32Array;
  tagW!: Float32Array; // poids relatif 0..1 dans le jeu
  tagVecW!: Float32Array; // poids pour la similarité (relatif × idf × dimension)
  tagNorm!: Float32Array;
  postings = new Map<number, Int32Array>();
  /** poids normalisé (tagVecW / tagNorm) de chaque entrée des listes inversées : évite de le rechercher à chaque requête */
  postingW = new Map<number, Float32Array>();
  tagCount = new Map<number, number>();
  idf = new Map<number, number>();
  tagNames = new Map<number, string>();
  tagNamesEn = new Map<number, string>();
  // concepts
  concepts!: Float32Array; // n × C
  enriched!: Uint8Array;
  // embeddings
  emb: Int8Array | null = null;
  embScale!: Float32Array;
  hasEmb!: Uint8Array;
  embCount = 0;
  franchiseNames: string[] = [];
  devNames: string[] = [];
  loadedAt = 0;

  load(db: Database.Database, hideAdult = true) {
    const t0 = Date.now();
    for (const t of db.prepare(`SELECT id, name_fr, name_en FROM tags`).all() as any[]) {
      this.tagNames.set(t.id, t.name_fr);
      this.tagNamesEn.set(t.id, t.name_en);
    }
    const where = `WHERE software = 0 ${hideAdult ? 'AND adult = 0' : ''}`;
    let n = (db.prepare(`SELECT COUNT(*) c FROM games ${where}`).get() as { c: number }).c;
    const rowsIter = db
      .prepare(`SELECT id, name, norm, release_ts, coming_soon, rev_count, rev_pct, price, discount, is_free, adult, controller, deck,
        sources, gamepass, gog_id, epic_slug, itch_url, ms_id, ubisoft_id, bnet_id, humble_id, cats, langs, playtime_median, tags,
        franchise, devs, pubs, gog_rating, gog_reviews, concepts, concepts_at, short_desc IS NOT NULL AS has_desc
        FROM games ${where}`);
    this.n = n;
    this.ids = new Int32Array(n);
    this.year = new Int16Array(n);
    this.releaseTs = new Float64Array(n);
    this.upcoming = new Uint8Array(n);
    this.revCount = new Int32Array(n);
    this.revPct = new Int8Array(n);
    this.price = new Int32Array(n);
    this.discount = new Uint8Array(n);
    this.free = new Uint8Array(n);
    this.adult = new Uint8Array(n);
    this.controller = new Uint8Array(n);
    this.deck = new Uint8Array(n);
    this.stores = new Uint16Array(n);
    this.modes = new Uint8Array(n);
    this.langMask = new Uint32Array(n);
    this.langAudio = new Uint32Array(n);
    this.playtime = new Int32Array(n);
    this.indie = new Uint8Array(n);
    this.franchise = new Int32Array(n).fill(-1);
    this.dev = new Int32Array(n).fill(-1);
    this.quality = new Float32Array(n);
    this.confidence = new Float32Array(n);
    this.popularity = new Float32Array(n);
    this.hasDesc = new Uint8Array(n);
    this.concepts = new Float32Array(n * CONCEPT_IDS.length);
    this.enriched = new Uint8Array(n);
    this.names = new Array(n);
    this.norms = new Array(n);
    const franchiseIdx = new Map<string, number>();
    const devIdx = new Map<string, number>();
    // lecture en flux : on ne garde jamais les 200 000 lignes en mémoire, et les tags vont directement
    // dans des tableaux plats (au lieu d'un objet par tag)
    this.tagOff = new Int32Array(n + 1);
    const tmpTagId: number[] = [];
    const tmpTagW: number[] = [];
    const now = Date.now() / 1000;
    const publisherCounts = new Map<string, number>();
    for (const r of db.prepare(`SELECT pubs FROM games ${where}`).iterate() as Iterable<{ pubs: string | null }>) {
      try {
        for (const p of JSON.parse(r.pubs ?? '[]') as string[]) publisherCounts.set(p, (publisherCounts.get(p) ?? 0) + 1);
      } catch {
        /* ignore */
      }
    }
    let i = -1;
    for (const r of rowsIter.iterate() as Iterable<any>) {
      if (++i >= n) break;
      this.ids[i] = r.id;
      this.pos.set(r.id, i);
      this.names[i] = r.name;
      this.norms[i] = r.norm ?? '';
      if (r.release_ts > now + 15 * 365 * 86400) r.release_ts = null;
      this.releaseTs[i] = r.release_ts ?? 0;
      this.year[i] = r.release_ts ? new Date(r.release_ts * 1000).getUTCFullYear() : 0;
      this.upcoming[i] = r.coming_soon || (r.release_ts && r.release_ts > now) ? 1 : 0;
      let rc = r.rev_count ?? 0;
      let rp = r.rev_pct ?? -1;
      if (!rc && r.gog_reviews) {
        rc = r.gog_reviews;
        rp = r.gog_rating != null ? Math.round(r.gog_rating * 2) : -1;
      }
      this.revCount[i] = rc;
      this.revPct[i] = rp;
      this.price[i] = r.price ?? (r.is_free ? 0 : -1);
      this.discount[i] = r.discount ?? 0;
      this.free[i] = r.is_free ? 1 : 0;
      this.adult[i] = r.adult ? 1 : 0;
      this.controller[i] = r.controller ?? 0;
      this.deck[i] = r.deck ?? 0;
      this.playtime[i] = r.playtime_median ?? 0;
      this.hasDesc[i] = r.has_desc ? 1 : 0;
      let st = 0;
      if (r.sources & 1) st |= ST.steam;
      if (r.gog_id) st |= ST.gog;
      if (r.gamepass) st |= ST.gamepass;
      if (r.epic_slug) st |= ST.epic;
      if (r.itch_url) st |= ST.itch;
      if (r.ms_id) st |= ST.msstore;
      if (r.ubisoft_id) st |= ST.ubisoft;
      if (r.bnet_id) st |= ST.bnet;
      if (r.humble_id) st |= ST.humble;
      this.stores[i] = st;
      // modes
      let md = 0;
      try {
        const c = r.cats ? JSON.parse(r.cats) : null;
        const p: number[] = c?.p ?? [];
        if (p.includes(2)) md |= MODE.solo;
        if (p.some((x) => [9, 38, 39, 48].includes(x))) md |= MODE.coop;
        if (p.some((x) => [1, 36, 37, 47, 49, 27].includes(x))) md |= MODE.multi;
        if (p.some((x) => [24, 37, 39].includes(x))) md |= MODE.local;
      } catch {
        /* ignore */
      }
      // langues
      if (r.langs) {
        let m = 0;
        let a = 0;
        for (const part of String(r.langs).split(',')) {
          const [l, f] = part.split(':').map(Number);
          if (l >= 0 && l < 32) {
            m |= 1 << l;
            if (f & 2) a |= 1 << l;
          }
        }
        this.langMask[i] = m >>> 0;
        this.langAudio[i] = a >>> 0;
      }
      if (r.franchise) {
        let f = franchiseIdx.get(r.franchise);
        if (f === undefined) {
          f = this.franchiseNames.length;
          this.franchiseNames.push(r.franchise);
          franchiseIdx.set(r.franchise, f);
        }
        this.franchise[i] = f;
      }
      let devName = '';
      try {
        devName = (JSON.parse(r.devs ?? '[]') as string[])[0] ?? '';
      } catch {
        /* ignore */
      }
      if (devName) {
        let d = devIdx.get(devName);
        if (d === undefined) {
          d = this.devNames.length;
          this.devNames.push(devName);
          devIdx.set(devName, d);
        }
        this.dev[i] = d;
      }
      const tl = parseTags(r.tags);
      this.tagOff[i] = tmpTagId.length;
      const maxW = tl.reduce((a, t) => Math.max(a, t.w), 1);
      tl.forEach((t, rank) => {
        tmpTagId.push(t.id);
        // poids relatif, adouci par le rang (le 1er tag compte plus que le 20e)
        tmpTagW.push(Math.max(0.15, (t.w / maxW) * 0.75 + 0.25 * (1 - rank / 20)));
        this.tagCount.set(t.id, (this.tagCount.get(t.id) ?? 0) + 1);
      });
      const tagSet = new Set(tl.map((t) => t.id));
      if (!md) {
        if (tagSet.has(T.SINGLE)) md |= MODE.solo;
        if (tagSet.has(T.COOP) || tagSet.has(T.ONLINE_COOP) || tagSet.has(T.LOCAL_COOP)) md |= MODE.coop;
        if (tagSet.has(T.MULTI) || tagSet.has(T.PVP) || tagSet.has(T.MMO)) md |= MODE.multi;
        if (tagSet.has(T.LOCAL_COOP) || tagSet.has(T.LOCAL_MULTI) || tagSet.has(T.SPLIT_SCREEN)) md |= MODE.local;
      }
      this.modes[i] = md;
      // indépendant : tag Indé, ou éditeur peu prolifique sans tag AAA
      let pubCount = 0;
      try {
        pubCount = Math.max(0, ...(JSON.parse(r.pubs ?? '[]') as string[]).map((p) => publisherCounts.get(p) ?? 0));
      } catch {
        /* ignore */
      }
      this.indie[i] = tagSet.has(T.INDIE) || r.itch_url && !(r.sources & 1) ? 1 : pubCount > 25 ? 2 : 0; // 1 indé, 2 gros éditeur
      // qualité
      const pct = rp >= 0 ? rp / 100 : 0.7;
      const m = 30;
      this.quality[i] = rc > 0 ? (pct * rc + 0.72 * m) / (rc + m) : 0.6;
      this.confidence[i] = 1 - Math.exp(-rc / 80);
      this.popularity[i] = Math.min(1, Math.log10(rc + 1) / 6);
      // concepts
      if (r.concepts_at) this.enriched[i] = 1;
      if (r.concepts) {
        try {
          const c = JSON.parse(r.concepts) as Record<string, number>;
          for (const [k, v] of Object.entries(c)) {
            const ci = CONCEPT_INDEX.get(k);
            if (ci !== undefined) this.concepts[i * CONCEPT_IDS.length + ci] = v;
          }
        } catch {
          /* ignore */
        }
      }
    }
    // une ligne a pu disparaître entre le comptage et la lecture (synchro en cours)
    if (i + 1 < n) {
      n = i + 1;
      this.n = n;
    }
    // CSR des tags + idf
    this.tagId = Int32Array.from(tmpTagId);
    this.tagW = Float32Array.from(tmpTagW);
    tmpTagId.length = 0;
    tmpTagW.length = 0;
    this.tagVecW = new Float32Array(this.tagId.length);
    this.tagNorm = new Float32Array(n);
    this.tagOff[n] = this.tagId.length;
    for (const [tag, cnt] of this.tagCount) this.idf.set(tag, Math.log(1 + n / (cnt + 5)));
    // vecteurs pondérés
    const postingsTmp = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      let norm = 0;
      for (let j = this.tagOff[i]; j < this.tagOff[i + 1]; j++) {
        const tag = this.tagId[j];
        const v = this.tagW[j] * (this.idf.get(tag) ?? 1) * DIMENSIONS[dimensionOf(tag)].weight;
        this.tagVecW[j] = v;
        norm += v * v;
        let p = postingsTmp.get(tag);
        if (!p) postingsTmp.set(tag, (p = []));
        p.push(i, j);
      }
      this.tagNorm[i] = Math.sqrt(norm) || 1;
    }
    // plancher de norme : une fiche avec 3 tags ne doit pas obtenir une similarité parfaite
    // simplement parce qu'elle est peu décrite
    const norms: number[] = [];
    for (let i = 0; i < n; i += 7) if (this.tagOff[i + 1] > this.tagOff[i]) norms.push(this.tagNorm[i]);
    norms.sort((a, b) => a - b);
    const floor = (norms[Math.floor(norms.length * 0.5)] ?? 1) * 0.85;
    for (let i = 0; i < n; i++) if (this.tagNorm[i] < floor) this.tagNorm[i] = floor;
    for (const [tag, list] of postingsTmp) {
      const ids = new Int32Array(list.length / 2);
      const w = new Float32Array(list.length / 2);
      for (let k = 0; k < ids.length; k++) {
        const i = list[2 * k];
        ids[k] = i;
        w[k] = this.tagVecW[list[2 * k + 1]] / this.tagNorm[i];
      }
      this.postings.set(tag, ids);
      this.postingW.set(tag, w);
    }
    this.loadEmbeddings(db);
    this.loadedAt = Date.now();
    return Date.now() - t0;
  }

  /** Charge les embeddings ; en mode incrémental, seulement ceux des jeux qui n'en avaient pas encore. */
  loadEmbeddings(db: Database.Database, incremental = false) {
    const n = this.n;
    const full = !incremental || !this.emb || this.emb.length !== n * EMB_DIM;
    if (full) {
      this.emb = new Int8Array(n * EMB_DIM);
      this.embScale = new Float32Array(n);
      this.hasEmb = new Uint8Array(n);
      this.embCount = 0;
    }
    const emb = this.emb!;
    const put = (id: number, scale: number, v: Buffer) => {
      const i = this.pos.get(id);
      if (i === undefined || !v || v.length !== EMB_DIM) return;
      emb.set(new Int8Array(v.buffer, v.byteOffset, EMB_DIM), i * EMB_DIM);
      this.embScale[i] = scale;
      if (!this.hasEmb[i]) this.embCount++;
      this.hasEmb[i] = 1;
    };
    if (full) {
      for (const r of db.prepare(`SELECT id, scale, v FROM emb`).iterate() as Iterable<{ id: number; scale: number; v: Buffer }>) put(r.id, r.scale, r.v);
      return;
    }
    // la liste des identifiants seule est très rapide à lire ; on ne va chercher que les vecteurs nouveaux
    const one = db.prepare(`SELECT scale, v FROM emb WHERE id = ?`);
    for (const id of db.prepare(`SELECT id FROM emb`).pluck().iterate() as Iterable<number>) {
      const i = this.pos.get(id);
      if (i === undefined || this.hasEmb[i]) continue;
      const r = one.get(id) as { scale: number; v: Buffer } | undefined;
      if (r) put(id, r.scale, r.v);
    }
  }


  reloadConcepts(db: Database.Database) {
    const C = CONCEPT_IDS.length;
    for (const r of db.prepare(`SELECT id, concepts FROM games WHERE concepts_at IS NOT NULL`).iterate() as Iterable<any>) {
      const i = this.pos.get(r.id);
      if (i === undefined) continue;
      this.enriched[i] = 1;
      this.concepts.fill(0, i * C, (i + 1) * C);
      try {
        for (const [k, v] of Object.entries(JSON.parse(r.concepts ?? '{}') as Record<string, number>)) {
          const ci = CONCEPT_INDEX.get(k);
          if (ci !== undefined) this.concepts[i * C + ci] = v;
        }
      } catch {
        /* ignore */
      }
    }
  }

  tagsOf(i: number): { id: number; w: number; v: number }[] {
    const out = [];
    for (let j = this.tagOff[i]; j < this.tagOff[i + 1]; j++) out.push({ id: this.tagId[j], w: this.tagW[j], v: this.tagVecW[j] });
    return out;
  }
  hasTag(i: number, tag: number): number {
    for (let j = this.tagOff[i]; j < this.tagOff[i + 1]; j++) if (this.tagId[j] === tag) return this.tagW[j];
    return 0;
  }
  conceptOf(i: number, c: number): number {
    return this.concepts[i * CONCEPT_IDS.length + c];
  }

  /** Similarité cosinus des embeddings (int8 quantifiés). */
  embSim(i: number, q: Float32Array): number {
    if (!this.emb || !this.hasEmb[i]) return NaN;
    const off = i * EMB_DIM;
    let s = 0;
    const e = this.emb;
    for (let d = 0; d < EMB_DIM; d++) s += e[off + d] * q[d];
    return s * this.embScale[i];
  }
  embVec(i: number): Float32Array | null {
    if (!this.emb || !this.hasEmb[i]) return null;
    const v = new Float32Array(EMB_DIM);
    const off = i * EMB_DIM;
    const sc = this.embScale[i];
    for (let d = 0; d < EMB_DIM; d++) v[d] = this.emb[off + d] * sc;
    return v;
  }

  /* ------------------------------------------------ copie sur disque -- */
  // Construire l'index depuis SQLite prend plusieurs secondes (lecture de ~200 000 fiches). Au démarrage,
  // Atlas relit plutôt une copie binaire de l'index déjà construit : les tableaux typés pointent directement
  // dans le fichier lu, sans conversion. La copie est refaite en arrière-plan après chaque synchronisation.

  /** Écrit l'index dans `file` (fichier temporaire puis renommage : jamais de copie à moitié écrite). */
  saveSnapshot(file: string, hideAdult: boolean) {
    const arrays: [string, ArrayBufferView][] = SNAP_ARRAYS.map((k) => [k, (this as any)[k] as ArrayBufferView]).filter(([, a]) => !!a) as [string, ArrayBufferView][];
    // listes inversées : concaténées (tag, début, identifiants, poids)
    const tags = [...this.postings.keys()];
    const postOff = new Int32Array(tags.length + 1);
    let total = 0;
    tags.forEach((t, k) => {
      postOff[k] = total;
      total += this.postings.get(t)!.length;
    });
    postOff[tags.length] = total;
    const postIds = new Int32Array(total);
    const postW = new Float32Array(total);
    tags.forEach((t, k) => {
      postIds.set(this.postings.get(t)!, postOff[k]);
      postW.set(this.postingW.get(t)!, postOff[k]);
    });
    arrays.push(['postTags', Int32Array.from(tags)], ['postOff', postOff], ['postIds', postIds], ['postW', postW]);
    const meta = Buffer.from(
      JSON.stringify({
        names: this.names, norms: this.norms, franchiseNames: this.franchiseNames, devNames: this.devNames,
        tagCount: [...this.tagCount], idf: [...this.idf], tagNames: [...this.tagNames], tagNamesEn: [...this.tagNamesEn],
      }),
    );
    const align = (x: number) => (x + 7) & ~7;
    const sections: Record<string, [string, number, number]> = {};
    let off = 0;
    for (const [k, a] of arrays) {
      sections[k] = [a.constructor.name, off, a.byteLength];
      off = align(off + a.byteLength);
    }
    const header = Buffer.from(
      JSON.stringify({ v: SNAP_VERSION, hideAdult, n: this.n, embCount: this.embCount, loadedAt: this.loadedAt, metaLen: meta.length, sections }),
    );
    const start = align(16 + header.length);
    const dataStart = align(start + meta.length);
    const out = Buffer.alloc(dataStart + off);
    out.write(SNAP_MAGIC, 0, 'latin1');
    out.writeUInt32LE(header.length, 8);
    header.copy(out, 16);
    meta.copy(out, start);
    for (const [k, a] of arrays) Buffer.from(a.buffer, a.byteOffset, a.byteLength).copy(out, dataStart + sections[k][1]);
    const tmp = `${file}.${process.pid}-${Date.now()}.tmp`;
    fs.writeFileSync(tmp, out);
    // Windows refuse parfois de remplacer un fichier qu'un autre fil vient d'ouvrir : on réessaie
    for (let tries = 0; ; tries++) {
      try {
        fs.renameSync(tmp, file);
        return out.length;
      } catch (e) {
        if (tries >= 5) {
          fs.rmSync(tmp, { force: true });
          throw e;
        }
        const until = Date.now() + 200;
        while (Date.now() < until) {
          /* attente courte */
        }
      }
    }
  }

  /** Relit une copie écrite par saveSnapshot ; null si elle manque, date d'une autre version ou ne correspond pas aux réglages. */
  static fromSnapshot(file: string, hideAdult: boolean): CatalogIndex | null {
    let buf: Buffer;
    try {
      buf = fs.readFileSync(file);
    } catch {
      return null;
    }
    try {
      if (buf.length < 16 || buf.toString('latin1', 0, 8) !== SNAP_MAGIC) return null;
      const hLen = buf.readUInt32LE(8);
      const h = JSON.parse(buf.toString('utf8', 16, 16 + hLen));
      if (h.v !== SNAP_VERSION || h.hideAdult !== hideAdult || !(h.n > 0)) return null;
      const align = (x: number) => (x + 7) & ~7;
      const start = align(16 + hLen);
      const meta = JSON.parse(buf.toString('utf8', start, start + h.metaLen));
      const dataStart = align(start + h.metaLen);
      // un gros fichier lu d'un bloc a son propre ArrayBuffer ; par sécurité on recopie s'il est décalé
      const base = (buf.byteOffset + dataStart) % 8 === 0 ? buf : Buffer.from(buf);
      const view = (k: string) => {
        const s = h.sections[k] as [string, number, number] | undefined;
        if (!s) return null;
        const Ctor = TYPED[s[0]];
        if (!Ctor) throw new Error(`type inconnu ${s[0]}`);
        return new Ctor(base.buffer, base.byteOffset + dataStart + s[1], s[2] / Ctor.BYTES_PER_ELEMENT);
      };
      const x = new CatalogIndex();
      for (const k of SNAP_ARRAYS) {
        const a = view(k);
        if (a) (x as any)[k] = a;
        else if (k !== 'emb') throw new Error(`section manquante ${k}`);
      }
      x.n = h.n;
      x.embCount = h.embCount;
      x.loadedAt = h.loadedAt;
      x.names = meta.names;
      x.norms = meta.norms;
      x.franchiseNames = meta.franchiseNames;
      x.devNames = meta.devNames;
      x.tagCount = new Map(meta.tagCount);
      x.idf = new Map(meta.idf);
      x.tagNames = new Map(meta.tagNames);
      x.tagNamesEn = new Map(meta.tagNamesEn);
      for (let i = 0; i < x.n; i++) x.pos.set(x.ids[i], i);
      const postTags = view('postTags') as Int32Array;
      const postOff = view('postOff') as Int32Array;
      const postIds = view('postIds') as Int32Array;
      const postW = view('postW') as Float32Array;
      for (let k = 0; k < postTags.length; k++) {
        x.postings.set(postTags[k], postIds.subarray(postOff[k], postOff[k + 1]));
        x.postingW.set(postTags[k], postW.subarray(postOff[k], postOff[k + 1]));
      }
      if (x.ids.length !== x.n || x.tagOff.length !== x.n + 1) return null;
      return x;
    } catch (e) {
      console.error('[moteur] copie de l’index illisible :', e instanceof Error ? e.message : e);
      return null;
    }
  }

  dimOf(tag: number): DimensionKey {
    return dimensionOf(tag);
  }
  tagName(tag: number): string {
    return this.tagNames.get(tag) ?? this.tagNamesEn.get(tag) ?? `#${tag}`;
  }
}
