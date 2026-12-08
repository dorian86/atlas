// Fiche détaillée d'un jeu : combine l'index local, la fiche Steam / GOG /
// Microsoft (mise en cache) et les liens « Où jouer ? ».
import type Database from 'better-sqlite3';
import { steamAppDetails, STEAM_LANGS } from './sources/steam';
import { cheapSharkDeals, msProducts, msToRow } from './sources/others';
import { fetchJson } from './net/http';
import { getCache, setCache, parseTags } from './db/catalog';
import type { GameDetail, Screenshot, Trailer, WhereToPlay, UserGameState } from '../shared/types';
import { imagesFrom } from './engine/cards';

const DETAIL_TTL = 3 * 86400_000;

export async function fetchDetailsJson(db: Database.Database, row: any): Promise<{ data: any; source: string } | null> {
  const cached = db.prepare(`SELECT json, fetched_at, lang FROM details WHERE id=?`).get(row.id) as { json: string; fetched_at: number; lang: string } | undefined;
  if (cached && Date.now() - cached.fetched_at < DETAIL_TTL) return { data: JSON.parse(cached.json), source: cached.lang };
  try {
    let data: any = null;
    let source = '';
    if (row.steam_appid) {
      data = await steamAppDetails(row.steam_appid, 'french');
      source = 'steam';
    } else if (row.gog_id) {
      data = await fetchJson(`https://api.gog.com/products/${row.gog_id}?expand=description,screenshots,videos&locale=fr-FR`);
      source = 'gog';
    } else if (row.ms_id) {
      const p = (await msProducts([row.ms_id]))[0];
      data = p ? msToRow(p) : null;
      source = 'ms';
    }
    if (data) {
      db.prepare(`INSERT OR REPLACE INTO details(id, lang, fetched_at, json) VALUES(?,?,?,?)`).run(row.id, source, Date.now(), JSON.stringify(data));
      // met à jour le prix Steam en direct
      if (source === 'steam' && data.price_overview) {
        db.prepare(`UPDATE games SET price=?, price_initial=?, discount=? WHERE id=?`).run(
          data.price_overview.final, data.price_overview.initial, data.price_overview.discount_percent ?? 0, row.id,
        );
      }
      return { data, source };
    }
  } catch {
    if (cached) return { data: JSON.parse(cached.json), source: cached.lang };
  }
  return cached ? { data: JSON.parse(cached.json), source: cached.lang } : null;
}

/** Détection simple de la langue d'un texte (fr / en). */
export function detectLang(text: string): 'fr' | 'en' | 'autre' {
  const t = ` ${text.toLowerCase().replace(/<[^>]+>/g, ' ')} `;
  const fr = (t.match(/ (le|la|les|des|une|est|et|vous|dans|pour|avec|sur|qui|du|au) /g) ?? []).length;
  const en = (t.match(/ (the|and|you|your|with|for|this|that|of|is|in|to) /g) ?? []).length;
  if (fr + en < 5) return 'autre';
  return fr >= en ? 'fr' : 'en';
}

const fmtEur = (cents: number | null | undefined) => (cents == null ? null : cents === 0 ? 'Gratuit' : `${(cents / 100).toFixed(2).replace('.', ',')} €`);

