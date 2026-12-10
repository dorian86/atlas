// Petit état global (navigation, réglages, synchro, toasts) sans dépendance.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { Settings, SyncStatus, UserGameState, UpdateStatus } from '../../shared/types';

type Listener = () => void;
function createStore<T>(initial: T) {
  let state = initial;
  const ls = new Set<Listener>();
  return {
    get: () => state,
    set: (patch: Partial<T> | ((s: T) => Partial<T>)) => {
      const p = typeof patch === 'function' ? (patch as (s: T) => Partial<T>)(state) : patch;
      state = { ...state, ...p };
      ls.forEach((l) => l());
    },
    subscribe: (l: Listener) => {
      ls.add(l);
      return () => ls.delete(l);
    },
  };
}

export interface Route {
  page: string;
  params?: Record<string, any>;
  scroll?: number; // position de défilement mémorisée (retour arrière)
  /** choix faits sur la page (jeux, filtres, résultats chargés…), retrouvés par « retour » et « suivant » (usePageState) */
  state?: Record<string, any>;
}

interface AppState {
  route: Route;
  back: Route[];
  forward: Route[];
  settings: Settings | null;
  sync: SyncStatus | null;
  catalogVersion: number;
  userVersion: number;
  ambient: string | null; // image d'arrière-plan dynamique
  toasts: { id: number; text: string; tone?: 'ok' | 'warn' | 'info' }[];
  userCache: Record<number, UserGameState>;
  /** alertes (promos, sorties) pas encore vues */
  alertsUnread: number;
  alertsVersion: number;
  /** mises à jour automatiques d'Atlas */
  update: UpdateStatus | null;
}

export const store = createStore<AppState>({
  route: { page: 'accueil' },
  back: [],
  forward: [],
  settings: null,
  sync: null,
  catalogVersion: 0,
  userVersion: 0,
  ambient: null,
  toasts: [],
  userCache: {},
  alertsUnread: 0,
  alertsVersion: 0,
  update: null,
});

export function useStore<K>(sel: (s: AppState) => K): K {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()));
}

/** La page courante, avec sa position de défilement actuelle (pour y revenir plus tard). */
function currentWithScroll(): Route {
  const r = store.get().route;
  return { ...r, scroll: document.querySelector('.main-scroll')?.scrollTop ?? 0 };
}
export function navigate(page: string, params?: Record<string, any>) {
  const s = store.get();
  if (s.route.page === page && JSON.stringify(s.route.params ?? {}) === JSON.stringify(params ?? {})) return;
  store.set({ route: { page, params }, back: [...s.back.slice(-60), currentWithScroll()], forward: [] });
}
export function goBack() {
  const s = store.get();
  const prev = s.back[s.back.length - 1];
  if (!prev) return;
  store.set({ route: prev, back: s.back.slice(0, -1), forward: [currentWithScroll(), ...s.forward] });
}
export function goForward() {
  const s = store.get();
  const next = s.forward[0];
  if (!next) return;
  store.set({ route: next, back: [...s.back, currentWithScroll()], forward: s.forward.slice(1) });
}
/** Replace la page à la bonne hauteur une fois affichée (attend que le contenu chargé soit assez haut). */
export function restoreScroll(el: HTMLElement | null) {
  if (!el) return;
  const target = store.get().route.scroll ?? 0;
  el.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  if (!target) return;
  const t0 = performance.now();
  const tick = () => {
    if (el.scrollHeight - el.clientHeight >= target || performance.now() - t0 > 1500) {
      el.scrollTo({ top: target, behavior: 'instant' as ScrollBehavior });
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
export const openGame = (id: number) => navigate('jeu', { id });

/*
 * Mémoire des pages. Chaque étape de l'historique porte un petit sac d'état (route.state), partagé par référence
 * entre la route affichée et sa copie dans la pile « retour ». Une page qui range ses choix avec usePageState
 * les retrouve tels quels quand on y revient ; une nouvelle visite (menu, lien) repart d'une page vierge.
 */
type Bag = Record<string, any>;
/** Le sac de la page affichée au moment où elle apparaît (une page en train de partir garde le sien). */
function usePageBag(): { bag: Bag; restored: boolean } {
  return useState(() => {
    const r = store.get().route;
    const bag = (r.state ??= {});
    return { bag, restored: Object.keys(bag).length > 0 };
  })[0];
}
/** Comme useState, mais la valeur est retrouvée quand on revient sur la page par « retour » ou « suivant ». */
export function usePageState<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const { bag } = usePageBag();
  const [v, setV] = useState<T>(() => (key in bag ? bag[key] : typeof initial === 'function' ? (initial as () => T)() : initial));
  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (x) =>
      setV((prev) => {
        const next = typeof x === 'function' ? (x as (p: T) => T)(prev) : x;
        bag[key] = next;
        return next;
      }),
    [bag, key],
  );
  return [v, set];
}
/** Vrai si la page vient d'être retrouvée avec ses choix : elle peut alors éviter de tout recharger. */
export function usePageRestored(): boolean {
  return usePageBag().restored;
}
/**
 * Effet de chargement qui ne se déclenche pas au retour sur une page retrouvée dont les résultats (rangés sous
 * `resultKey` avec usePageState) sont déjà là ; il se déclenche normalement ensuite, dès qu'une dépendance change.
 * Si la page avait été quittée avant la fin du chargement (résultats vides), elle recharge comme d'habitude.
 */
export function useLoadEffect(effect: () => void | (() => void), deps: unknown[], resultKey = 'items') {
  const { bag, restored } = usePageBag();
  const first = useRef(true);
  useEffect(() => {
    const kept = bag[resultKey];
    const skip = first.current && restored && kept != null && (!Array.isArray(kept) || kept.length > 0);
    first.current = false;
    if (skip) return;
    return effect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

let toastId = 0;
export function toast(text: string, tone: 'ok' | 'warn' | 'info' = 'ok') {
  const id = ++toastId;
  store.set((s) => ({ toasts: [...s.toasts, { id, text, tone }] }));
  setTimeout(() => store.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3600);
}

export function setAmbient(url: string | null | undefined) {
  if (store.get().ambient !== (url ?? null)) store.set({ ambient: url ?? null });
}

// accès de diagnostic (console de développement, tests automatisés de l'interface)
// pilotage des tests d’interface (développement uniquement)
if (import.meta.env.DEV) (window as any).__lanterne = { navigate, openGame, store };
