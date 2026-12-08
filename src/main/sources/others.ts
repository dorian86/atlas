// Sources complémentaires : GOG, PC Game Pass / Microsoft Store, Wikidata
// (identifiants croisés entre boutiques), SteamSpy (temps de jeu), CheapShark
// (prix chez les revendeurs officiels), Epic (jeux offerts), itch.io.
import { fetchJson, fetchText } from '../net/http';
import { normalizeTitle } from '../db/catalog';

/* ----------------------------------------------------------------- GOG -- */

export async function gogCatalogPage(page: number): Promise<{ pages: number; products: any[] }> {
  const url = `https://catalog.gog.com/v1/catalog?limit=100&page=${page}&order=desc:score&productType=in:game&locale=fr-FR&countryCode=FR&currencyCode=EUR`;
  const j = await fetchJson(url, { timeoutMs: 40000 });
  return { pages: j?.pages ?? 0, products: j?.products ?? [] };
}

export function gogToRow(p: any) {
  const rel = p.releaseDate ? Date.parse(String(p.releaseDate).replace(/\./g, '-')) : NaN;
  const price = p.price?.finalMoney?.amount != null ? Math.round(parseFloat(p.price.finalMoney.amount) * 100) : null;
  const base = p.price?.baseMoney?.amount != null ? Math.round(parseFloat(p.price.baseMoney.amount) * 100) : null;
  return {
    gog_id: String(p.id),
    gog_slug: p.slug as string,
    name: String(p.title ?? '').trim(),
    norm: normalizeTitle(String(p.title ?? '')),
    release_ts: Number.isFinite(rel) ? Math.round(rel / 1000) : null,
    devs: JSON.stringify(p.developers ?? []),
    pubs: JSON.stringify(p.publishers ?? []),
    price,
    price_initial: base,
    discount: base && price != null && base > 0 ? Math.round((1 - price / base) * 100) : 0,
    is_free: price === 0 ? 1 : 0,
    gog_rating: typeof p.reviewsRating === 'number' ? p.reviewsRating : null, // 0..50
    gog_reviews: p.reviewsCount ?? null,
    tagNames: [...(p.genres ?? []), ...(p.tags ?? [])].map((t: any) => String(t.slug ?? t.name)),
    features: (p.features ?? []).map((f: any) => String(f.slug)),
    cover: p.coverVertical as string | undefined,
    banner: (p.galaxyBackgroundImage || p.coverHorizontal) as string | undefined,
    logo: p.logo as string | undefined,
    screenshots: ((p.screenshots ?? []) as string[]).slice(0, 8),
    storeLink: p.storeLink as string,
  };
}

