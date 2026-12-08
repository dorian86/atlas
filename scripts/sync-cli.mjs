// Lance la synchronisation du catalogue hors de l'interface (tests, maintenance).
// Usage : node scripts/sync-cli.mjs [auto|full] [dossier-données]
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import fs from 'node:fs';

const mode = process.argv[2] ?? 'auto';
const dir = path.resolve(process.argv[3] ?? '.data-dev');
for (const s of ['', 'models', 'images']) fs.mkdirSync(path.join(dir, s), { recursive: true });
const w = new Worker(path.resolve('out/main/syncWorker.js'), {
  workerData: { catalogPath: path.join(dir, 'catalogue.db'), modelsDir: path.join(dir, 'models') },
});
let last = '';
w.on('message', (m) => {
  if (m.type === 'status') {
    const s = m.status;
    const line = `[${new Date().toLocaleTimeString('fr-FR')}] ${s.phase} ${(s.progress * 100).toFixed(0)}% ${s.detail} | jeux=${s.counts.games} emb=${s.counts.embedded} avis=${s.counts.enriched}`;
    if (line !== last) console.log(line);
    last = line;
  } else if (m.type === 'log') console.log('  !', m.msg);
  else if (m.type === 'ready') w.postMessage({ type: 'start', mode, enrich: process.env.ENRICH === '1' });
});
w.on('error', (e) => console.error(e));
