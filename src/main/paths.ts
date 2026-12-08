// Résolution du dossier de données. Priorité :
// 1. variable ATLAS_DATA_DIR (développement ; LANTERNE_DATA_DIR accepté, ancien nom)
// 2. fichier atlas.config.json à côté de l'exécutable ({ "dataDir": "E:\\..." })
// 3. dossier « AtlasData » à côté du dossier d'installation (même disque que l'appli).
//    L'application s'appelait Lanterne : un ancien dossier « LanterneData » est repris tel quel.
import fs from 'node:fs';
import path from 'node:path';

export function resolveDataDir(exePath: string, isPackaged: boolean, fallback: string): string {
  const env = process.env.ATLAS_DATA_DIR || process.env.LANTERNE_DATA_DIR;
  if (env) return ensure(env);
  const exeDir = path.dirname(exePath);
  if (isPackaged) {
    for (const name of ['atlas.config.json', 'lanterne.config.json']) {
      try {
        const cfg = JSON.parse(fs.readFileSync(path.join(exeDir, name), 'utf8'));
        if (cfg?.dataDir) return ensure(cfg.dataDir);
      } catch {
        /* pas de fichier de config */
      }
    }
    try {
      const target = path.join(path.dirname(exeDir), 'AtlasData');
      const old = path.join(path.dirname(exeDir), 'LanterneData');
      if (!fs.existsSync(target) && fs.existsSync(old)) {
        try {
          fs.renameSync(old, target);
        } catch {
          return ensure(old); // dossier verrouillé : on continue avec l'ancien
        }
      }
      return ensure(target);
    } catch {
      return ensure(fallback);
    }
  }
  return ensure(path.resolve('.data-dev'));
}

function ensure(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  for (const sub of ['images', 'models', 'electron', 'backups']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  return dir;
}

export const dataPaths = (dir: string) => ({
  root: dir,
  catalog: path.join(dir, 'catalogue.db'),
  user: path.join(dir, 'utilisateur.db'),
  images: path.join(dir, 'images'),
  models: path.join(dir, 'models'),
  electron: path.join(dir, 'electron'),
  backups: path.join(dir, 'backups'),
  keys: path.join(dir, 'cles.bin'),
});
