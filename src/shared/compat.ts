// « Ça tourne sur mon PC ? » : lecture de la configuration demandée par un jeu (fiche Steam)
// et comparaison avec le matériel détecté sur ce PC.
//
// Les scores sont des ESTIMATIONS de performance relative tirées de bancs d'essai publics
// (cartes graphiques : GeForce GTX 1060 = 100 ; processeurs : Ryzen 5 5500 ≈ 195). Ils servent
// à dire « largement », « juste » ou « en dessous », pas à prédire des images par seconde.
// Un composant que la fiche ne permet pas d'identifier est déclaré inconnu, jamais deviné.

export interface ReqLevel {
  gpu?: number; // score de la carte demandée (la moins puissante des alternatives citées)
  gpuText?: string;
  vram?: number; // Mo
  cpu?: number;
  cpuText?: string;
  cores?: number;
  ram?: number; // Mo
}
export interface GameReq {
  min?: ReqLevel;
  rec?: ReqLevel;
}
export interface Hardware {
  gpu: { name: string; score: number | null; vramMb: number } | null;
  cpu: { name: string; score: number | null; cores: number; threads: number } | null;
  ramMb: number;
  detectedAt: number;
}
/** 0 inconnu · 1 sous le minimum · 2 minimum atteint · 3 configuration recommandée atteinte */
export type CompatLevel = 0 | 1 | 2 | 3;
export interface CompatPart {
  part: 'gpu' | 'vram' | 'cpu' | 'ram';
  label: string;
  have: string;
  min?: string;
  rec?: string;
  level: CompatLevel;
}
export interface CompatResult {
  level: CompatLevel;
  parts: CompatPart[];
}

/* ------------------------------------------------------- texte de la fiche -- */

function clean(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[®™©]|\(r\)|\(tm\)|&reg;|&trade;/g, ' ')
    .replace(/[\s_]+/g, ' ');
}

function fieldsOf(html: string): { cpu?: string; ram?: string; gpu?: string } {
  const text = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(li|p|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
  const out: { cpu?: string; ram?: string; gpu?: string } = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([^:：]{2,40}?)\s*\*?\s*[:：]\s*(.+)$/);
    if (!m) continue;
    const k = clean(m[1]);
    const v = m[2].trim();
    if (/processeur|processor|\bcpu\b/.test(k)) out.cpu ??= v;
    else if (/graphi|video|affichage|\bgpu\b|display/.test(k)) out.gpu ??= v;
    else if (/memoire|memory|\bram\b/.test(k)) out.ram ??= v;
  }
  return out;
}

function sizeMb(num: string, unit: string): number {
  const n = parseFloat(num.replace(',', '.'));
  return /^[gt]/i.test(unit) ? Math.round(n * 1024) : Math.round(n);
}

function parseRam(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = clean(s).match(/(\d+(?:[.,]\d+)?)\s*(go|gb|g|mo|mb)\b/);
  if (!m) return undefined;
  const mb = sizeMb(m[1], m[2]);
  return mb >= 64 && mb <= 131072 ? mb : undefined;
}

function parseVram(s: string): number | undefined {
  let best = Infinity; // la plus petite des alternatives citées (« 8 Go ou RX 5600 XT 6 Go »)
  for (const m of clean(s).matchAll(/(\d+(?:[.,]\d+)?)\s*(go|gb|mo|mb)\b/g)) {
    const mb = sizeMb(m[1], m[2]);
    if (mb >= 16 && mb <= 49152) best = Math.min(best, mb);
  }
  return Number.isFinite(best) ? best : undefined;
}

/* --------------------------------------------------------- cartes graphiques -- */