/** Correspondance slugs GOG → tags Steam (pour les jeux absents de Steam). */
export const GOG_TAG_TO_STEAM: Record<string, number> = {
  action: 19, adventure: 21, rpg: 122, strategy: 9, simulation: 599, puzzle: 1664, racing: 699, sports: 701, shooter: 1774,
  platformer: 1625, horror: 1667, 'point-and-click': 1698, 'turn-based': 1677, 'real-time': 4161, rts: 1676, fps: 1663,
  'open-world': 1695, survival: 1662, 'roguelike': 1716, 'roguelite': 3959, 'metroidvania': 1628, 'visual-novel': 3799,
  'story-rich': 1742, atmospheric: 4166, 'pixel-graphics': 3964, 'two-dimensional': 3871, 'three-dimensional': 4191, indie: 492,
  'sci-fi': 3942, fantasy: 1684, 'dark-fantasy': 4604, exploration: 3834, stealth: 1687, 'fighting': 1743, 'hack-and-slash': 1646,
  'tactical': 1708, 'city-builder': 4328, 'management': 12472, 'card-game': 1666, 'deckbuilding': 32322, 'detective': 5613,
  'mystery': 5716, 'psychological-horror': 1721, 'survival-horror': 3978, 'comedy': 1719, 'funny': 4136, 'classic': 1693,
  'retro': 4004, 'difficult': 4026, 'relaxing': 1654, 'cozy': 97376, 'crafting': 1702, 'sandbox': 3810, 'isometric': 5851,
  'first-person': 3839, 'third-person': 1697, 'singleplayer': 4182, 'single': 4182, 'multiplayer': 3859, 'co-op': 1685, 'coop': 1685,
  'local-co-op': 3841, 'online-co-op': 3843, 'choices-matter': 6426, 'multiple-endings': 6971, 'great-soundtrack': 1756,
  'female-protagonist': 7208, 'emotional': 5608, 'dark': 4342, 'beautiful': 5411, 'turn-based-strategy': 1741, 'grand-strategy': 4364,
  '4x': 1670, 'wargame': 4684, 'party-based-rpg': 10695, 'crpg': 4474, 'jrpg': 4434, 'action-rpg': 4231, 'immersive-sim': 9204,
  'walking-simulator': 5900, 'narrative': 7702, 'lovecraftian': 7432, 'cyberpunk': 4115, 'post-apocalyptic': 3835, 'medieval': 4172,
  'historical': 3987, 'space': 1755, 'zombies': 1659, 'anime': 4085, 'cute': 4726, 'hand-drawn': 6815, 'surreal': 1710,
  'controller_support': 7481, 'souls-like': 29482, 'stylized': 4252, 'colorful': 4305, 'minimalist': 4094, 'short': 4234,
};

/* -------------------------------------------------------- PC Game Pass -- */

export async function gamePassPcIds(): Promise<string[]> {
  const j = await fetchJson(
    'https://catalog.gamepass.com/sigls/v2?id=fdd9e2a7-0fee-49f6-ad69-4354098401ff&language=fr-fr&market=FR',
  );
  return (j as any[]).filter((x) => x.id).map((x) => String(x.id));
}

export async function msProducts(ids: string[]): Promise<any[]> {
  const url = `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(',')}&market=FR&languages=fr-fr,en-us`;
  const j = await fetchJson(url, { timeoutMs: 40000 });
  return j?.Products ?? [];
}

export function msToRow(p: any) {
  const l = p.LocalizedProperties?.[0] ?? {};
  const img = (purpose: string) => {
    const i = (l.Images ?? []).find((x: any) => x.ImagePurpose === purpose);
    return i ? (String(i.Uri).startsWith('//') ? 'https:' + i.Uri : i.Uri) : undefined;
  };
  const shots = (l.Images ?? [])
    .filter((x: any) => x.ImagePurpose === 'Screenshot')
    .slice(0, 10)
    .map((x: any) => (String(x.Uri).startsWith('//') ? 'https:' + x.Uri : x.Uri));
  const mp = p.MarketProperties?.[0] ?? {};
  let rel = mp.OriginalReleaseDate ? Date.parse(mp.OriginalReleaseDate) : NaN;
  // date future sur un jeu déjà jouable : valeur de remplissage côté Microsoft
  if (rel > Date.now()) rel = NaN;
  const en = (p.LocalizedProperties ?? []).find((x: any) => /^en/i.test(String(x.Language ?? '')));
  const attrs: string[] = (p.Properties?.Attributes ?? []).map((a: any) => String(a.Name));
  const cats: string[] = [p.Properties?.Category, ...(p.Properties?.Categories ?? [])].filter(Boolean).map(String);
  const usage = mp.UsageData?.find((u: any) => u.AggregateTimeSpan === 'AllTime');
  return {
    ms_id: String(p.ProductId),
    name: String(l.ProductTitle ?? '').trim(),
    norm: normalizeTitle(String(l.ProductTitle ?? '')),
    altNorm: en?.ProductTitle ? normalizeTitle(String(en.ProductTitle)) : null,
    short_desc: (l.ShortDescription || String(l.ProductDescription ?? '').slice(0, 400)) as string,
    description: String(l.ProductDescription ?? ''),
    devs: JSON.stringify(l.DeveloperName ? [l.DeveloperName] : []),
    pubs: JSON.stringify(l.PublisherName ? [l.PublisherName] : []),
    release_ts: Number.isFinite(rel) ? Math.round(rel / 1000) : null,
    attrs,
    cats,
    rating: usage ? { avg: usage.AverageRating as number, count: usage.RatingCount as number } : null,
    cover: img('Poster') || img('BoxArt'),
    banner: img('SuperHeroArt') || img('TitledHeroArt'),
    capsule: img('BrandedKeyArt') || img('TitledHeroArt') || img('BoxArt'),
    logo: img('Logo'),
    screenshots: shots,
    pcCompatible: attrs.length === 0 || attrs.some((a) => a === 'SinglePlayer' || a === 'XblOnlineMultiPlayer' || a === 'XblOnlineCoop') || true,
  };
}

