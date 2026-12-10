// Reconstruit l'index du moteur depuis le catalogue, sur un fil à part, et l'écrit sur disque.
// Le moteur n'a ensuite qu'à relire cette copie : il reste disponible pendant toute la reconstruction
// (avant, il était bloqué plusieurs secondes à chaque synchronisation).
import { parentPort, workerData } from 'node:worker_threads';
import { openCatalog } from '../db/catalog';
import { CatalogIndex } from './index';

const { catalogPath, snapshotPath, hideAdult } = workerData as { catalogPath: string; snapshotPath: string; hideAdult: boolean };
const t0 = Date.now();
const db = openCatalog(catalogPath, true);
const idx = new CatalogIndex();
idx.load(db, hideAdult);
db.close();
const bytes = idx.saveSnapshot(snapshotPath, hideAdult);
parentPort?.postMessage({ done: true, ms: Date.now() - t0, n: idx.n, bytes });