const NV_RTX: Record<string, number> = {
  '5090': 600, '5080': 430, '5070ti': 390, '5070': 320, '5060ti': 250, '5060': 225, '5050': 180,
  '4090': 520, '4080super': 410, '4080': 400, '4070tisuper': 350, '4070ti': 330, '4070super': 300, '4070': 270, '4060ti': 210, '4060': 180, '4050': 140,
  '3090ti': 330, '3090': 300, '3080ti': 295, '3080': 275, '3070ti': 235, '3070': 220, '3060ti': 195, '3060': 160, '3050': 115,
  '2080ti': 220, '2080super': 195, '2080': 185, '2070super': 175, '2070': 155, '2060super': 145, '2060': 130,
};
const NV_GTX: Record<string, number> = {
  '1660ti': 120, '1660super': 118, '1660': 105, '1650super': 92, '1650': 72, '1630': 45,
  '1080ti': 175, '1080': 140, '1070ti': 130, '1070': 120, '1060': 100, '1050ti': 62, '1050': 50,
  '980ti': 105, '980': 85, '970': 75, '960': 50, '950': 42, '750ti': 32, '750': 28, '745': 20,
  '780ti': 70, '780': 60, '770': 50, '760': 40, '690': 55, '680': 48, '670': 42, '660ti': 36, '660': 32, '650ti': 24, '650': 18, '645': 15,
  '590': 35, '580': 32, '570': 28, '560ti': 23, '560': 20, '550ti': 15, '480': 28, '470': 24, '465': 20, '460': 18,
  '295': 12, '285': 9, '280': 8, '275': 8, '260': 7,
};
const NV_GT: Record<string, number> = { '1030': 28, '740': 12, '730': 8, '710': 4, '640': 12, '630': 7, '440': 5, '430': 4, '240': 3, '220': 2 };
const NV_GTS: Record<string, number> = { '450': 12, '250': 8, '240': 6 };
const NV_MX: Record<string, number> = { '150': 30, '230': 25, '250': 32, '330': 33, '350': 35, '450': 50, '550': 55, '570': 60 };
const NV_OLD: Record<string, number> = {
  '9800': 6, '9600': 4, '9500': 2, '8800': 5, '8600': 2, '8500': 1, '7950': 1.8, '7900': 1.5, '7800': 1.2, '7600': 1, '7300': 0.5, '6800': 0.7, '6600': 0.5, '6200': 0.2,
};
const AMD_RX: Record<string, number> = {
  '9070xt': 330, '9070': 290, '9060xt': 200,
  '7900xtx': 380, '7900xt': 330, '7900gre': 280, '7800xt': 260, '7700xt': 225, '7600xt': 170, '7600': 165,
  '6950xt': 300, '6900xt': 285, '6800xt': 270, '6800': 235, '6750xt': 200, '6700xt': 190, '6700': 175, '6650xt': 160, '6600xt': 155, '6600': 140, '6500xt': 75, '6400': 60,
  '5700xt': 165, '5700': 145, '5600xt': 130, '5500xt': 90, '5500': 85,
  '590': 105, '580': 95, '570': 82, '560': 50, '550': 30, '480': 90, '470': 78, '460': 45,
};
const AMD_R9: Record<string, number> = {
  '390x': 92, '390': 85, '380x': 60, '380': 55, '370': 35, '290x': 80, '290': 75, '285': 52, '280x': 55, '280': 48, '270x': 42, '270': 38,
};
const AMD_R7: Record<string, number> = { '370': 35, '360': 25, '265': 32, '260x': 25, '260': 22, '250': 12, '240': 8 };
const AMD_HD: Record<string, number> = {
  '7990': 80, '7970': 52, '7950': 45, '7870': 38, '7850': 32, '7790': 26, '7770': 20, '7750': 15, '7730': 10,
  '6990': 45, '6970': 30, '6950': 27, '6870': 24, '6850': 20, '6790': 15, '6770': 13, '6750': 12, '6670': 9, '6570': 6,
  '5970': 35, '5870': 25, '5850': 21, '5830': 18, '5770': 13, '5750': 11, '5670': 7, '5570': 5,
  '4890': 14, '4870': 12, '4850': 10, '4770': 9, '4670': 5, '3870': 5, '3850': 4, '2900': 4,
};
const AMD_X: Record<string, number> = { '1950': 2, '1900': 2, '1800': 1.5, '1650': 1.2, '1600': 1, '1300': 0.6, '850': 0.7, '800': 0.6, '700': 0.4 };
const AMD_OLD: Record<string, number> = { '9800': 0.4, '9700': 0.4, '9600': 0.3, '9550': 0.25, '8500': 0.1 };
const AMD_IGP: Record<string, number> = { '890m': 60, '880m': 52, '780m': 50, '760m': 38, '740m': 22, '680m': 42, '660m': 28, '610m': 10 };
const INTEL_ARC: Record<string, number> = { b580: 170, b570: 150, a770: 150, a750: 135, a580: 115, a380: 55, a310: 40 };
const INTEL_HD: Record<string, number> = {
  '770': 10, '750': 9, '730': 8, '630': 7, '620': 5, '610': 4, '600': 3, '530': 6, '520': 5, '515': 3, '510': 4,
  '6000': 5, '5500': 4, '5000': 3.5, '4600': 4, '4400': 3.5, '4000': 3, '3000': 1.5, '2500': 1.5, '2000': 1,
};

