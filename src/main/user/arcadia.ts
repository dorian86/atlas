// Connexion à Arcadia (le lanceur de jeux de l'utilisateur) : lecture seule de sa bibliothèque
// (%APPDATA%\Arcadia\library.json). Arcadia connaît tous les jeux du PC, quel que soit le lanceur,
// avec le temps de jeu réel, les sessions, les favoris, le statut (terminé, abandonné…) et la note.
// Atlas ne modifie jamais ce fichier.
import fs from 'node:fs';
import path from 'node:path';

export interface ArcadiaGame {
  name: string;
  appid: number | null;
  store: string;
  playtime: number; // minutes
  favorite: boolean;
  status: 'none' | 'backlog' | 'playing' | 'finished' | 'abandoned';
  rating: number | null; // 1..5
  lastPlayed: number | null; // ms
  installed: boolean;
  sessions: number;
  recentMinutes: number; // temps joué ces 30 derniers jours
}

export function arcadiaLibraryPath(appData: string) {
  return path.join(appData, 'Arcadia', 'library.json');
}

export function arcadiaInfo(file: string): { found: boolean; mtime: number } {
  try {
    return { found: true, mtime: fs.statSync(file).mtimeMs };
  } catch {
    return { found: false, mtime: 0 };
  }
}

const STATUS: Record<string, ArcadiaGame['status']> = {
  Backlog: 'backlog', Playing: 'playing', Finished: 'finished', Abandoned: 'abandoned',
};

/** Lit la bibliothèque d'Arcadia. Arcadia peut être en train d'écrire le fichier : on réessaie un peu. */
export async function readArcadiaLibrary(file: string): Promise<ArcadiaGame[]> {
  let data: any = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 4 && !data; attempt++) {
    try {
      data = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  if (!data) {
    if ((lastErr as any)?.code === 'ENOENT') throw new Error('Arcadia n’est pas installé sur ce PC (bibliothèque introuvable).');
    throw new Error('La bibliothèque d’Arcadia n’a pas pu être lue.');
  }
  const games: any[] = Array.isArray(data) ? data : data.Games ?? [];
  const now = Date.now();
  const out: ArcadiaGame[] = [];
  for (const g of games) {
    if (!g || typeof g.Name !== 'string' || !g.Name.trim()) continue;
    if (g.Store === 'Emulator' || g.Console) continue; // jeux de consoles émulées : hors du catalogue PC
    if (g.IsHidden) continue; // l'utilisateur les a écartés de sa bibliothèque
    const sessions: { Start: string; Seconds: number }[] = Array.isArray(g.Sessions) ? g.Sessions : [];
    let recent = 0;
    for (const s of sessions) {
      const t = Date.parse(s.Start);
      if (t && now - t < 30 * 86400_000) recent += (s.Seconds ?? 0) / 60;
    }
    const last = g.LastPlayedAt ? Date.parse(g.LastPlayedAt) : NaN;
    out.push({
      name: g.Name.trim(),
      appid: Number.isInteger(g.SteamAppId) && g.SteamAppId > 0 ? g.SteamAppId : null,
      store: String(g.Store ?? ''),
      playtime: Math.round(Math.max(0, Number(g.PlayTimeSeconds) || 0) / 60),
      favorite: !!g.IsFavorite,
      status: STATUS[g.Status] ?? 'none',
      rating: Number(g.Rating) >= 1 && Number(g.Rating) <= 5 ? Number(g.Rating) : null,
      lastPlayed: Number.isFinite(last) && last > 0 ? last : null,
      installed: !g.IsNotInstalled,
      sessions: sessions.length,
      recentMinutes: Math.round(recent),
    });
  }
  return out;
}