export const MS_CATEGORY_TO_STEAM: Record<string, number> = {
  'Action et aventure': 4106, Action: 19, Aventure: 21, 'Jeux de rôle': 122, 'Jeu de rôle': 122, Stratégie: 9, Simulation: 599,
  Puzzle: 1664, 'Puzzle et trivia': 1664, Course: 699, 'Course et vol': 699, Sport: 701, Sports: 701, Tir: 1774, Plateforme: 1625,
  Plateformes: 1625, Combat: 1743, Familial: 5350, 'Jeux de cartes et de plateau': 1770, Musique: 1621, Classiques: 1693,
  'Multi-Player Online Battle Arena': 1718, Éducatif: 1036, Autres: 0,
  'Action & adventure': 4106, Adventure: 21, 'Role playing': 122, Strategy: 9, Shooter: 1774, Platformer: 1625, Racing: 699,
  Fighting: 1743, 'Puzzle & trivia': 1664, 'Card + board': 1770, Family: 5350, Classics: 1693,
};

/* ------------------------------------------------------------ Wikidata -- */

export const WD_PROPS: Record<string, string> = {
  steam: 'P1733',
  gog: 'P2725',
  gogProduct: 'P12727',
  epic: 'P6278',
  msstore: 'P5885',
  ubisoft: 'P8268',
  bnet: 'P13193',
  itch: 'P7294',
  humble: 'P4477',
  hltb: 'P2816',
  website: 'P856',
};

/** Retourne la liste [item Q-id, valeur] pour une propriété donnée. */
export async function wikidataProperty(prop: string): Promise<[string, string][]> {
  const q = `SELECT ?item ?v WHERE { ?item wdt:${prop} ?v . ?item wdt:P31/wdt:P279* wd:Q7889 . }`;
  const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(q)}`;
  const txt = await fetchText(url, { headers: { Accept: 'application/sparql-results+json' }, timeoutMs: 90000, retries: 2 });
  const j = JSON.parse(txt.replace(/[\x00-\x1f]/g, " "));
  return (j.results?.bindings ?? []).map((b: any) => [String(b.item.value).split('/').pop()!, String(b.v.value)]);
}

/** Version simple (sans filtre de type) pour les propriétés propres aux jeux. */
export async function wikidataPropertyFast(prop: string): Promise<[string, string][]> {
  const q = `SELECT ?item ?v WHERE { ?item wdt:${prop} ?v . }`;
  const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(q)}`;
  const txt = await fetchText(url, { headers: { Accept: 'application/sparql-results+json' }, timeoutMs: 90000, retries: 2 });
  const j = JSON.parse(txt.replace(/[\x00-\x1f]/g, " "));
  return (j.results?.bindings ?? []).map((b: any) => [String(b.item.value).split('/').pop()!, String(b.v.value)]);
}