const suf = (s: string | undefined) => (s ?? '').replace(/\s+/g, '');
type Rule = [RegExp, (m: RegExpMatchArray) => number | undefined];
const GPU_RULES: Rule[] = [
  [/rtx\s*(\d{4})\s*(ti\s*super|ti|super)?/g, (m) => NV_RTX[m[1] + suf(m[2])] ?? NV_RTX[m[1]]],
  [/gtx\s*(\d{3,4})\s*(ti|super)?/g, (m) => NV_GTX[m[1] + suf(m[2])] ?? NV_GTX[m[1]]],
  [/\bgts\s*(\d{3})/g, (m) => NV_GTS[m[1]]],
  [/\bgt\s*(\d{3,4})\b/g, (m) => NV_GT[m[1]]],
  [/\bmx\s*(\d{3})\b/g, (m) => NV_MX[m[1]]],
  [/titan\s*(?:x|xp|v)\b/g, () => 110],
  [/(?:geforce|nvidia)\s*fx\s*\d{4}/g, () => 0.2],
  [/(?:geforce|nvidia)\s*(?:gs\s*|gt\s*|gts\s*|gtx\s*)?(\d{4})\b/g, (m) => NV_OLD[m[1]]],
  [/(?:geforce|nvidia)\s*(\d{3,4})\b/g, (m) => NV_GTX[m[1]] ?? NV_RTX[m[1]]],
  [/(?:geforce|nvidia)\s*[34]\b/g, () => 0.1],
  [/rx\s*(\d{3,4})\s*(xtx|xt|gre)?/g, (m) => AMD_RX[m[1] + suf(m[2])] ?? AMD_RX[m[1]]],
  [/radeon\s*vii\b/g, () => 160],
  [/vega\s*64/g, () => 125],
  [/vega\s*56/g, () => 115],
  [/r9\s*fury\s*x/g, () => 110],
  [/r9\s*(?:fury|nano)/g, () => 100],
  [/r9\s*(\d{3})\s*(x)?/g, (m) => AMD_R9[m[1] + (m[2] ?? '')] ?? AMD_R9[m[1]]],
  [/r7\s*(\d{3})\s*(x)?/g, (m) => AMD_R7[m[1] + (m[2] ?? '')] ?? AMD_R7[m[1]]],
  [/radeon\s*(\d{3})m\b/g, (m) => AMD_IGP[m[1] + 'm']],
  [/vega\s*(\d{1,2})\b/g, (m) => (Number(m[1]) <= 11 ? 8 + Number(m[1]) : undefined)],
  [/arc\s*([ab]\d{3})/g, (m) => INTEL_ARC[m[1]]],
  [/iris\s*xe/g, () => 25],
  [/iris\s*plus/g, () => 12],
  [/iris\s*pro/g, () => 10],
  [/(?:u?hd)\s*graphics\s*(\d{3,4})/g, (m) => INTEL_HD[m[1]]],
  [/intel\s*(?:u?hd\s*)?(?:graphics\s*)?(\d{3,4})/g, (m) => INTEL_HD[m[1]]],
  [/\bhd\s*(\d{4})/g, (m) => AMD_HD[m[1]]],
  [/(?:ati|radeon)\s*(?:radeon\s*)?x\s*(\d{3,4})/g, (m) => AMD_X[m[1]]],
  [/(?:ati|radeon)\s*(?:radeon\s*)?(9[5-8]\d0|8500)\b/g, (m) => AMD_OLD[m[1]]],
];

function bestOf(text: string, rules: Rule[], pick: 'min' | 'max'): number | undefined {
  let t = clean(text);
  const found: number[] = [];
  for (const [re, f] of rules) {
    t = t.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpMatchArray;
      const v = f(m);
      if (v === undefined) return String(args[0]); // inconnu ici : une règle suivante le reconnaîtra peut-être
      found.push(v);
      return ' '.repeat(String(args[0]).length);
    });
  }
  if (!found.length) return undefined;
  return pick === 'min' ? Math.min(...found) : Math.max(...found);
}

/** Score d'une carte graphique nommée (matériel détecté). */
export function gpuScore(name: string): number | undefined {
  return bestOf(name, GPU_RULES, 'max');
}

/* --------------------------------------------------------------- processeurs -- */

