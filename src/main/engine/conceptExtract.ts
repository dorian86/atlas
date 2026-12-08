import { CONCEPTS } from '../../shared/concepts';

/**
 * Calcule un score 0..1 par concept à partir d'un ensemble de textes (avis,
 * descriptions). Le score dépend de la proportion de textes qui mentionnent le
 * concept, saturée par concept : on ne garde que des signaux significatifs.
 */
export function extractConcepts(reviews: string[], descriptions: string[] = []): Record<string, number> {
  const out: Record<string, number> = {};
  const texts = reviews.map((t) => t.slice(0, 4000));
  const n = Math.max(texts.length, 1);
  for (const c of CONCEPTS) {
    let hits = 0;
    for (const t of texts) if (c.patterns.some((p) => p.test(t))) hits++;
    let score = texts.length >= 5 ? Math.min(1, hits / n / c.saturation) : 0;
    // les descriptions officielles sont un signal fort mais rare
    if (descriptions.some((d) => c.patterns.some((p) => p.test(d)))) score = Math.max(score, 0.55);
    // Les seuils évitent le bruit : en dessous de 2 mentions, on ignore
    if (texts.length >= 5 && hits < 2 && score < 0.55) score = 0;
    if (score >= 0.2) out[c.id] = Math.round(score * 100) / 100;
  }
  return out;
}
