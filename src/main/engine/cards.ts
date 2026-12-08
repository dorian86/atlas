import type { Engine } from './engine';
import type { GameCard, GameImages, TagRef } from '../../shared/types';
import { parseTags } from '../db/catalog';
import { STEAM_CDN } from '../sources/steam';
import { dimensionOf } from '../../shared/taxonomy';
import { ST } from './index';

export function imagesFrom(assetsJson: string | null | undefined, steamAppid?: number | null): GameImages {
  const img: GameImages = {};
  if (assetsJson) {
    try {
      const a = JSON.parse(assetsJson);
      if (a.f) {
        const u = (f?: string) => (f ? STEAM_CDN + String(a.f).replace('${FILENAME}', f) : undefined);
        img.capsule = u(a.c);
        img.header = u(a.h);
        img.portrait = u(a.p);
        img.hero = u(a.hero);
      } else if (a.u) {
        img.capsule = a.u.c ?? undefined;
        img.header = a.u.h ?? undefined;
        img.portrait = a.u.p ?? undefined;
        img.hero = a.u.hero ?? undefined;
        img.logo = a.u.logo ?? undefined;
      }
    } catch {
      /* ignore */
    }
  }
  if (steamAppid && !img.header) img.header = `${STEAM_CDN}steam/apps/${steamAppid}/header.jpg`;
  if (!img.capsule) img.capsule = img.header ?? img.hero ?? img.portrait;
  if (!img.hero) img.hero = img.capsule ?? img.header;
  return img;
}

const STORE_NAMES: [number, string][] = [
  [ST.steam, 'steam'], [ST.gog, 'gog'], [ST.gamepass, 'gamepass'], [ST.epic, 'epic'], [ST.itch, 'itch'], [ST.msstore, 'msstore'],
  [ST.ubisoft, 'ubisoft'], [ST.bnet, 'battlenet'], [ST.humble, 'humble'],
];

export function cardsFor(engine: Engine, positions: number[], extra?: Map<number, Partial<GameCard>>): GameCard[] {
  if (!positions.length) return [];
  const x = engine.idx;
  const ids = positions.map((p) => x.ids[p]);
  const rows = engine.db
    .prepare(`SELECT id, steam_appid, name, assets, release_ts, release_text, coming_soon, short_desc, devs, tags, price, price_initial,
      discount, is_free, rev_count, rev_pct, playtime_median, deck, controller FROM games WHERE id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(ids)) as any[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: GameCard[] = [];
  positions.forEach((p, k) => {
    const r = byId.get(ids[k]);
    if (!r) return;
    const tags: TagRef[] = parseTags(r.tags)
      .filter((t) => !['meta', 'adulte'].includes(dimensionOf(t.id)) || t.id === 492)
      .slice(0, 6)
      .map((t) => ({ id: t.id, name: x.tagName(t.id), dim: dimensionOf(t.id) }));
    let devs: string[] = [];
    try {
      devs = JSON.parse(r.devs ?? '[]');
    } catch {
      /* ignore */
    }
    const stores: string[] = [];
    for (const [bit, name] of STORE_NAMES) if (x.stores[p] & bit) stores.push(name);
    out.push({
      id: r.id,
      name: r.name,
      img: imagesFrom(r.assets, r.steam_appid),
      releaseTs: r.release_ts ?? null,
      releaseText: r.release_text ?? null,
      comingSoon: !!x.upcoming[p],
      reviewPct: x.revPct[p] >= 0 ? x.revPct[p] : null,
      reviewCount: x.revCount[p],
      priceCents: r.is_free ? 0 : (r.price ?? null),
      initialPriceCents: r.price_initial ?? null,
      discountPct: r.discount ?? 0,
      isFree: !!r.is_free,
      developers: devs,
      tags,
      shortDesc: r.short_desc ?? undefined,
      stores,
      playtimeMedian: r.playtime_median ?? null,
      deck: r.deck ?? 0,
      controller: r.controller ?? 0,
      ...(extra?.get(p) ?? {}),
    });
  });
  return out;
}