const INTEL_I5: Record<number, number> = { 1: 30, 2: 40, 3: 45, 4: 53, 5: 55, 6: 60, 7: 65, 8: 95, 9: 100, 10: 120, 11: 150, 12: 195, 13: 230, 14: 240 };
function intelCore(tier: number, gen: number) {
  const base = INTEL_I5[Math.min(14, Math.max(1, gen))];
  const k = tier === 3 ? (gen <= 7 ? 0.5 : 0.62) : tier === 5 ? 1 : tier === 7 ? (gen <= 7 ? 1.3 : gen >= 12 ? 1.7 : 1.4) : gen >= 12 ? 2.2 : 1.8;
  return Math.round(base * k);
}
const RYZEN_5: Record<number, number> = { 1: 120, 2: 135, 3: 175, 4: 165, 5: 195, 7: 270, 8: 250, 9: 300 };
function ryzen(tier: number, series: number) {
  const base = RYZEN_5[series] ?? 175;
  const k = tier === 3 ? 0.55 : tier === 5 ? 1 : tier === 7 ? 1.4 : 1.9;
  return Math.round(base * k);
}
const CPU_RULES: Rule[] = [
  [/core\s*ultra\s*([579])/g, (m) => ({ '5': 230, '7': 350, '9': 420 })[m[1]]],
  [/\bi([3579])[\s-]*(\d{2})(\d{3})[a-z]*/g, (m) => intelCore(Number(m[1]), Number(m[2]))],
  [/\bi([3579])[\s-]*(\d)(\d{3})[a-z]*/g, (m) => intelCore(Number(m[1]), Number(m[2]))],
  [/\bi([357])[\s-]*(\d{3})\b/g, (m) => intelCore(Number(m[1]), 1)],
  [/\bi([3579])\b/g, (m) => intelCore(Number(m[1]), 3)],
  [/threadripper/g, () => 300],
  [/ryzen\s*([3579])\s*(?:pro\s*)?(\d)\d{3}/g, (m) => ryzen(Number(m[1]), Number(m[2]))],
  // « Ryzen 2600 » sans la gamme : elle se déduit du modèle (x1xx-x3xx → 3, x4xx-x6xx → 5, x7xx-x8xx → 7, x9xx → 9)
  [/ryzen\s*(\d)(\d)\d{2}\b/g, (m) => { const d = Number(m[2]); return ryzen(d <= 3 ? 3 : d <= 6 ? 5 : d <= 8 ? 7 : 9, Number(m[1])); }],
  [/ryzen\s*([3579])\b/g, (m) => ryzen(Number(m[1]), 1)],
  [/\bfx[\s-]*(\d)\d{3}/g, (m) => ({ '4': 30, '6': 38, '8': 45, '9': 50 })[m[1]]],
  [/phenom\s*(?:ii\s*)?x\s*(\d)/g, (m) => ({ '2': 14, '3': 20, '4': 28, '6': 34 })[m[1]]],
  [/phenom/g, () => 20],
  [/athlon\s*64\s*x2/g, () => 7],
  [/athlon\s*(?:ii\s*)?x\s*(\d)/g, (m) => ({ '2': 12, '3': 17, '4': 22 })[m[1]]],
  [/athlon/g, () => 5],
  [/\ba(4|6|8|10|12)[\s-]*\d{4}/g, (m) => ({ '4': 10, '6': 16, '8': 24, '10': 30, '12': 32 })[m[1]]],
  [/core\s*2\s*quad|\bq\d{4}\b/g, () => 20],
  [/core\s*2\s*duo|\be[678]\d{3}\b|core\s*2/g, () => 12],
  [/core\s*duo/g, () => 6],
  [/pentium\s*(?:gold\s*)?g\d{4}/g, () => 30],
  [/pentium\s*(?:4|iv)\b/g, () => 4],
  [/pentium\s*(?:d|dual)/g, () => 8],
  [/pentium\s*(?:iii|3)\b/g, () => 1.5],
  [/pentium/g, () => 6],
  [/celeron/g, () => 8],
];

/** Score d'un processeur nommé (matériel détecté). */
export function cpuScore(name: string): number | undefined {
  return bestOf(name, CPU_RULES, 'max');
}

function coresOf(text: string): number | undefined {
  const t = clean(text);
  if (/octa|8[\s-]*(?:core|coeur)|eight[\s-]*core/.test(t)) return 8;
  if (/hexa|six[\s-]*core|6[\s-]*(?:core|coeur)/.test(t)) return 6;
  if (/quad|quadri|4[\s-]*(?:core|coeur)|four[\s-]*core/.test(t)) return 4;
  if (/dual|double[\s-]*coeur|bi[\s-]*coeur|2[\s-]*(?:core|coeur)|two[\s-]*core/.test(t)) return 2;
  return undefined;
}