/** Sites officiels des jeux ayant un identifiant Steam. */
export async function wikidataWebsites(): Promise<[string, string][]> {
  const q = `SELECT ?item ?v WHERE { ?item wdt:P1733 ?s . ?item wdt:P856 ?v . }`;
  const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(q)}`;
  const txt = await fetchText(url, { headers: { Accept: 'application/sparql-results+json' }, timeoutMs: 90000, retries: 2 });
  const j = JSON.parse(txt.replace(/[\x00-\x1f]/g, " "));
  return (j.results?.bindings ?? []).map((b: any) => [String(b.item.value).split('/').pop()!, String(b.v.value)]);
}

/* ------------------------------------------------------------ SteamSpy -- */

export async function steamSpyAllPage(page: number): Promise<Record<string, any>> {
  return fetchJson(`https://steamspy.com/api.php?request=all&page=${page}`, { timeoutMs: 60000, retries: 2 });
}

/* ---------------------------------------------------------- CheapShark -- */

let csStores: Record<string, string> | null = null;
export async function cheapSharkStores(): Promise<Record<string, string>> {
  if (csStores) return csStores;
  const list = await fetchJson<any[]>('https://www.cheapshark.com/api/1.0/stores');
  csStores = Object.fromEntries(list.filter((s) => s.isActive).map((s) => [String(s.storeID), String(s.storeName)]));
  return csStores;
}

export async function cheapSharkDeals(steamAppId: number | null, title: string) {
  const stores = await cheapSharkStores();
  let gameId: string | null = null;
  if (steamAppId) {
    const l = await fetchJson<any[]>(`https://www.cheapshark.com/api/1.0/games?steamAppID=${steamAppId}`);
    gameId = l?.[0]?.gameID ?? null;
  }
  if (!gameId) {
    const l = await fetchJson<any[]>(`https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(title)}&limit=5`);
    const n = normalizeTitle(title);
    gameId = l?.find((g) => normalizeTitle(g.external) === n)?.gameID ?? null;
  }
  if (!gameId) return null;
  const g = await fetchJson<any>(`https://www.cheapshark.com/api/1.0/games?id=${gameId}`);
  return {
    cheapestEver: g?.cheapestPriceEver ? { price: Number(g.cheapestPriceEver.price), date: g.cheapestPriceEver.date as number } : null,
    deals: (g?.deals ?? []).map((d: any) => ({
      store: stores[String(d.storeID)] ?? `Boutique ${d.storeID}`,
      price: Number(d.price),
      retail: Number(d.retailPrice),
      savings: Math.round(Number(d.savings)),
      url: `https://www.cheapshark.com/redirect?dealID=${d.dealID}`,
    })),
  };
}

/* ---------------------------------------------------------------- Epic -- */

export async function epicFreeGames() {
  const j = await fetchJson('https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=fr&country=FR&allowCountries=FR');
  const els: any[] = j?.data?.Catalog?.searchStore?.elements ?? [];
  const now = Date.now();
  const out: { title: string; slug: string | null; image?: string; start: number; end: number; current: boolean; desc: string }[] = [];
  for (const e of els) {
    const promos = [...(e.promotions?.promotionalOffers ?? []), ...(e.promotions?.upcomingPromotionalOffers ?? [])];
    for (const p of promos) {
      for (const o of p.promotionalOffers ?? []) {
        if (o.discountSetting?.discountPercentage !== 0) continue;
        const start = Date.parse(o.startDate);
        const end = Date.parse(o.endDate);
        const slug = e.catalogNs?.mappings?.[0]?.pageSlug || e.offerMappings?.[0]?.pageSlug || e.productSlug || null;
        const image = (e.keyImages ?? []).find((k: any) => k.type === 'OfferImageWide' || k.type === 'DieselStoreFrontWide')?.url
          ?? e.keyImages?.[0]?.url;
        out.push({ title: e.title, slug, image, start, end, current: start <= now && now < end, desc: e.description ?? '' });
      }
    }
  }
  return out;
}

/* ---------------------------------------------------------------- itch -- */