export function buildWhere(row: any, d: any | null, source: string): WhereToPlay[] {
  const w: WhereToPlay[] = [];
  const name = encodeURIComponent(row.name);
  if (row.steam_appid) {
    const free = row.is_free || d?.is_free;
    w.push({
      kind: free ? 'free' : 'store', store: 'steam', label: 'Steam', url: `https://store.steampowered.com/app/${row.steam_appid}/`,
      price: free ? 'Gratuit' : d?.price_overview?.final_formatted ?? fmtEur(row.price),
      note: d?.price_overview?.discount_percent ? `−${d.price_overview.discount_percent} % en ce moment` : row.coming_soon ? 'Ajoutable à la liste de souhaits' : null,
    });
    for (const demo of d?.demos ?? []) w.push({ kind: 'demo', store: 'steam', label: 'Démo gratuite (Steam)', url: `https://store.steampowered.com/app/${demo.appid}/`, note: demo.description || null });
  }
  if (row.gamepass) w.push({ kind: 'subscription', store: 'gamepass', label: 'PC Game Pass', url: row.ms_id ? `https://www.xbox.com/fr-FR/games/store/x/${row.ms_id}` : 'https://www.xbox.com/fr-FR/xbox-game-pass/pc', note: 'Inclus dans l’abonnement PC Game Pass' });
  if (row.gog_slug) w.push({ kind: row.is_free && source === 'gog' ? 'free' : 'store', store: 'gog', label: 'GOG (sans DRM)', url: `https://www.gog.com/fr/game/${row.gog_slug}`, price: !row.steam_appid ? fmtEur(row.price) : null });
  else if (row.gog_id) w.push({ kind: 'store', store: 'gog', label: 'GOG (sans DRM)', url: `https://www.gog.com/fr/games?query=${name}` });
  if (row.epic_slug) w.push({ kind: 'store', store: 'epic', label: 'Epic Games Store', url: `https://store.epicgames.com/fr/p/${row.epic_slug}` });
  if (row.ms_id && !row.gamepass) w.push({ kind: 'store', store: 'msstore', label: 'Microsoft Store', url: `https://apps.microsoft.com/detail/${row.ms_id}?hl=fr-FR&gl=FR` });
  if (row.ubisoft_id) w.push({ kind: 'store', store: 'ubisoft', label: 'Ubisoft Store', url: `https://store.ubisoft.com/fr/search?q=${name}` });
  if (row.bnet_id) w.push({ kind: 'store', store: 'battlenet', label: 'Battle.net', url: `https://shop.battle.net/fr-fr/product/${row.bnet_id}` });
  if (row.humble_id) w.push({ kind: 'store', store: 'humble', label: 'Humble Store', url: `https://www.humblebundle.com/store/${row.humble_id}` });
  if (row.itch_url) w.push({ kind: row.is_free && !row.steam_appid ? 'free' : 'store', store: 'itch', label: 'itch.io', url: row.itch_url, price: !row.steam_appid ? (row.is_free ? 'Gratuit ou prix libre' : fmtEur(row.price)) : null });
  const site = d?.website || row.website;
  if (site) w.push({ kind: 'official', store: 'site', label: 'Site officiel', url: site });
  w.push({ kind: 'info', store: 'itad', label: 'Historique des prix (IsThereAnyDeal)', url: `https://isthereanydeal.com/search/?q=${name}` });
  if (row.steam_appid) w.push({ kind: 'info', store: 'steamdb', label: 'SteamDB', url: `https://steamdb.info/app/${row.steam_appid}/` });
  w.push({ kind: 'info', store: 'pcgw', label: 'PCGamingWiki (correctifs, réglages)', url: `https://www.pcgamingwiki.com/w/index.php?search=${name}` });
  w.push({ kind: 'info', store: 'hltb', label: 'Durée de vie (HowLongToBeat)', url: row.hltb_id ? `https://howlongtobeat.com/game/${row.hltb_id}` : `https://howlongtobeat.com/?q=${name}` });
  return w;
}

export async function dealsFor(db: Database.Database, row: any): Promise<WhereToPlay[]> {
  const key = `deals:${row.id}`;
  let deals = getCache<Awaited<ReturnType<typeof cheapSharkDeals>>>(db, key, 12 * 3600_000);
  if (!deals) {
    deals = await cheapSharkDeals(row.steam_appid ?? null, row.name).catch(() => null);
    setCache(db, key, deals);
  }
  if (!deals) return [];
  const out: WhereToPlay[] = deals.deals
    .sort((a: { price: number }, b: { price: number }) => a.price - b.price)
    .slice(0, 8)
    .map((d: { store: string; url: string; price: number; savings: number }) => ({
      kind: 'deal' as const, store: d.store, label: d.store, url: d.url, price: `${d.price.toFixed(2).replace('.', ',')} $`,
      note: d.savings > 0 ? `−${d.savings} % (prix en dollars US, revendeur officiel)` : 'Prix en dollars US, revendeur officiel',
    }));
  if (deals.cheapestEver) {
    out.push({
      kind: 'info', store: 'cheapshark', label: 'Prix le plus bas jamais vu', url: 'https://www.cheapshark.com/',
      price: `${deals.cheapestEver.price.toFixed(2).replace('.', ',')} $`, note: `le ${new Date(deals.cheapestEver.date * 1000).toLocaleDateString('fr-FR')}`,
    });
  }
  return out;
}