/* ------------------------------------------------------------------- fiche -- */

function parseLevel(html: string | null | undefined): ReqLevel | undefined {
  if (!html || typeof html !== 'string') return undefined;
  const f = fieldsOf(html);
  const lvl: ReqLevel = {};
  if (f.gpu) {
    const g = bestOf(f.gpu, GPU_RULES, 'min');
    if (g !== undefined) lvl.gpu = g;
    const v = parseVram(f.gpu);
    if (v) lvl.vram = v;
    lvl.gpuText = f.gpu.replace(/\s+/g, ' ').slice(0, 160);
  }
  if (f.cpu) {
    const c = bestOf(f.cpu, CPU_RULES, 'min');
    if (c !== undefined) lvl.cpu = c;
    const k = coresOf(f.cpu);
    if (k) lvl.cores = k;
    lvl.cpuText = f.cpu.replace(/\s+/g, ' ').slice(0, 160);
  }
  const r = parseRam(f.ram);
  if (r) lvl.ram = r;
  return lvl.gpu || lvl.vram || lvl.cpu || lvl.cores || lvl.ram ? lvl : undefined;
}

/** Lit la configuration minimale et recommandée d'une fiche Steam (champ pc_requirements). */
export function parseGameReq(pcRequirements: any): GameReq | null {
  if (!pcRequirements || Array.isArray(pcRequirements)) return null;
  const min = parseLevel(pcRequirements.minimum);
  const rec = parseLevel(pcRequirements.recommended);
  return min || rec ? { ...(min ? { min } : {}), ...(rec ? { rec } : {}) } : null;
}

/* -------------------------------------------------------------- comparaison -- */

const TOL = 0.9; // marge : un composant à 10 % près du demandé est considéré comme suffisant
const meets = (have: number | null | undefined, need: number | undefined) => need === undefined || (have != null && have >= need * TOL);
const go = (mb: number) => (mb >= 1024 ? `${Math.round(mb / 1024)} Go` : `${mb} Mo`);

/** Compare un jeu au matériel de ce PC, composant par composant. */
export function compatOf(req: GameReq | null | undefined, hw: Hardware | null | undefined): CompatResult {
  if (!req || !hw) return { level: 0, parts: [] };
  const parts: CompatPart[] = [];
  const lvl = (have: number | null | undefined, min: number | undefined, rec: number | undefined): CompatLevel => {
    if (have == null) return 0;
    if (min !== undefined && !meets(have, min)) return 1;
    if (rec !== undefined && !meets(have, rec)) return 2;
    return 3;
  };
  const { min = {}, rec = {} } = req;
  if ((min.gpu !== undefined || rec.gpu !== undefined) && hw.gpu)
    parts.push({ part: 'gpu', label: 'Carte graphique', have: hw.gpu.name, min: min.gpuText, rec: rec.gpuText, level: lvl(hw.gpu.score, min.gpu, rec.gpu) });
  if ((min.vram || rec.vram) && hw.gpu?.vramMb)
    parts.push({ part: 'vram', label: 'Mémoire vidéo', have: go(hw.gpu.vramMb), min: min.vram ? go(min.vram) : undefined, rec: rec.vram ? go(rec.vram) : undefined, level: lvl(hw.gpu.vramMb, min.vram, rec.vram) });
  if ((min.cpu !== undefined || rec.cpu !== undefined || min.cores || rec.cores) && hw.cpu) {
    let l: CompatLevel;
    if (min.cpu !== undefined || rec.cpu !== undefined) l = lvl(hw.cpu.score, min.cpu, rec.cpu);
    else l = lvl(hw.cpu.cores, min.cores, rec.cores);
    parts.push({ part: 'cpu', label: 'Processeur', have: hw.cpu.name, min: min.cpuText, rec: rec.cpuText, level: l });
  }
  if ((min.ram || rec.ram) && hw.ramMb)
    parts.push({ part: 'ram', label: 'Mémoire vive', have: go(hw.ramMb), min: min.ram ? go(min.ram) : undefined, rec: rec.ram ? go(rec.ram) : undefined, level: lvl(hw.ramMb, min.ram, rec.ram) });
  const known = parts.filter((p) => p.level > 0);
  const level = known.length ? (Math.min(...known.map((p) => p.level)) as CompatLevel) : 0;
  return { level, parts };
}
