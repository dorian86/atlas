// Diagnostic : envoie une vraie molette souris / un geste tactile via CDP et mesure le défilement.
// Usage : node scripts/cdp-wheel.mjs "<js de navigation>" [x] [y]
const [js = '', X = '1000', Y = '650'] = process.argv.slice(2);
const port = process.env.CDP_PORT ?? 9223;
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const k = ++id; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (js) { await ev(js); await wait(2500); }
const probe = `(()=>{const x=${X},y=${Y};const el=document.elementFromPoint(x,y);const ch=[];let e=el;while(e){const cs=getComputedStyle(e);ch.push(e.tagName.toLowerCase()+'.'+String(e.className).split(' ')[0]+(['auto','scroll'].includes(cs.overflowY)?'[scroll '+e.scrollTop+'/'+(e.scrollHeight-e.clientHeight)+']':'')+(cs.pointerEvents==='none'?'[pe:none]':''));e=e.parentElement}return ch.join(' < ')})()`;
console.log('sous le curseur :', await ev(probe));
const st = `document.querySelector('.main-scroll').scrollTop`;
console.log('avant', await ev(st));
for (let i = 0; i < 5; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: +X, y: +Y, deltaX: 0, deltaY: 120 }); await wait(60); }
await wait(800);
console.log('après molette', await ev(st));
await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: +X, y: +Y }] });
for (let i = 1; i <= 10; i++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: +X, y: +Y - i * 30 }] }); await wait(16); }
await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await wait(800);
console.log('après tactile', await ev(st));
process.exit(0);
