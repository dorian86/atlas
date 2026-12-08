// Interroge le moteur de découverte hors interface (tests, calibrage).
// Usage : node scripts/engine-cli.mjs <méthode> '<json params>' [méthode2 '<json>' ...]
import { Worker } from 'node:worker_threads';
import path from 'node:path';

const dir = path.resolve(process.env.LANTERNE_DATA_DIR ?? '.data-dev');
const w = new Worker(path.resolve('out/main/engineWorker.js'), {
  workerData: { catalogPath: path.join(dir, 'catalogue.db'), userPath: path.join(dir, 'utilisateur.db'), modelsDir: path.join(dir, 'models'), hideAdult: true },
});
const calls = [];
for (let i = 2; i < process.argv.length; i += 2) calls.push([process.argv[i], process.argv[i + 1] ? JSON.parse(process.argv[i + 1]) : undefined]);
let id = 0;
const pending = new Map();
const call = (method, params) => new Promise((res, rej) => { const k = ++id; pending.set(k, { res, rej }); w.postMessage({ id: k, method, params }); });
w.on('message', async (m) => {
  if (m.ready) {
    const t0 = Date.now();
    await call('load');
    console.log(`chargé en ${Date.now() - t0} ms`, JSON.stringify(await call('stats')));
    for (const [method, params] of calls) {
      const t = Date.now();
      try {
        const r = await call(method, params);
        console.log(`\n=== ${method} ${JSON.stringify(params)} (${Date.now() - t} ms)`);
        print(r);
      } catch (e) {
        console.log(`\n=== ${method} ERREUR`, e);
      }
    }
    console.log(`\nmémoire : ${Math.round(process.memoryUsage().rss / 1e6)} Mo`);
    process.exit(0);
  }
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  m.error ? p.rej(m.error) : p.res(m.result);
});
function print(r) {
  const items = Array.isArray(r) ? r : r?.items;
  if (r?.intent) console.log('compris :', JSON.stringify({ s: r.intent.summary, refs: r.intent.references, f: r.intent.filters }), 'mode', r.mode, 'total', r.total);
  if (Array.isArray(items) && items.length && items[0]?.name) {
    for (const g of items.slice(0, 15)) console.log(`  ${String(g.score ?? '').padStart(3)} ${g.name} (${g.reviewPct ?? '-'}% / ${g.reviewCount})  ${(g.reasons ?? []).slice(0, 3).join(' | ')}`);
  } else console.log(JSON.stringify(r, null, 1).slice(0, 2500));
}
