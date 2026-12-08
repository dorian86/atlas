// Import de bibliothèques : Steam (profil public ou installation locale),
// Epic Games Launcher et GOG Galaxy (jeux installés).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { steamPublicLibrary } from '../sources/steam';

const pexec = promisify(execFile);

export interface OwnedGame {
  source: 'steam' | 'epic' | 'gog';
  appid?: number;
  name: string;
  playtime?: number; // minutes
  installed?: boolean;
}

/** Mini-parseur VDF (format clé/valeur de Valve). */
export function parseVdf(text: string): any {
  const root: any = {};
  const stack: any[] = [root];
  const re = /"((?:[^"\\]|\\.)*)"|\{|\}/g;
  let key: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const cur = stack[stack.length - 1];
    if (m[0] === '{') {
      const obj = {};
      if (key != null) cur[key] = obj;
      stack.push(obj);
      key = null;
    } else if (m[0] === '}') {
      stack.pop();
      key = null;
    } else {
      const s = m[1].replace(/\\\\/g, '\\');
      if (key == null) key = s;
      else {
        cur[key] = s;
        key = null;
      }
    }
  }
  return root;
}

async function regQuery(key: string, value: string): Promise<string | null> {
  try {
    const { stdout } = await pexec('reg', ['query', key, '/v', value], { windowsHide: true });
    const m = stdout.match(new RegExp(`${value}\\s+REG_\\w+\\s+(.+)`));
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

export async function findSteamPath(): Promise<string | null> {
  const p = (await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath')) ?? (await regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'));
  const candidates = [p, 'C:/Program Files (x86)/Steam', 'C:/Program Files/Steam'].filter(Boolean) as string[];
  for (const c of candidates) if (fs.existsSync(path.join(c, 'steamapps'))) return c;
  return null;
}

/** Jeux installés + jeux joués sur ce PC (localconfig.vdf). */
export async function steamLocalLibrary(): Promise<OwnedGame[]> {
  const steam = await findSteamPath();
  if (!steam) throw new Error('Installation Steam introuvable sur ce PC.');
  const out = new Map<number, OwnedGame>();
  const libs = new Set<string>([path.join(steam, 'steamapps')]);
  try {
    const vdf = parseVdf(fs.readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8'));
    const lf = vdf.libraryfolders ?? vdf.LibraryFolders ?? {};
    for (const v of Object.values<any>(lf)) {
      const p = typeof v === 'string' ? v : v?.path;
      if (p) libs.add(path.join(p, 'steamapps'));
    }
  } catch {
    /* ignore */
  }
  for (const lib of libs) {
    let files: string[] = [];
    try {
      files = fs.readdirSync(lib).filter((f) => /^appmanifest_\d+\.acf$/.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      try {
        const st = parseVdf(fs.readFileSync(path.join(lib, f), 'utf8')).AppState;
        const appid = Number(st?.appid);
        if (appid) out.set(appid, { source: 'steam', appid, name: st.name, installed: true });
      } catch {
        /* ignore */
      }
    }
  }
  // temps de jeu de chaque compte connecté sur ce PC
  try {
    const ud = path.join(steam, 'userdata');
    for (const user of fs.readdirSync(ud)) {
      const cfg = path.join(ud, user, 'config', 'localconfig.vdf');
      if (!fs.existsSync(cfg)) continue;
      const v = parseVdf(fs.readFileSync(cfg, 'utf8'));
      const apps = v?.UserLocalConfigStore?.Software?.Valve?.Steam?.apps ?? v?.UserLocalConfigStore?.Software?.valve?.Steam?.apps ?? {};
      for (const [id, a] of Object.entries<any>(apps)) {
        const appid = Number(id);
        if (!appid) continue;
        const playtime = Number(a?.Playtime ?? a?.playtime ?? 0);
        const prev = out.get(appid);
        if (prev) prev.playtime = Math.max(prev.playtime ?? 0, playtime);
        else if (playtime > 0 || a?.LastPlayed) out.set(appid, { source: 'steam', appid, name: '', playtime });
      }
    }
  } catch {
    /* ignore */
  }
  return [...out.values()];
}

/** Compte Steam connecté sur ce PC (le plus récent), lu dans loginusers.vdf : aucun mot de passe n'est lu. */
export async function steamLocalAccount(): Promise<string | null> {
  const steam = await findSteamPath();
  if (!steam) return null;
  try {
    const users = parseVdf(fs.readFileSync(path.join(steam, 'config', 'loginusers.vdf'), 'utf8')).users ?? {};
    const list = Object.entries<any>(users)
      .filter(([id]) => /^\d{17}$/.test(id))
      .map(([id, u]) => ({ id, recent: u?.MostRecent === '1' || u?.mostrecent === '1', ts: Number(u?.Timestamp ?? u?.timestamp ?? 0) }))
      .sort((a, b) => Number(b.recent) - Number(a.recent) || b.ts - a.ts);
    return list[0]?.id ?? null;
  } catch {
    return null;
  }
}

export async function steamOnlineLibrary(profile: string): Promise<OwnedGame[]> {
  const games = await steamPublicLibrary(profile);
  return games.map((g) => ({ source: 'steam', appid: g.appid, name: g.name, playtime: g.playtime }));
}

export function epicInstalled(): OwnedGame[] {
  const dir = 'C:/ProgramData/Epic/EpicGamesLauncher/Data/Manifests';
  const out: OwnedGame[] = [];
  try {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.item'))) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (j.DisplayName && !j.bIsIncompleteInstall && (j.AppCategories ?? []).includes('games')) out.push({ source: 'epic', name: j.DisplayName, installed: true });
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* pas d'Epic */
  }
  return out;
}

export async function gogInstalled(): Promise<OwnedGame[]> {
  try {
    const { stdout } = await pexec('reg', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s', '/v', 'gameName'], { windowsHide: true, maxBuffer: 4_000_000 });
    return [...stdout.matchAll(/gameName\s+REG_SZ\s+(.+)/g)].map((m) => ({ source: 'gog' as const, name: m[1].trim(), installed: true }));
  } catch {
    return [];
  }
}
