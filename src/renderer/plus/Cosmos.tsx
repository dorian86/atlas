// Fond d'Atlas+ : le ciel est dessiné par un worker (cosmos.worker.ts) sur un OffscreenCanvas.
// Ici, on ne fait que transmettre la taille de la fenêtre, la souris (parallaxe), le défilement,
// la couleur d'ambiance et la visibilité : aucune image n'est calculée sur le fil de la page.
import { useEffect, useRef } from 'react';
import { warpRequest } from './plus';

const ambientOf = () => getComputedStyle(document.documentElement).getPropertyValue('--ambient-rgb').trim() || '246, 180, 76';

export function Cosmos({ still }: { still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const worker = useRef<Worker | null>(null);

  useEffect(() => {
    const cv = ref.current!;
    if (!('transferControlToOffscreen' in cv)) return;
    const wk = new Worker(new URL('./cosmos.worker.ts', import.meta.url), { type: 'module' });
    worker.current = wk;
    const off = cv.transferControlToOffscreen();
    // l'activation d'Atlas+ vient de demander l'hyper-espace
    const warp = performance.now() - warpRequest.at < 1200 ? { x: warpRequest.x, y: warpRequest.y } : undefined;
    wk.postMessage({ type: 'init', canvas: off, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, still, ambient: ambientOf(), warp }, [off]);

    let lastPtr = 0;
    const onMove = (e: PointerEvent) => {
      const t = performance.now();
      if (t - lastPtr < 40) return; // la parallaxe est lissée côté worker
      lastPtr = t;
      wk.postMessage({ type: 'pointer', x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 });
    };
    const onScroll = (e: Event) => {
      const t = e.target as HTMLElement;
      if (t?.classList?.contains('main-scroll')) wk.postMessage({ type: 'scroll', y: t.scrollTop });
    };
    const onResize = () => wk.postMessage({ type: 'resize', w: innerWidth, h: innerHeight, dpr: devicePixelRatio });
    const onVis = () => wk.postMessage({ type: 'visible', on: !document.hidden });
    // la couleur d'ambiance suit l'image du jeu mis en avant
    let amb = ambientOf();
    const mo = new MutationObserver(() => {
      const a = ambientOf();
      if (a !== amb) wk.postMessage({ type: 'ambient', rgb: (amb = a) });
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

    addEventListener('pointermove', onMove, { passive: true });
    addEventListener('scroll', onScroll, { capture: true, passive: true });
    addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      wk.terminate();
      worker.current = null;
      mo.disconnect();
      removeEventListener('pointermove', onMove);
      removeEventListener('scroll', onScroll, { capture: true } as any);
      removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVis);
    };
    // le canevas transféré ne peut l'être qu'une fois : « still » est relayé à part
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    worker.current?.postMessage({ type: 'still', on: still });
  }, [still]);

  return (
    <div className="cosmos" aria-hidden>
      <canvas ref={ref} />
      <div className="cosmos-vignette" />
    </div>
  );
}