export function buildDetail(row: any, core: any, d: { data: any; source: string } | null, user: UserGameState): GameDetail {
  const data = d?.data ?? null;
  const source = d?.source ?? '';
  const screenshots: Screenshot[] = [];
  const trailers: Trailer[] = [];
  let descriptionHtml: string | null = null;
  let requirements: GameDetail['requirements'] = null;
  let features: string[] = [];
  let metacritic: GameDetail['metacritic'] = null;
  let website: string | null = row.website ?? null;
  let ageRating: string | null = null;
  let languagesHtml: string | null = null;
  if (source === 'steam' && data) {
    for (const s of data.screenshots ?? []) screenshots.push({ thumb: s.path_thumbnail, full: s.path_full });
    for (const m of data.movies ?? []) {
      trailers.push({
        name: m.name, thumb: m.thumbnail, mp4: m.mp4?.max ?? m.mp4?.['480'], webm: m.webm?.max ?? m.webm?.['480'],
        hls: m.hls_h264 ?? undefined, dash: m.dash_h264 ?? m.dash_av1 ?? undefined,
      });
    }
    descriptionHtml = data.about_the_game || data.detailed_description || null;
    const req = Array.isArray(data.pc_requirements) ? null : data.pc_requirements;
    requirements = req ? { minimum: req.minimum ?? null, recommended: req.recommended ?? null } : null;
    features = (data.categories ?? []).map((c: any) => String(c.description));
    metacritic = data.metacritic?.score ? { score: data.metacritic.score, url: data.metacritic.url } : null;
    website = data.website || website;
    ageRating = data.ratings?.pegi?.rating ? `PEGI ${data.ratings.pegi.rating}` : data.required_age && Number(data.required_age) > 0 ? `${data.required_age}+` : null;
    languagesHtml = data.supported_languages ?? null;
  } else if (source === 'gog' && data) {
    for (const s of data.screenshots ?? []) {
      const base = s.formatter_template_url ?? s.formatted_images?.[0]?.image_url;
      if (!base) continue;
      const full = String(base).replace('{formatter}', 'ggvgl_2x');
      screenshots.push({ thumb: String(base).replace('{formatter}', 'ggvgm'), full: full.startsWith('//') ? 'https:' + full : full });
    }
    for (const v of data.videos ?? []) if (v.video_url) trailers.push({ name: 'Bande-annonce', thumb: v.thumbnail_url, youtube: v.video_url });
    descriptionHtml = data.description?.full ?? data.description?.lead ?? null;
  } else if (source === 'ms' && data) {
    for (const s of data.screenshots ?? []) screenshots.push({ thumb: s, full: s });
    descriptionHtml = data.description ? `<p>${escapeHtml(String(data.description)).replace(/\n+/g, '</p><p>')}</p>` : null;
  }
  // captures stockées lors de la synchro (GOG / Game Pass)
  if (!screenshots.length && row.assets) {
    try {
      const a = JSON.parse(row.assets);
      for (const s of a.shots ?? []) {
        const u = String(s).replace('{formatter}', 'ggvgl_2x');
        screenshots.push({ thumb: u.replace('ggvgl_2x', 'ggvgm'), full: u });
      }
    } catch {
      /* ignore */
    }
  }
  const languages = String(row.langs ?? '')
    .split(',')
    .filter(Boolean)
    .map((p) => {
      const [l, f] = p.split(':').map(Number);
      return { name: STEAM_LANGS[l]?.fr ?? `Langue ${l}`, interface: !!(f & 1), audio: !!(f & 2), subtitles: !!(f & 4), code: l };
    })
    .sort((a, b) => (a.code === 2 ? -1 : b.code === 2 ? 1 : a.code === 0 ? -1 : b.code === 0 ? 1 : a.name.localeCompare(b.name, 'fr')))
    .map(({ code, ...rest }) => (void code, rest));
  let devs: string[] = [];
  let pubs: string[] = [];
  try {
    devs = JSON.parse(row.devs ?? '[]');
    pubs = JSON.parse(row.pubs ?? '[]');
  } catch {
    /* ignore */
  }
  const card = core?.card ?? {};
  const descText = descriptionHtml ?? row.short_desc ?? '';
  const sources: string[] = [];
  if (row.sources & 1) sources.push('Steam');
  if (row.sources & 2) sources.push('GOG');
  if (row.sources & 4) sources.push('Microsoft / Game Pass');
  if (row.sources & 16) sources.push('itch.io');
  if (row.sources & 32) sources.push('Wikidata');
  if (row.sources & 128) sources.push('SteamSpy');
  return {
    ...card,
    id: row.id,
    name: row.name,
    img: card.img ?? imagesFrom(row.assets, row.steam_appid),
    publishers: pubs,
    developers: devs,
    franchise: row.franchise ?? null,
    descriptionHtml,
    descriptionLang: descText ? detectLang(descText) : null,
    shortDesc: row.short_desc ?? card.shortDesc,
    screenshots,
    trailers,
    allTags: core?.allTags ?? parseTags(row.tags).map((t) => ({ id: t.id, name: String(t.id), dim: 'meta' })),
    concepts: core?.concepts ?? [],
    dims: core?.dims ?? [],
    requirements,
    languages: languages.length ? languages : null,
    languagesHtml,
    features,
    metacritic,
    website,
    ageRating,
    where: [],
    hltb: row.hltb_id ? { url: `https://howlongtobeat.com/game/${row.hltb_id}` } : null,
    playtimeAvg: row.playtime_avg ?? null,
    playtimeMedian: row.playtime_median ?? null,
    detailsStatus: data ? 'ok' : row.steam_appid || row.gog_id || row.ms_id ? 'hors-ligne' : 'partiel',
    user,
    sources,
  } as GameDetail;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
