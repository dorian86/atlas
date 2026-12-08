// Client HTTP partagé : limitation de débit par hôte, reprises avec attente
// exponentielle, respect de Retry-After, délai d'expiration.

const UA = 'Atlas/0.1 (decouverte de jeux PC; application de bureau)';

interface HostPolicy {
  minIntervalMs: number;
  concurrency: number;
}

const POLICIES: Record<string, HostPolicy> = {
  'api.steampowered.com': { minIntervalMs: 350, concurrency: 2 },
  'store.steampowered.com': { minIntervalMs: 1600, concurrency: 1 },
  'steamcommunity.com': { minIntervalMs: 1500, concurrency: 1 },
  'steamspy.com': { minIntervalMs: 1100, concurrency: 1 },
  'catalog.gog.com': { minIntervalMs: 400, concurrency: 2 },
  'www.cheapshark.com': { minIntervalMs: 1200, concurrency: 1 },
  'query.wikidata.org': { minIntervalMs: 2500, concurrency: 1 },
  'itch.io': { minIntervalMs: 1500, concurrency: 1 },
  'displaycatalog.mp.microsoft.com': { minIntervalMs: 300, concurrency: 2 },
  'catalog.gamepass.com': { minIntervalMs: 500, concurrency: 1 },
  'howlongtobeat.com': { minIntervalMs: 2000, concurrency: 1 },
  default: { minIntervalMs: 250, concurrency: 4 },
};

interface HostState {
  last: number;
  active: number;
  queue: (() => void)[];
  blockedUntil: number;
}
const hosts = new Map<string, HostState>();

function stateFor(host: string): HostState {
  let s = hosts.get(host);
  if (!s) {
    s = { last: 0, active: 0, queue: [], blockedUntil: 0 };
    hosts.set(host, s);
  }
  return s;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function acquire(host: string) {
  const pol = POLICIES[host] ?? POLICIES.default;
  const s = stateFor(host);
  if (s.active >= pol.concurrency) await new Promise<void>((r) => s.queue.push(r));
  s.active++;
  const now = Date.now();
  const wait = Math.max(s.last + pol.minIntervalMs - now, s.blockedUntil - now, 0);
  s.last = now + wait;
  if (wait > 0) await sleep(wait);
}
function release(host: string) {
  const s = stateFor(host);
  s.active--;
  const next = s.queue.shift();
  if (next) next();
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface FetchOpts {
  timeoutMs?: number;
  retries?: number;
  headers?: Record<string, string>;
  method?: string;
  body?: string;
  priority?: 'high' | 'low';
}

export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string> {
  const host = new URL(url).host;
  const retries = opts.retries ?? 3;
  let attempt = 0;
  for (;;) {
    await acquire(host);
    let res: Response | undefined;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30000);
      try {
        res = await fetch(url, {
          method: opts.method ?? 'GET',
          body: opts.body,
          signal: ctrl.signal,
          headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate, br', ...(opts.headers ?? {}) },
        });
      } finally {
        clearTimeout(t);
      }
      if (res.ok) return await res.text();
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after'));
        const backoff = ra > 0 ? ra * 1000 : Math.min(60000, 2000 * 2 ** attempt);
        stateFor(host).blockedUntil = Date.now() + backoff;
        throw new HttpError(res.status, `HTTP ${res.status} sur ${host}`);
      }
      throw new HttpError(res.status, `HTTP ${res.status} sur ${host}`);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 0;
      const retriable = status === 0 || status === 429 || status >= 500;
      if (!retriable || attempt >= retries) throw e;
      attempt++;
      await sleep(Math.min(30000, 1000 * 2 ** attempt));
    } finally {
      release(host);
    }
  }
}

export async function fetchJson<T = any>(url: string, opts: FetchOpts = {}): Promise<T> {
  const txt = await fetchText(url, { ...opts, headers: { Accept: 'application/json', ...(opts.headers ?? {}) } });
  return JSON.parse(txt) as T;
}
