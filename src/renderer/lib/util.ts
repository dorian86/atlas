import type { GameCard } from '../../shared/types';

/** Toutes les images passent par le cache local (protocole limg://). */
export const img = (url?: string | null) => (url ? `limg://i/?u=${encodeURIComponent(url)}` : undefined);

export const fmtPrice = (g: Pick<GameCard, 'isFree' | 'priceCents'>) =>
  g.isFree || g.priceCents === 0 ? 'Gratuit' : g.priceCents == null ? null : `${(g.priceCents / 100).toFixed(2).replace('.', ',')} €`;

export const fmtYear = (ts: number | null | undefined) => (ts ? new Date(ts * 1000).getFullYear() : null);
export const fmtDate = (ts: number | null | undefined) =>
  ts ? new Date(ts * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

export const fmtNum = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace('.', ',')} M` : n >= 10_000 ? `${Math.round(n / 1000)} k` : n.toLocaleString('fr-FR');

export const fmtHours = (min?: number | null) => {
  if (!min) return null;
  const h = min / 60;
  return h < 1 ? `${Math.round(min)} min` : h < 10 ? `${h.toFixed(1).replace('.', ',')} h` : `${Math.round(h)} h`;
};

export function reviewLabel(pct: number | null, count: number) {
  if (pct == null || count < 10) return { label: count ? 'Peu d’avis' : 'Pas encore d’avis', tone: 'muted' as const };
  if (pct >= 95 && count >= 500) return { label: 'Extrêmement positif', tone: 'great' as const };
  if (pct >= 80) return { label: 'Très positif', tone: 'good' as const };
  if (pct >= 70) return { label: 'Plutôt positif', tone: 'ok' as const };
  if (pct >= 40) return { label: 'Mitigé', tone: 'mixed' as const };
  return { label: 'Négatif', tone: 'bad' as const };
}

export function releaseLabel(g: Pick<GameCard, 'releaseTs' | 'comingSoon' | 'releaseText'>) {
  if (g.comingSoon) {
    if (g.releaseText && g.releaseText !== 'Prochainement') return /^(d{4}|Td d{4}|[a-zéû]+ d{4})$/.test(g.releaseText) ? `Prévu : ${g.releaseText}` : g.releaseText;
    if (g.releaseTs && g.releaseTs * 1000 > Date.now()) {
      const d = new Date(g.releaseTs * 1000);
      const next = new Date(d.getTime() + 86400000);
      // une date en fin de mois est presque toujours une échéance approximative fournie par la boutique
      if (next.getUTCDate() === 1) return d.getUTCMonth() === 11 ? `Prévu : ${d.getUTCFullYear()}` : `Prévu d’ici fin ${d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`;
      return `Sortie le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    return g.releaseText ?? 'À venir';
  }
  return fmtYear(g.releaseTs)?.toString() ?? '';
}

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

const colorCache = new Map<string, [number, number, number]>();
/** Couleur dominante (vibrante) d'une image, pour les arrière-plans dynamiques. */
export function dominantColor(url: string): Promise<[number, number, number]> {
  const hit = colorCache.get(url);
  if (hit) return Promise.resolve(hit);
  return new Promise((resolve) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 24;
        c.height = 24;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(im, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let best: [number, number, number] = [120, 90, 60];
        let bestScore = -1;
        const buckets = new Map<string, { r: number; g: number; b: number; n: number; s: number }>();
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const sat = max ? (max - min) / max : 0;
          const lum = (max + min) / 2;
          if (lum < 25 || lum > 235) continue;
          const k = `${r >> 5}-${g >> 5}-${b >> 5}`;
          const e = buckets.get(k) ?? { r: 0, g: 0, b: 0, n: 0, s: 0 };
          e.r += r; e.g += g; e.b += b; e.n++; e.s += sat;
          buckets.set(k, e);
        }
        for (const e of buckets.values()) {
          const score = e.n * (0.35 + e.s / e.n);
          if (score > bestScore) {
            bestScore = score;
            best = [e.r / e.n, e.g / e.n, e.b / e.n];
          }
        }
        colorCache.set(url, best);
        resolve(best);
      } catch {
        resolve([120, 90, 60]);
      }
    };
    im.onerror = () => resolve([120, 90, 60]);
    im.src = url;
  });
}

export function debounce<T extends (...a: any[]) => void>(fn: T, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...a: Parameters<T>) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
