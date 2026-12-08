// Source principale : API publique du magasin Steam (sans clé).
import { fetchJson, fetchText } from '../net/http';
import { isAdultContent, SOFTWARE_TAGS } from '../../shared/taxonomy';
import { normalizeTitle, packTags } from '../db/catalog';

export const STEAM_CDN = 'https://shared.fastly.steamstatic.com/store_item_assets/';

const DATA_REQUEST = {
  include_tag_count: 20,
  include_basic_info: true,
  include_reviews: true,
  include_assets: true,
  include_release: true,
  include_platforms: true,
  include_ratings: true,
  include_supported_languages: true,
};

export interface SteamRow {
  id: number;
  steam_appid: number;
  name: string;
  norm: string;
  short_desc: string | null;
  devs: string;
  pubs: string;
  franchise: string | null;
  release_ts: number | null;
  coming_soon: number;
  release_text: string | null;
  is_free: number;
  price: number | null;
  price_initial: number | null;
  discount: number;
  rev_count: number;
  rev_pct: number | null;
  rev_count_fr: number | null;
  tags: string;
  cats: string;
  controller: number;
  deck: number;
  platforms: number;
  langs: string;
  descriptors: string;
  assets: string;
  adult: number;
  software: number;
}

export async function steamTagList(lang: 'french' | 'english'): Promise<{ tagid: number; name: string }[]> {
  const j = await fetchJson(`https://api.steampowered.com/IStoreService/GetTagList/v1/?language=${lang}`);
  return j?.response?.tags ?? [];
}

export async function steamQueryPage(opts: {
  start: number;
  count: number;
  sort: number;
  comingSoonOnly?: boolean;
  country?: string;
}): Promise<{ total: number; items: any[] }> {
  const input = {
    query: {
      start: opts.start,
      count: opts.count,
      sort: opts.sort,
      filters: { type_filters: { include_games: true }, ...(opts.comingSoonOnly ? { coming_soon_only: true } : {}) },
    },
    context: { language: 'french', country_code: opts.country ?? 'FR' },
    data_request: DATA_REQUEST,
  };
  const url = `https://api.steampowered.com/IStoreQueryService/Query/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
  const j = await fetchJson(url, { timeoutMs: 60000, retries: 5 });
  return { total: j?.response?.metadata?.total_matching_records ?? 0, items: j?.response?.store_items ?? [] };
}

export async function steamGetItems(appids: number[], country = 'FR'): Promise<any[]> {
  const input = {
    ids: appids.map((appid) => ({ appid })),
    context: { language: 'french', country_code: country },
    data_request: DATA_REQUEST,
  };
  const url = `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
  const j = await fetchJson(url, { timeoutMs: 45000 });
  return j?.response?.store_items ?? [];
}

