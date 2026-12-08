// Mises à jour automatiques : Atlas consulte les versions publiées sur GitHub (dépôt public, sans clé),
// télécharge la nouvelle version en arrière-plan puis l'installe au redémarrage ou à la fermeture.
import { app } from 'electron';
import { NsisUpdater, type AppUpdater } from 'electron-updater';
import { ElectronAppAdapter } from 'electron-updater/out/ElectronAppAdapter';
import type { UpdateStatus } from '../shared/types';

let status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'dev', current: app.getVersion() };
let onChange: (s: UpdateStatus) => void = () => undefined;
let checking: Promise<unknown> | null = null;
let autoUpdater: AppUpdater;

/** Les versions téléchargées vont dans le dossier de données d'Atlas, pas dans %LOCALAPPDATA% (disque système). */
class DataDirAdapter extends ElectronAppAdapter {
  constructor(private readonly cacheDir: string) {
    super();
  }
  get baseCachePath() {
    return this.cacheDir;
  }
}

function set(patch: Partial<UpdateStatus>) {
  status = { ...status, ...patch };
  onChange(status);
}

export function updateStatus(): UpdateStatus {
  return status;
}

/** Démarre la surveillance : vérification peu après le lancement puis toutes les 3 heures. */
export function initUpdater(cacheDir: string, notify: (s: UpdateStatus) => void) {
  onChange = notify;
  if (!app.isPackaged) return; // pas de mise à jour pour l'instance de développement
  autoUpdater = new NsisUpdater(undefined, new DataDirAdapter(cacheDir));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // si l'on quitte Atlas, la version téléchargée s'installe en silence
  autoUpdater.logger = { info: () => undefined, warn: (m: unknown) => console.warn('[maj]', m), error: (m: unknown) => console.error('[maj]', m) } as any;
  autoUpdater.on('checking-for-update', () => set({ state: 'checking', error: undefined }));
  autoUpdater.on('update-not-available', () => set({ state: 'none', checkedAt: Date.now() }));
  autoUpdater.on('update-available', (i) => set({ state: 'downloading', version: i.version, percent: 0, notes: notesOf(i.releaseNotes), checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => set({ state: 'ready', version: i.version, percent: 100, notes: notesOf(i.releaseNotes) }));
  autoUpdater.on('error', (e) => set({ state: 'error', error: friendly(e), checkedAt: Date.now() }));
  setTimeout(() => checkForUpdate(), 45_000);
  setInterval(() => checkForUpdate(), 3 * 3600_000).unref();
}

export function checkForUpdate(): UpdateStatus {
  if (!app.isPackaged || status.state === 'ready' || status.state === 'downloading' || checking) return status;
  checking = autoUpdater
    .checkForUpdates()
    .catch((e) => set({ state: 'error', error: friendly(e), checkedAt: Date.now() }))
    .finally(() => (checking = null));
  return status;
}

/** Ferme Atlas, installe la nouvelle version sans fenêtre d'installation et relance Atlas. */
export function installUpdate(beforeQuit: () => void) {
  if (status.state !== 'ready') return false;
  beforeQuit();
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
}

function notesOf(n: unknown): string | undefined {
  if (typeof n === 'string') return stripHtml(n);
  if (Array.isArray(n)) return n.map((x) => stripHtml(String(x?.note ?? ''))).join('\n\n');
  return undefined;
}
function stripHtml(s: string) {
  return s
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 2000);
}
function friendly(e: unknown): string {
  const m = String((e as Error)?.message ?? e);
  if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|ERR_INTERNET|net::/i.test(m)) return 'Pas de connexion à GitHub pour le moment.';
  if (/404|latest\.yml/i.test(m)) return 'Aucune version publiée pour le moment.';
  return m.split('\n')[0].slice(0, 160);
}
