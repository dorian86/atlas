// Ciel d'Atlas+ dessiné hors du fil principal (OffscreenCanvas) : les images partent directement
// vers le compositeur, sans recalcul de la page (18 000 éléments) à chaque image.
// Nébuleuses en dérive lente, étoiles sur trois profondeurs (parallaxe souris et défilement),
// scintillement, étoiles filantes, hyper-espace à l'activation d'Atlas+.

export {};

interface Star { x: number; y: number; z: number; r: number; tw: number; ph: number; s: number }
interface Shoot { x: number; y: number; vx: number; vy: number; t: number; life: number }
type Msg =
  | { type: 'init'; canvas: OffscreenCanvas; w: number; h: number; dpr: number; still: boolean; ambient: string; warp?: { x: number; y: number } }
  | { type: 'resize'; w: number; h: number; dpr: number }
  | { type: 'pointer'; x: number; y: number }
  | { type: 'scroll'; y: number }
  | { type: 'ambient'; rgb: string }
  | { type: 'visible'; on: boolean }
  | { type: 'still'; on: boolean };

// cadence adaptative : ciel calme à 12 images/s au repos, fluide (40) dès que quelque chose bouge
const IDLE_MS = 1000 / 12;
const ACTIVE_MS = 1000 / 40;
let lastInput = 0;
const WARP_MS = 1500;

let cv: OffscreenCanvas;
let ctx: OffscreenCanvasRenderingContext2D;
let w = 0, h = 0, dpr = 1;
let still = false, visible = true;
let ambient = '246, 180, 76';
let stars: Star[] = [];
const shoots: Shoot[] = [];
let mx = 0, my = 0, tx = 0, ty = 0;
let scroll = 0, scrollT = 0;
let timer = 0, raf = 0, nextShoot = performance.now() + 2500;
let warp = { x: 0, y: 0, at: -1e9 };
let sprites: OffscreenCanvas[] = [];

const rafFn: ((cb: (t: number) => void) => number) | undefined = (self as any).requestAnimationFrame?.bind(self);

function sprite(rgb: string, size = 32) {
  const c = new OffscreenCanvas(size, size);
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, `rgba(${rgb},1)`);
  grd.addColorStop(0.18, `rgba(${rgb},0.85)`);
  grd.addColorStop(0.45, `rgba(${rgb},0.18)`);
  grd.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

function seed() {
  const n = Math.max(140, Math.min(380, Math.round((w * h) / 6500)));
  stars = Array.from({ length: n }, () => {
    const z = Math.pow(Math.random(), 1.8); // beaucoup d'étoiles lointaines, peu de proches
    const k = Math.random();
    return { x: Math.random() * w, y: Math.random() * h, z, r: 0.35 + z * 1.6, tw: 0.4 + Math.random() * 1.8, ph: Math.random() * 6.28, s: k < 0.62 ? 0 : k < 0.82 ? 1 : k < 0.95 ? 2 : 3 };
  });
}

