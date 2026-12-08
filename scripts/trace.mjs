// Trace du rendu pendant un défilement : temps par étape (style, mise en page, peinture, composition…).
// Usage : node scripts/trace.mjs "<js de navigation>" [durée ms]
const [js = '', dur = '2500'] = process.argv.slice(2);
const port = process.env.CDP_PORT ?? 9223;
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const events = []; let done;
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Tracing.dataCollected') events.push(...m.params.value); if (m.method === 'Tracing.tracingComplete') done(); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const k = ++id; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (js) { await send('Runtime.evaluate', { expression: js }); await wait(3000); }
await send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink,cc,gpu,viz', transferMode: 'ReportEvents' });
const t0 = Date.now(); let i = 0;
while (Date.now() - t0 < +dur) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 1100, y: 600, deltaX: 0, deltaY: i++ % 30 < 15 ? 100 : -100 }); await wait(60); }
const fin = new Promise((r) => (done = r));
await send('Tracing.end');
await fin;
const agg = new Map();
const tn = new Map(); for (const e of events) if (e.ph === "M" && e.name === "thread_name") tn.set(e.tid, e.args.name);
for (const e of events) if (e.ph === "X" && e.dur) { const k = `${e.name} [${tn.get(e.tid) ?? e.tid}]`; const a = agg.get(k) ?? { t: 0, n: 0 }; a.t += e.dur / 1000; a.n++; agg.set(k, a); }
for (const [k, a] of [...agg.entries()].sort((a, b) => b[1].t - a[1].t).slice(0, 25)) console.log(String(Math.round(a.t)).padStart(7), 'ms', String(a.n).padStart(5), 'x ', k);
process.exit(0);
