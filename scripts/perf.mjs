// Mesure la fluidité : images par seconde pendant un défilement à la molette, et durée des changements de page.
// Usage : node scripts/perf.mjs "<js de navigation>" [libellé]
const [js = '', label = js] = process.argv.slice(2);
const port = process.env.CDP_PORT ?? 9223;
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const k = ++id; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// 1) navigation : temps jusqu'à ce que le thread principal redevienne calme
await ev(`window.__perf={lt:0,ltMax:0};new PerformanceObserver(l=>{for(const e of l.getEntries()){__perf.lt+=e.duration;__perf.ltMax=Math.max(__perf.ltMax,e.duration)}}).observe({type:'longtask',buffered:false});1`);
const nav = await ev(`(async()=>{const t0=performance.now();${js};let last=performance.now(),quiet=0;await new Promise(res=>{const f=()=>{const n=performance.now();if(n-last<20)quiet+=n-last;else quiet=0;last=n;if(quiet>500||n-t0>8000)res();else requestAnimationFrame(f)};requestAnimationFrame(f)});return Math.round(performance.now()-t0-500)})()`);
const navLt = await ev(`({lt:Math.round(__perf.lt),max:Math.round(__perf.ltMax)})`);
await wait(1500);
// 2) défilement : 40 crans de molette sur ~2,4 s, intervalles entre images
await ev(`window.__fr=[];window.__frOn=true;(function f(t){if(!window.__frOn)return;__fr.push(t);requestAnimationFrame(f)})(performance.now());__perf.lt=0;__perf.ltMax=0;1`);
for (let i = 0; i < 40; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 1100, y: 600, deltaX: 0, deltaY: i < 20 ? 100 : -100 }); await wait(60); }
await wait(400);
const fr = await ev(`(()=>{window.__frOn=false;const d=[];for(let i=1;i<__fr.length;i++)d.push(__fr[i]-__fr[i-1]);d.sort((a,b)=>a-b);const tot=__fr[__fr.length-1]-__fr[0];return {fps:Math.round(d.length/(tot/1000)),p95:Math.round(d[Math.floor(d.length*0.95)]),max:Math.round(d[d.length-1]),janky:d.filter(x=>x>34).length,lt:Math.round(__perf.lt)}})()`);
console.log(`${label.padEnd(34)} navigation ${String(nav).padStart(5)} ms (tâches longues ${navLt.lt} ms, max ${navLt.max})  |  défilement ${fr.fps} img/s, p95 ${fr.p95} ms, max ${fr.max} ms, saccades ${fr.janky}, tâches longues ${fr.lt} ms`);
process.exit(0);