export function steamItemToRow(it: any): SteamRow | null {
  if (!it || it.success !== 1 || !it.appid || !it.name) return null;
  if (it.type !== undefined && it.type !== 0) return null; // 0 = jeu
  const tags = (it.tags ?? []).map((t: any) => ({ id: t.tagid, w: t.weight ?? 1 }));
  const tagIds = new Set<number>(tags.map((t: any) => t.id));
  const descriptors: number[] = it.content_descriptorids ?? [];
  const bpo = it.best_purchase_option;
  const rel = it.release ?? {};
  let releaseTs = rel.original_release_date || rel.steam_release_date || null;
  // certaines fiches portent une date fantaisiste (an 9998…) : considérée comme inconnue
  if (releaseTs && releaseTs > Date.now() / 1000 + 15 * 365 * 86400) releaseTs = null;
  const comingSoon = it.is_coming_soon || rel.is_coming_soon ? 1 : 0;
  let releaseText: string | null = rel.custom_release_date_message ?? null;
  if (comingSoon && !releaseText && rel.coming_soon_display === 'text_comingsoon') releaseText = 'Prochainement';
  if (comingSoon && !releaseText && rel.coming_soon_display === 'text_tba') releaseText = 'À déterminer';
  // Steam ramène les dates imprécises (« 2027 », « T1 2027 », « mars 2027 ») au dernier jour de la période :
  // on conserve la précision réellement annoncée plutôt qu'une date exacte inventée.
  if (comingSoon && !releaseText && releaseTs) {
    const d = new Date(releaseTs * 1000);
    const y = d.getUTCFullYear();
    if (rel.coming_soon_display === 'date_year') releaseText = String(y);
    else if (rel.coming_soon_display === 'date_quarter') releaseText = `T${Math.floor(d.getUTCMonth() / 3) + 1} ${y}`;
    else if (rel.coming_soon_display === 'date_month') releaseText = d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  const plat = it.platforms ?? {};
  const platforms = (plat.windows ? 1 : 0) | (plat.mac ? 2 : 0) | (plat.steamos_linux ? 4 : 0);
  const cats = it.categories ?? {};
  const ctrl: number[] = cats.controller_categoryids ?? [];
  const controller = ctrl.includes(28) ? 2 : ctrl.includes(18) ? 1 : 0;
  const langs = (it.supported_languages ?? [])
    .filter((l: any) => l.supported)
    .map((l: any) => `${l.elanguage}:${1 | (l.full_audio ? 2 : 0) | (l.subtitles ? 4 : 0)}`)
    .join(',');
  const a = it.assets ?? {};
  const assets = {
    f: a.asset_url_format,
    c: a.main_capsule,
    h: a.header,
    p: a.library_capsule_2x || a.library_capsule,
    hero: a.library_hero_2x || a.library_hero,
    hc: a.hero_capsule,
  };
  const reviews = it.reviews?.summary_filtered;
  const adult = isAdultContent(descriptors, tags) ? 1 : 0;
  const topTag = tags[0]?.id;
  const software = topTag && SOFTWARE_TAGS.has(topTag) ? 1 : 0;
  const isFree = it.is_free ? 1 : 0;
  return {
    id: it.appid,
    steam_appid: it.appid,
    name: String(it.name).trim(),
    norm: normalizeTitle(it.name),
    short_desc: it.basic_info?.short_description?.trim() || null,
    devs: JSON.stringify((it.basic_info?.developers ?? []).map((d: any) => d.name)),
    pubs: JSON.stringify((it.basic_info?.publishers ?? []).map((d: any) => d.name)),
    franchise: it.basic_info?.franchises?.[0]?.name ?? null,
    release_ts: releaseTs,
    coming_soon: comingSoon,
    release_text: releaseText,
    is_free: isFree,
    price: isFree ? 0 : bpo?.final_price_in_cents != null ? Number(bpo.final_price_in_cents) : null,
    price_initial: bpo?.original_price_in_cents != null ? Number(bpo.original_price_in_cents) : null,
    discount: bpo?.discount_pct ?? 0,
    rev_count: reviews?.review_count ?? 0,
    rev_pct: reviews?.review_count ? reviews.percent_positive : null,
    rev_count_fr: it.reviews?.summary_language_specific?.review_count ?? null,
    tags: packTags(tags),
    cats: JSON.stringify({ p: cats.supported_player_categoryids ?? [], f: cats.feature_categoryids ?? [], c: ctrl }),
    controller,
    deck: plat.steam_deck_compat_category ?? 0,
    platforms,
    langs,
    descriptors: descriptors.join(','),
    assets: JSON.stringify(assets),
    adult,
    software,
  };
}

export function steamImg(assetsJson: string | null, which: 'c' | 'h' | 'p' | 'hero' | 'hc'): string | undefined {
  if (!assetsJson) return undefined;
  try {
    const a = JSON.parse(assetsJson);
    if (!a.f || !a[which]) return undefined;
    return STEAM_CDN + String(a.f).replace('${FILENAME}', a[which]);
  } catch {
    return undefined;
  }
}

/** Fiche détaillée (description complète, captures, vidéos, configuration…). */
export async function steamAppDetails(appid: number, lang: 'french' | 'english' = 'french', cc = 'FR'): Promise<any | null> {
  const j = await fetchJson(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=${lang}&cc=${cc}`, { timeoutMs: 25000 });
  const e = j?.[String(appid)];
  return e?.success ? e.data : null;
}

/** Avis les plus utiles : servent uniquement à détecter des concepts (jamais affichés). */
export async function steamReviewTexts(appid: number, language: 'english' | 'french', n = 100): Promise<string[]> {
  const url = `https://store.steampowered.com/appreviews/${appid}?json=1&filter=all&language=${language}&num_per_page=${n}&purchase_type=all&review_type=all`;
  const j = await fetchJson(url, { timeoutMs: 25000 });
  return (j?.reviews ?? []).map((r: any) => String(r.review ?? ''));
}

/** SteamID64 d'un profil (lien, identifiant personnalisé ou SteamID64). */
export async function steamResolveId(profile: string): Promise<string> {
  const p = profile.trim();
  const m = p.match(/steamcommunity\.com\/(id|profiles)\/([^/?#]+)/i);
  if (m && m[1].toLowerCase() === 'profiles' && /^\d{17}$/.test(m[2])) return m[2];
  if (/^\d{17}$/.test(p)) return p;
  const vanity = m ? m[2] : p;
  const xml = await fetchText(`https://steamcommunity.com/id/${encodeURIComponent(vanity)}?xml=1`, { timeoutMs: 20000 });
  const id = xml.match(/<steamID64>(\d{17})<\/steamID64>/)?.[1];
  if (!id) throw new Error('Profil Steam introuvable.');
  return id;
}

/** Liste de souhaits Steam (publique, sans clé API). */
export async function steamWishlist(steamid: string): Promise<{ appid: number; added: number }[]> {
  const j = await fetchJson(`https://api.steampowered.com/IWishlistService/GetWishlist/v1/?steamid=${steamid}`, { timeoutMs: 25000 });
  const items = j?.response?.items;
  if (!Array.isArray(items)) throw new Error('Liste de souhaits vide ou privée : rendez-la publique dans les paramètres de confidentialité Steam (« Détails des jeux »).');
  return items.filter((i: any) => Number.isInteger(i?.appid)).map((i: any) => ({ appid: i.appid, added: (i.date_added ?? 0) * 1000 }));
}

/** Bibliothèque publique d'un profil Steam (sans clé API). */
export async function steamPublicLibrary(profile: string): Promise<{ appid: number; name: string; playtime: number }[]> {
  let base: string;
  const p = profile.trim();
  const m = p.match(/steamcommunity\.com\/(id|profiles)\/([^/?#]+)/i);
  if (m) base = `https://steamcommunity.com/${m[1]}/${m[2]}`;
  else if (/^\d{17}$/.test(p)) base = `https://steamcommunity.com/profiles/${p}`;
  else base = `https://steamcommunity.com/id/${encodeURIComponent(p)}`;
  const html = await fetchText(`${base}/games/?tab=all&l=french`, { timeoutMs: 30000 });
  // Nouveau format : data-profile-gameslist="{...}"
  const attr = html.match(/data-profile-gameslist="([^"]+)"/);
  if (attr) {
    const json = attr[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
    const data = JSON.parse(json);
    return (data.rgGames ?? []).map((g: any) => ({ appid: g.appid, name: g.name, playtime: g.playtime_forever ?? 0 }));
  }
  const old = html.match(/var rgGames = (\[.*?\]);/s);
  if (old) {
    const arr = JSON.parse(old[1]);
    return arr.map((g: any) => ({ appid: g.appid, name: g.name, playtime: Math.round((g.hours_forever ? parseFloat(String(g.hours_forever).replace(',', '')) : 0) * 60) }));
  }
  if (/profile_private|private_profile|Ce profil est privé|This profile is private/i.test(html)) {
    throw new Error('Ce profil Steam est privé : rendez « Détails des jeux » public dans les paramètres de confidentialité Steam.');
  }
  throw new Error('Impossible de lire la bibliothèque de ce profil (profil introuvable ou liste des jeux privée).');
}

export const STEAM_FEATURES: Record<number, string> = {
  2: 'Solo',
  1: 'Multijoueur',
  9: 'Coopération',
  38: 'Coop en ligne',
  39: 'Coop en écran partagé',
  24: 'Écran partagé',
  36: 'JcJ en ligne',
  37: 'JcJ en écran partagé',
  47: 'JcJ en réseau local',
  48: 'Coop en réseau local',
  49: 'JcJ',
  27: 'Multijoueur multiplateforme',
  22: 'Succès Steam',
  29: 'Cartes à échanger',
  13: 'Sous-titres',
  30: 'Steam Workshop',
  23: 'Steam Cloud',
  41: 'Remote Play sur téléphone',
  42: 'Remote Play sur tablette',
  43: 'Remote Play sur TV',
  44: 'Remote Play Together',
  62: 'Partage familial',
  35: 'Achats en jeu',
  17: 'Éditeur de niveaux',
  14: 'Commentaires des développeurs',
  28: 'Compatibilité manette complète',
  18: 'Compatibilité manette partielle',
  31: 'Compatible VR',
  8: 'Anti-triche VAC',
  25: 'Classements Steam',
};

export const STEAM_LANGS: Record<number, { code: string; fr: string }> = {
  0: { code: 'english', fr: 'Anglais' },
  1: { code: 'german', fr: 'Allemand' },
  2: { code: 'french', fr: 'Français' },
  3: { code: 'italian', fr: 'Italien' },
  4: { code: 'koreana', fr: 'Coréen' },
  5: { code: 'spanish', fr: 'Espagnol (Espagne)' },
  6: { code: 'schinese', fr: 'Chinois simplifié' },
  7: { code: 'tchinese', fr: 'Chinois traditionnel' },
  8: { code: 'russian', fr: 'Russe' },
  9: { code: 'thai', fr: 'Thaï' },
  10: { code: 'japanese', fr: 'Japonais' },
  11: { code: 'portuguese', fr: 'Portugais (Portugal)' },
  12: { code: 'polish', fr: 'Polonais' },
  13: { code: 'danish', fr: 'Danois' },
  14: { code: 'dutch', fr: 'Néerlandais' },
  15: { code: 'finnish', fr: 'Finnois' },
  16: { code: 'norwegian', fr: 'Norvégien' },
  17: { code: 'swedish', fr: 'Suédois' },
  18: { code: 'hungarian', fr: 'Hongrois' },
  19: { code: 'czech', fr: 'Tchèque' },
  20: { code: 'romanian', fr: 'Roumain' },
  21: { code: 'turkish', fr: 'Turc' },
  22: { code: 'brazilian', fr: 'Portugais (Brésil)' },
  23: { code: 'bulgarian', fr: 'Bulgare' },
  24: { code: 'greek', fr: 'Grec' },
  25: { code: 'arabic', fr: 'Arabe' },
  26: { code: 'ukrainian', fr: 'Ukrainien' },
  27: { code: 'latam', fr: 'Espagnol (Amérique latine)' },
  28: { code: 'vietnamese', fr: 'Vietnamien' },
  29: { code: 'indonesian', fr: 'Indonésien' },
};
