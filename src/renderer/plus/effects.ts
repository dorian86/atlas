// Effets d'Atlas+ pilotés par le pointeur, posés une seule fois sur la fenêtre (délégation) :
// - cartes de jeu inclinées en 3D avec un reflet qui suit la souris ;
// - halo lumineux sur les bords des panneaux au passage du curseur ;
// - parallaxe des grandes images (accueil, fiche) ;
// - lueur douce qui accompagne le curseur ;
// - gerbe d'étincelles quand on ajoute un favori, une note, un jeu à découvrir.
// Une seule mise à jour par image (requestAnimationFrame), sur le seul élément survolé.

const SPOT = '.panel, .foryou, .example, .where-row, .understood, .mood, .coll, .epic-card';
const reduced = () => document.documentElement.classList.contains('reduce-motion');

export function installPlusEffects(): () => void {
  const light = document.createElement('div');
  light.className = 'plus-light';
  document.body.appendChild(light);

  let last: PointerEvent | null = null;
  let raf = 0;
  let card: HTMLElement | null = null;
  let art: HTMLElement | null = null;
  let spot: HTMLElement | null = null;
  let hero: HTMLElement | null = null;

  const clearCard = () => {
    if (art) for (const p of ['--rx', '--ry', '--gx', '--gy']) art.style.removeProperty(p);
    card = art = null;
  };
  const clearSpot = () => {
    spot?.style.removeProperty('--mx');
    spot?.style.removeProperty('--my');
    spot = null;
  };
  const clearHero = () => {
    hero?.style.removeProperty('--px');
    hero?.style.removeProperty('--py');
    hero = null;
  };

  const frame = () => {
    raf = 0;
    const e = last;
    if (!e) return;
    light.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    const t = e.target as Element | null;
    if (!t?.closest) return;

    // carte inclinée
    const c = t.closest('.gcard') as HTMLElement | null;
    if (c !== card) {
      clearCard();
      card = c;
      art = (c?.querySelector('.art') as HTMLElement) ?? null;
    }
    if (art && !reduced()) {
      const r = art.getBoundingClientRect();
      const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      art.style.setProperty('--rx', `${((0.5 - py) * 11).toFixed(2)}deg`);
      art.style.setProperty('--ry', `${((px - 0.5) * 13).toFixed(2)}deg`);
      art.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
      art.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
    }

    // halo des panneaux
    const s = t.closest(SPOT) as HTMLElement | null;
    if (s !== spot) {
      clearSpot();
      spot = s;
    }
    if (spot) {
      const r = spot.getBoundingClientRect();
      spot.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`);
      spot.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`);
    }

    // parallaxe des grandes images
    const h = t.closest('.hero, .game-hero') as HTMLElement | null;
    if (h !== hero) {
      clearHero();
      hero = h;
    }
    if (hero && !reduced()) {
      const r = hero.getBoundingClientRect();
      hero.style.setProperty('--px', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      hero.style.setProperty('--py', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    }
  };

  const onMove = (e: PointerEvent) => {
    last = e;
    light.classList.add('on');
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const onOut = (e: PointerEvent) => {
    if (e.relatedTarget) return;
    // le pointeur quitte la fenêtre
    light.classList.remove('on');
    clearCard();
    clearSpot();
    clearHero();
  };
  const onClick = (e: MouseEvent) => {
    if (reduced()) return;
    const b = (e.target as Element)?.closest?.('.qbtn, .stars button, .btn, .plus-switch') as HTMLElement | null;
    if (!b || (b as HTMLButtonElement).disabled) return;
    if (b.classList.contains('qbtn')) {
      // on n'applaudit que l'ajout (favori, à découvrir), pas le retrait ni « ne plus proposer »
      if (b.classList.contains('on') || b.title.startsWith('Ne plus')) return;
      burst(e.clientX, e.clientY, 16, 58);
    } else if (b.closest('.stars')) burst(e.clientX, e.clientY, 12, 44);
    else if (b.classList.contains('primary')) burst(e.clientX, e.clientY, 10, 46);
  };

  addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerout', onOut);
  addEventListener('click', onClick, { capture: true });
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerout', onOut);
    removeEventListener('click', onClick, { capture: true } as any);
    clearCard();
    clearSpot();
    clearHero();
    light.remove();
  };
}

const COLORS = ['#ffe3a6', '#ffc86b', '#fff6e0', '#ff9fc8', '#a9c4ff'];

/** Gerbe d'étincelles (éléments DOM éphémères, animés par le compositeur). */
export function burst(x: number, y: number, n = 14, dist = 50) {
  const box = document.createElement('div');
  box.className = 'plus-burst';
  box.style.left = `${x}px`;
  box.style.top = `${y}px`;
  const ring = document.createElement('i');
  ring.className = 'ring';
  box.appendChild(ring);
  ring.animate([{ transform: 'translate(-50%,-50%) scale(0.2)', opacity: 0.9 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: 600, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
  for (let i = 0; i < n; i++) {
    const p = document.createElement('span');
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
    const d = dist * (0.55 + Math.random() * 0.6);
    const size = 3 + Math.random() * 4;
    p.style.width = p.style.height = `${size}px`;
    p.style.background = COLORS[i % COLORS.length];
    p.style.boxShadow = `0 0 ${size * 2}px ${COLORS[i % COLORS.length]}`;
    if (i % 3 === 0) p.className = 'star';
    box.appendChild(p);
    p.animate(
      [
        { transform: 'translate(-50%,-50%) scale(1) rotate(0deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(0.2) rotate(${Math.random() * 180}deg)`, opacity: 0 },
      ],
      { duration: 620 + Math.random() * 380, easing: 'cubic-bezier(.15,.75,.3,1)', fill: 'forwards' },
    );
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 1100);
}