function resize(nw: number, nh: number, ndpr: number) {
  w = nw;
  h = nh;
  dpr = Math.min(1, ndpr || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  seed();
}

function nebula(cx: number, cy: number, r: number, rgb: string, a: number) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(0.55, `rgba(${rgb},${a * 0.28})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(Math.max(0, cx - r), Math.max(0, cy - r), Math.min(w, cx + r) - Math.max(0, cx - r), Math.min(h, cy + r) - Math.max(0, cy - r));
}

function draw(now: number) {
  mx += (tx - mx) * 0.06;
  my += (ty - my) * 0.06;
  scroll += (scrollT - scroll) * 0.12;
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'lighter';

  // nébuleuses (couleur de l'image d'ambiance, violet, bleu-vert) en dérive très lente
  const vw = w / 100, vh = h / 100, k = now / 1000;
  const drift = (i: number) => {
    const a = k / (23 + i * 7), b = k / (29 + i * 5);
    return { dx: Math.sin(a + i) * 4 * vw - mx * 10, dy: Math.cos(b + i * 2) * 3.5 * vh - my * 8, sc: 1.06 + Math.sin(a * 0.7 + i) * 0.08 };
  };
  let d = drift(0);
  nebula(19.5 * vw + d.dx, 3.5 * vw + d.dy, 37.5 * vw * d.sc, ambient, 0.24);
  d = drift(1);
  nebula(w - 9 * vw + d.dx, 4 * vh + 31 * vw + d.dy, 31 * vw * d.sc, '126, 92, 255', 0.19);
  d = drift(2);
  nebula(51 * vw + d.dx, h + 7 * vw + d.dy, 29 * vw * d.sc, '70, 200, 230', 0.1);

  const wt = (now - warp.at) / WARP_MS;
  const we = wt >= 0 && wt < 1 ? Math.sin(Math.PI * Math.min(1, wt * 1.15)) ** 1.4 : 0; // intensité 0 → 1 → 0
  for (const s of stars) {
    const depth = 0.15 + s.z;
    let x = s.x - mx * 26 * depth;
    const y = (((s.y - my * 18 * depth - scroll * 0.05 * depth) % h) + h) % h;
    x = ((x % w) + w) % w;
    const tw = still ? 0.85 : 0.55 + 0.45 * Math.sin(now * 0.001 * s.tw + s.ph);
    const a = Math.min(1, (0.25 + s.z * 0.85) * tw);
    if (we > 0.01) {
      // hyper-espace : les étoiles fuient le point d'origine en traînées
      const dx = x - warp.x, dy = y - warp.y;
      const push = 1 + we * 0.9;
      const px = warp.x + dx * push, py = warp.y + dy * push;
      const len = we * (0.18 + s.z * 0.5);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = `rgba(255,${230 - s.s * 20},${200 + s.s * 15},${Math.min(1, a + we * 0.5)})`;
      ctx.lineWidth = s.r * (1 + we);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - dx * len, py - dy * len);
      ctx.stroke();
      continue;
    }
    ctx.globalAlpha = a;
    if (s.r < 0.9) {
      ctx.fillStyle = s.s === 1 ? '#cdd9ff' : s.s === 2 ? '#ffe2b0' : '#fff8ee';
      ctx.fillRect(x, y, s.r * 1.4, s.r * 1.4);
    } else {
      const size = s.r * 7;
      ctx.drawImage(sprites[s.s], x - size / 2, y - size / 2, size, size);
    }
  }
  ctx.globalAlpha = 1;

  // étoiles filantes
  if (!still && now > nextShoot) {
    const fromLeft = Math.random() < 0.5;
    const ang = 0.35 + Math.random() * 0.3;
    const sp = 0.9 + Math.random() * 0.6;
    shoots.push({ x: fromLeft ? Math.random() * w * 0.6 : w * 0.4 + Math.random() * w * 0.6, y: Math.random() * h * 0.45, vx: Math.cos(ang) * sp * (fromLeft ? 1 : -1), vy: Math.sin(ang) * sp, t: now, life: 900 + Math.random() * 500 });
    nextShoot = now + 4500 + Math.random() * 9000;
  }
  for (let i = shoots.length - 1; i >= 0; i--) {
    const sh = shoots[i];
    const q = (now - sh.t) / sh.life;
    if (q >= 1) {
      shoots.splice(i, 1);
      continue;
    }
    const dist = (now - sh.t) * 0.9;
    const hx = sh.x + sh.vx * dist, hy = sh.y + sh.vy * dist;
    const tail = 140 + 60 * Math.sin(q * Math.PI);
    const ex = hx - sh.vx * tail, ey = hy - sh.vy * tail;
    const fade = Math.sin(q * Math.PI);
    const g = ctx.createLinearGradient(hx, hy, ex, ey);
    g.addColorStop(0, `rgba(255,246,225,${0.95 * fade})`);
    g.addColorStop(0.3, `rgba(255,205,140,${0.4 * fade})`);
    g.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.globalAlpha = fade;
    ctx.drawImage(sprites[0], hx - 7, hy - 7, 14, 14);
    ctx.globalAlpha = 1;
  }
  ctx.globalCompositeOperation = 'source-over';
}

function frame(now: number) {
  raf = 0;
  if (!visible) return;
  draw(now);
  schedule();
}

function schedule() {
  if (still || !visible || raf || timer) return;
  // pleine fréquence pendant l'hyper-espace ; 40 images/s quand la souris bouge, au défilement
  // ou pendant une étoile filante ; 12 images/s sinon (le scintillement reste doux)
  const now = performance.now();
  const active = now - lastInput < 900 || shoots.length > 0 || Math.abs(tx - mx) + Math.abs(ty - my) > 0.004 || Math.abs(scrollT - scroll) > 0.5;
  if (rafFn && now - warp.at < WARP_MS) raf = rafFn(frame);
  else
    timer = setTimeout(() => {
      timer = 0;
      if (rafFn) raf = rafFn(frame);
      else frame(performance.now());
    }, active ? ACTIVE_MS : IDLE_MS) as unknown as number;
}

/** une interaction pendant une attente longue : on avance l'image suivante */
function wake() {
  if (timer && !raf) {
    clearTimeout(timer);
    timer = 0;
    schedule();
  }
}

function stop() {
  clearTimeout(timer);
  if (raf) (self as any).cancelAnimationFrame?.(raf);
  timer = raf = 0;
}

self.onmessage = (e: MessageEvent<Msg>) => {
  const m = e.data;
  switch (m.type) {
    case 'init':
      cv = m.canvas;
      ctx = cv.getContext('2d')!;
      sprites = [sprite('255,248,235'), sprite('190,210,255'), sprite('255,214,150'), sprite('255,190,225')];
      still = m.still;
      ambient = m.ambient || ambient;
      resize(m.w, m.h, m.dpr);
      if (m.warp) warp = { x: m.warp.x, y: m.warp.y, at: performance.now() + 40 };
      draw(performance.now());
      schedule();
      break;
    case 'resize':
      resize(m.w, m.h, m.dpr);
      draw(performance.now());
      break;
    case 'pointer':
      tx = m.x;
      ty = m.y;
      lastInput = performance.now();
      wake();
      break;
    case 'scroll':
      scrollT = m.y;
      lastInput = performance.now();
      wake();
      break;
    case 'ambient':
      ambient = m.rgb;
      if (still) draw(performance.now());
      break;
    case 'visible':
      visible = m.on;
      if (visible) schedule();
      else stop();
      break;
    case 'still':
      still = m.on;
      if (still) {
        stop();
        draw(performance.now());
      } else schedule();
      break;
  }
};
