// Pilote l'interface en développement via le protocole de débogage Chrome (port 9223)
// Usage : node scripts/ui-shot.mjs <nom> "<js à évaluer avant capture>" [attente ms]
import fs from 'node:fs';
const [name = 'capture', js = '', wait = '2500'] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT ?? 9223}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
});
const send = (method, params = {}) => new Promise((r) => { const k = ++id; pending.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
await send('Runtime.enable');
if (js) {
  const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) console.log('erreur JS :', r.result.exceptionDetails.exception?.description);
  else if (r.result?.result?.value !== undefined) console.log('valeur :', JSON.stringify(r.result.result.value).slice(0, 2000));
}
await new Promise((r) => setTimeout(r, Number(wait)));
const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
fs.mkdirSync('.shots', { recursive: true });
fs.writeFileSync(`.shots/${name}.jpg`, Buffer.from(shot.result.data, 'base64'));
console.log(`.shots/${name}.jpg`, logs.length ? '\n' + logs.join('\n') : '');
process.exit(0);
