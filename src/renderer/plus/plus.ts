// Atlas+ : l'interface « cosmique » (fond étoilé animé, verre, cartes en relief, lumières).
// Le mode classique reste l'interface légère pour les PC modestes ; Atlas+ s'ajoute par-dessus
// avec la classe html.atlas-plus et quelques composants montés seulement dans ce mode.
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import type { Settings } from '../../shared/types';
import { api } from '../lib/api';
import { store } from '../lib/store';

/** Atlas+ est actif par défaut sur une carte graphique au moins du niveau d'une GTX 1060 (score 90+). */
export function plusOn(s: Settings | null | undefined): boolean {
  if (!s) return false;
  if (typeof s.atlasPlus === 'boolean') return s.atlasPlus;
  return (s.hardware?.gpu?.score ?? 0) >= 90;
}

/** Hyper-espace demandé par la bascule : le fond étoilé le joue dès qu'il est monté. */
export const warpRequest: { x: number; y: number; at: number } = { x: 0, y: 0, at: 0 };

// dernier appui du pointeur : origine de l'animation quand la bascule vient d'ailleurs (Réglages)
let lastPointer = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener('pointerdown', (e) => (lastPointer = { x: e.clientX, y: e.clientY }), { capture: true, passive: true });

// pendant le retour à l'interface classique, le ciel reste monté le temps de s'éteindre
let leaving = false;
const subs = new Set<() => void>();
function setLeaving(v: boolean) {
  leaving = v;
  subs.forEach((f) => f());
}
export function usePlusLeaving() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => leaving,
  );
}

let switching = false;

// calendrier de la métamorphose (ms)
const ON = { sidebar: 250, nav: 450, navStep: 45, topbar: 850, tools: 950, toolStep: 70, content: 1200, perPx: 1, front: 1700, word: 2500, end: 4300 };
const OFF = { sidebar: 650, nav: 480, navStep: 22, topbar: 380, tools: 380, toolStep: 0, content: 0, perPx: 0.3, front: 520, end: 1650 };
const CONTENT = '.main-scroll :is(.gcard, .btn, .chip, .icon-btn, .panel, .foryou, .example, .understood, .mood, .coll, .epic-card, .where-row, .cover, .hero, .game-hero)';

const delayed: HTMLElement[] = [];
function delay(el: Element | null, ms: number) {
  if (!el) return;
  (el as HTMLElement).style.setProperty('--d', `${Math.round(ms)}ms`);
  delayed.push(el as HTMLElement);
}

/** Pose sur chaque élément son retard : le décor d'abord, puis le contenu selon sa distance à l'interrupteur. */
function choreograph(on: boolean, ox: number, oy: number) {
  const t = on ? ON : OFF;
  delay(document.querySelector('.sidebar'), t.sidebar);
  document.querySelectorAll('.sidebar :is(.brand, .nav-item, .sync-mini)').forEach((el, i) => delay(el, t.nav + i * t.navStep));
  delay(document.querySelector('.topbar'), t.topbar);
  document.querySelectorAll('.topbar :is(.icon-btn, .omnibox)').forEach((el, i) => delay(el, t.tools + i * t.toolStep));
  const vw = innerWidth, vh = innerHeight;
  for (const el of document.querySelectorAll(CONTENT)) {
    const r = el.getBoundingClientRect();
    const seen = r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    const d = seen ? Math.hypot(r.left + r.width / 2 - ox, r.top + r.height / 2 - oy) : 0;
    delay(el, t.content + d * t.perPx);
  }
}

/** Active ou désactive Atlas+ : l'interface se transforme progressivement (≈ 4 s à l'aller). */
export function setPlus(on: boolean, from?: HTMLElement | null) {
  if (switching) return;
  const html = document.documentElement;
  const r = from?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : lastPointer.x;
  const y = r ? r.top + r.height / 2 : lastPointer.y;
  const persist = () =>
    api
      .setSettings({ atlasPlus: on })
      .then((settings) => store.set({ settings }))
      .catch(() => undefined);
  const commit = () => flushSync(() => store.set((s) => ({ settings: s.settings ? { ...s.settings, atlasPlus: on } : s.settings })));
  const calm = html.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (calm) {
    html.classList.toggle('atlas-plus', on);
    commit();
    persist();
    return;
  }
  switching = true;
  const t = on ? ON : OFF;
  choreograph(on, x, y);
  html.style.setProperty('--mt', on ? '1' : '0.55');
  html.classList.add('plus-morph');
  getComputedStyle(html).opacity; // fige l'état de départ : les transitions partiront de l'interface actuelle
  if (on) {
    warpRequest.x = x;
    warpRequest.y = y;
    warpRequest.at = performance.now();
    html.classList.add('atlas-plus');
    commit();
    front(x, y, ON.content, ON.front);
    setTimeout(wordmark, ON.word);
  } else {
    setLeaving(true);
    html.classList.remove('atlas-plus');
    commit();
    front(x, y, 0, OFF.front);
    setTimeout(() => setLeaving(false), OFF.end - 120);
  }
  setTimeout(() => {
    html.classList.remove('plus-morph');
    html.style.removeProperty('--mt');
    for (const el of delayed.splice(0)) el.style.removeProperty('--d');
    switching = false;
    persist();
  }, t.end);
}

/** Onde de lumière qui part de l'interrupteur, au rythme où le contenu se transforme. */
function front(x: number, y: number, wait: number, dur: number) {
  const el = document.createElement('div');
  el.className = 'plus-front';
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.animationDuration = `${dur}ms`;
  el.style.animationDelay = `${wait}ms`;
  document.body.append(el);
  setTimeout(() => el.remove(), wait + dur + 100);
}

/** Le nom « Atlas+ » apparaît quand la nouvelle interface est en place. */
function wordmark() {
  const title = document.createElement('div');
  title.className = 'plus-intro';
  title.innerHTML = '<div class="pi-glow"></div><div class="pi-word">Atlas<b>+</b></div>';
  document.body.append(title);
  setTimeout(() => title.remove(), 2300);
}
