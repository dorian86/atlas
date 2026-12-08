// Profil CPU du rendu pendant un défilement (diagnostic) : fonctions les plus coûteuses.
// Usage : node scripts/profile.mjs "<js de navigation>" [durée ms]
const [js = '', dur = '3000'] = process.argv.slice(2);
const port = process.env.CDP_PORT ?? 9223;
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const k = ++id; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (js) { await send('Runtime.evaluate', { expression: js }); await wait(3000); }
await send('Profiler.enable');
await send('Profiler.setSamplingInterval', { interval: 200 });
await send('Profiler.start');
const t0 = Date.now();
let i = 0;
while (Date.now() - t0 < +dur) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 1100, y: 600, deltaX: 0, deltaY: i++ % 30 < 15 ? 100 : -100 }); await wait(60); }
const { result } = await send('Profiler.stop');
const p = result.profile;
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const self = new Map();
const dt = p.timeDeltas;
for (let k = 0; k < p.samples.length; k++) {
  const n = byId.get(p.samples[k]);
  const f = n.callFrame;
  const key = `${f.functionName || '(anonyme)'}  ${f.url.split('/').pop()}:${f.lineNumber}`;
  self.set(key, (self.get(key) ?? 0) + (dt[k] ?? 0) / 1000);
}
const total = [...self.values()].reduce((a, b) => a + b, 0);
console.log('total échantillonné', Math.round(total), 'ms');
for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(String(Math.round(v)).padStart(6), 'ms ', k);
process.exit(0);