export interface ItchGame {
  itchId: string;
  url: string;
  title: string;
  author: string;
  desc: string;
  cover: string | null;
  price: string | null;
  genre: string | null;
  rating: number | null; // 0..5
  ratingCount: number;
}

export async function itchBrowse(path: string, page: number): Promise<ItchGame[]> {
  const j = await fetchJson(`https://itch.io/${path}?format=json&page=${page}`, { timeoutMs: 30000 });
  const html: string = j?.content ?? '';
  const out: ItchGame[] = [];
  const cells = html.split('<div dir="auto" data-game_id="').slice(1);
  for (const c of cells) {
    const id = c.slice(0, c.indexOf('"'));
    const url = c.match(/class="title game_link"[^>]*href="([^"]+)"/)?.[1] ?? c.match(/href="(https:\/\/[^"]+\.itch\.io\/[^"]+)"/)?.[1];
    const title = c.match(/class="title game_link"[^>]*>([^<]+)</)?.[1];
    if (!url || !title) continue;
    out.push({
      itchId: id,
      url,
      title: decode(title),
      author: decode(c.match(/class="game_author"><a[^>]*>([^<]+)</)?.[1] ?? ''),
      desc: decode(c.match(/class="game_text"[^>]*title="([^"]*)"/)?.[1] ?? c.match(/class="game_text"[^>]*>([^<]*)</)?.[1] ?? ''),
      cover: c.match(/data-lazy_src="([^"]+)"/)?.[1] ?? null,
      price: c.match(/class="price_value">([^<]+)</)?.[1] ?? null,
      genre: c.match(/class="game_genre">([^<]+)</)?.[1] ?? null,
      rating: ((m) => (m ? parseFloat(m[1]) : null))(c.match(/data-tooltip="([0-9.]+) average rating from/)),
      ratingCount: ((m) => (m ? parseInt(m[1].replace(/[^0-9]/g, ''), 10) : 0))(c.match(/average rating from ([0-9,. ]+) total/)),
    });
  }
  return out;
}

function decode(s: string) {
  return s
    .replace(/[​‌‍﻿]/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

export const ITCH_GENRE_TO_STEAM: Record<string, number> = {
  Action: 19, Adventure: 21, 'Interactive Fiction': 11014, 'Visual Novel': 3799, Platformer: 1625, Puzzle: 1664, Simulation: 599,
  'Role Playing': 122, Strategy: 9, Shooter: 1774, Survival: 1662, Racing: 699, Sports: 701, Fighting: 1743, Rhythm: 1752,
  'Card Game': 1666, 'Educational': 1036, Other: 0,
};

/** Tags itch.io explorés pour enrichir les jeux indépendants (tag itch → tag Steam). */
export const ITCH_TAG_PAGES: [string, number][] = [
  ['horror', 1667], ['psychological-horror', 1721], ['visual-novel', 3799], ['story-rich', 1742], ['atmospheric', 4166],
  ['pixel-art', 3964], ['short', 4234], ['surreal', 1710], ['cute', 4726], ['dark', 4342], ['comedy', 1719], ['mystery', 5716],
  ['exploration', 3834], ['puzzle', 1664], ['roguelike', 1716], ['narrative', 7702], ['emotional', 5608], ['relaxing', 1654],
  ['cozy', 97376], ['experimental', 13782], ['multiple-endings', 6971], ['walking-simulator', 5900], ['retro', 4004],
  ['first-person', 3839], ['low-poly', 4252], ['interactive-fiction', 11014], ['dating-sim', 9551], ['meta', 0], ['metroidvania', 1628],
  ['local-multiplayer', 7368], ['singleplayer', 4182], ['2d', 3871], ['3d', 4191], ['difficult', 4026], ['hand-drawn', 6815],
  ['sci-fi', 3942], ['fantasy', 1684], ['lovecraftian-horror', 7432], ['point-click', 1698], ['text-based', 31275],
];
