import { useEffect, useRef, useState } from 'react';
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceCenter, type SimulationNodeDatum, type SimulationLinkDatum } from 'd3-force';
import { Orbit, ArrowRight, Crosshair, GitCompareArrows } from 'lucide-react';
import { api } from '../lib/api';
import { img, cx } from '../lib/util';
import { navigate, openGame, setAmbient, store, usePageState, useLoadEffect } from '../lib/store';
import { PageHead, Empty, Loader } from '../components/ui';
import { GamePicker } from './Similar';
import type { GraphNode, GameCard } from '../../shared/types';

type N = GraphNode & SimulationNodeDatum & { r: number; im?: HTMLImageElement };
type L = SimulationLinkDatum<N> & { w: number; label?: string };

export function ConstellationPage({ params }: { params: Record<string, any> }) {
  // jeu au centre et chemin parcouru : retrouvés en revenant d'une fiche
  const [center, setCenter] = usePageState<number | null>('center', params.id ?? null);
  const [data, setData] = useState<{ nodes: N[]; links: L[] } | null>(null);
  const [hover, setHover] = useState<{ n: N; x: number; y: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [trail, setTrail] = usePageState<{ id: number; name: string }[]>('trail', []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const view = useRef({ x: 0, y: 0, k: 1 });

  useLoadEffect(() => {
    if (params.id && params.id !== center) setCenter(params.id);
  }, [params.id], 'center');

  useEffect(() => {
    if (center == null) return;
    let alive = true;
    setLoading(true);
    api.graph(center, 14, 4).then((g) => {
      if (!alive) return;
      const nodes: N[] = g.nodes.map((n) => ({
        ...n,
        r: n.depth === 0 ? 50 : n.depth === 1 ? 24 + (n.score / 100) * 12 : 17,
        ...(n.depth === 0 ? { fx: 0, fy: 0 } : {}),
      }));
      for (const n of nodes) {
        const src = img(n.img.capsule ?? n.img.header);
        if (src) {
          const im = new Image();
          im.src = src;
          n.im = im;
        }
      }
      const c = nodes.find((n) => n.depth === 0);
      if (c) {
        setTrail((t) => (t[t.length - 1]?.id === c.id ? t : [...t.slice(-6), { id: c.id, name: c.name }]));
        setAmbient(c.img.hero ?? c.img.capsule);
      }
      setData({ nodes, links: g.edges.map((e) => ({ source: e.a, target: e.b, w: e.w, label: e.label })) });
      view.current = { x: 0, y: 0, k: 1 };
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [center]);
  useEffect(() => () => setAmbient(null), []);

  // simulation + rendu
  useEffect(() => {
    if (!data || !canvas.current || !wrap.current) return;
    const cv = canvas.current;
    const ctx = cv.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    const resize = () => {
      if (!wrap.current) return;
      cv.width = wrap.current!.clientWidth * dpr;
      cv.height = wrap.current!.clientHeight * dpr;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current);
    const { nodes, links } = data;
    const sim = forceSimulation<N>(nodes)
      .force('link', forceLink<N, L>(links).id((d) => d.id).distance((l) => 70 + (1 - l.w) * 190 + ((l.source as N).r ?? 20) + ((l.target as N).r ?? 20)).strength((l) => 0.25 + l.w * 0.6))
      .force('charge', forceManyBody<N>().strength((d) => (d.depth === 0 ? -1400 : d.depth === 1 ? -480 : -300)))
      .force('collide', forceCollide<N>((d) => d.r + (d.depth <= 1 ? 26 : 12)).iterations(2))
      .force('center', forceCenter(0, 0).strength(0.02))
      .alpha(1)
      .alphaDecay(0.025);
    const reduce = !!store.get().settings?.reduceMotion;
    if (reduce) sim.tick(300);
    let raf = 0;
    let t0 = performance.now();
    manualRef.current = false;
    const fit = (W: number, H: number) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const n of nodes) {
        if (n.x == null || n.depth > 1) continue;
        x0 = Math.min(x0, n.x - n.r); x1 = Math.max(x1, n.x + n.r);
        y0 = Math.min(y0, n.y! - n.r); y1 = Math.max(y1, n.y! + n.r + 22);
      }
      if (!isFinite(x0)) return;
      const k = Math.min(1.2, Math.max(0.5, Math.min((W - 120) / (x1 - x0), (H - 110) / (y1 - y0))));
      const v = view.current;
      const tx = -((x0 + x1) / 2) * k, ty = -((y0 + y1) / 2) * k;
      v.k += (k - v.k) * 0.12; v.x += (tx - v.x) * 0.12; v.y += (ty - v.y) * 0.12;
    };
    const draw = () => {
      const W = cv.width / dpr;
      const H = cv.height / dpr;
      if (!manualRef.current) fit(W, H);
      const v = view.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // étoiles de fond
      const t = (performance.now() - t0) / 1000;
      ctx.save();
      ctx.translate(W / 2 + v.x, H / 2 + v.y);
      ctx.scale(v.k, v.k);
      for (const l of links) {
        const a = l.source as N;
        const b = l.target as N;
        if (a.x == null || b.x == null) continue;
        const core = a.depth === 0 || b.depth === 0;
        ctx.strokeStyle = core ? `rgba(246,180,76,${0.15 + l.w * 0.55})` : `rgba(200,190,255,${0.06 + l.w * 0.25})`;
        ctx.lineWidth = core ? 1 + l.w * 2.2 : 0.8 + l.w;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y!);
        ctx.lineTo(b.x, b.y!);
        ctx.stroke();
      }
      for (const n of nodes) {
        if (n.x == null) continue;
        const hov = hoverRef.current === n;
        const r = n.r * (hov ? 1.12 : 1);
        // halo
        const glow = ctx.createRadialGradient(n.x, n.y!, r * 0.6, n.x, n.y!, r * (n.depth === 0 ? 2.4 : 1.7));
        glow.addColorStop(0, n.depth === 0 ? `rgba(246,180,76,${0.4 + Math.sin(t * 1.6) * 0.08})` : n.depth === 1 ? 'rgba(246,180,76,0.18)' : 'rgba(169,191,255,0.12)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(n.x, n.y!, r * 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(n.x, n.y!, r, 0, Math.PI * 2);
        ctx.clip();
        if (n.im?.complete && n.im.naturalWidth) {
          const iw = n.im.naturalWidth;
          const ih = n.im.naturalHeight;
          const s = Math.min(iw, ih);
          ctx.drawImage(n.im, (iw - s) / 2, (ih - s) / 2, s, s, n.x - r, n.y! - r, r * 2, r * 2);
        } else {
          ctx.fillStyle = '#1a1620';
          ctx.fillRect(n.x - r, n.y! - r, r * 2, r * 2);
        }
        ctx.restore();
        ctx.lineWidth = n.depth === 0 ? 3 : hov ? 2.5 : 1.5;
        ctx.strokeStyle = n.depth === 0 ? '#f6b44c' : hov ? '#ffd38a' : n.depth === 1 ? 'rgba(255,220,170,0.45)' : 'rgba(200,200,255,0.3)';
        ctx.beginPath();
        ctx.arc(n.x, n.y!, r, 0, Math.PI * 2);
        ctx.stroke();
        if (n.depth <= 1 || hov || v.k > 1.4) {
          ctx.font = `${n.depth === 0 ? 700 : 600} ${n.depth === 0 ? 14 : 11.5}px "Manrope Variable", sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillStyle = n.depth === 0 ? '#ffe2b0' : 'rgba(241,235,223,0.85)';
          const label = n.name.length > 26 ? n.name.slice(0, 25) + '…' : n.name;
          ctx.shadowColor = 'rgba(0,0,0,0.9)';
          ctx.shadowBlur = 6;
          ctx.fillText(label, n.x, n.y! + r + 16);
          ctx.shadowBlur = 0;
        }
      }
      ctx.restore();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    // interactions
    const toWorld = (cx: number, cy: number) => {
      const rect = cv.getBoundingClientRect();
      const v = view.current;
      return { x: (cx - rect.left - rect.width / 2 - v.x) / v.k, y: (cy - rect.top - rect.height / 2 - v.y) / v.k };
    };
    const pick = (e: MouseEvent) => {
      const p = toWorld(e.clientX, e.clientY);
      let best: N | null = null;
      for (const n of nodes) {
        if (n.x == null) continue;
        const d = Math.hypot(n.x - p.x, n.y! - p.y);
        if (d <= n.r + 4 && (!best || n.depth < best.depth)) best = n;
      }
      return best;
    };
    let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
    const onDown = (e: MouseEvent) => {
      drag = { x: e.clientX, y: e.clientY, vx: view.current.x, vy: view.current.y, moved: false };
    };
    const onMove = (e: MouseEvent) => {
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; manualRef.current = true; }
        view.current.x = drag.vx + dx;
        view.current.y = drag.vy + dy;
      }
      const n = pick(e);
      hoverRef.current = n;
      cv.classList.toggle('hover', !!n);
      const rect = wrap.current!.getBoundingClientRect();
      setHover(n ? { n, x: e.clientX - rect.left, y: e.clientY - rect.top } : null);
    };
    const onUp = (e: MouseEvent) => {
      const wasDrag = drag?.moved;
      drag = null;
      if (wasDrag) return;
      const n = pick(e);
      if (!n) return;
      if (n.depth === 0) openGame(n.id);
      else setCenter(n.id);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      manualRef.current = true;
      const v = view.current;
      const k = Math.min(3, Math.max(0.35, v.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      const rect = cv.getBoundingClientRect();
      const mx = e.clientX - rect.left - rect.width / 2;
      const my = e.clientY - rect.top - rect.height / 2;
      v.x = mx - ((mx - v.x) * k) / v.k;
      v.y = my - ((my - v.y) * k) / v.k;
      v.k = k;
    };
    const onLeave = () => {
      hoverRef.current = null;
      setHover(null);
      drag = null;
    };
    cv.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('mouseleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      sim.stop();
      ro.disconnect();
      cv.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      cv.removeEventListener('wheel', onWheel);
      cv.removeEventListener('mouseleave', onLeave);
      t0 = 0;
    };
  }, [data]);
  const hoverRef = useRef<N | null>(null);
  const manualRef = useRef(false);

  const centerNode = data?.nodes.find((n) => n.depth === 0);

  return (
    <div className="page wide" style={{ padding: '8px 32px 30px' }}>
      <PageHead eyebrow="Constellation" title={<>Naviguez de jeu <span className="serif-it">en jeu</span></>} right={<GamePicker onPick={(g: GameCard) => setCenter(g.id)} placeholder="Partir d’un autre jeu…" />}>
        Chaque étoile est un jeu ; plus le lien brille, plus la parenté est forte. Cliquez sur une étoile pour voyager, sur le centre pour ouvrir sa fiche.
      </PageHead>
      {center == null ? (
        <Empty icon={Orbit} title="Choisissez une étoile de départ">Tapez le nom d’un jeu que vous aimez dans le champ ci-dessus.</Empty>
      ) : (
        <div className="constellation" ref={wrap}>
          <canvas ref={canvas} />
          {loading && (
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', zIndex: 3, pointerEvents: 'none' }}>
              <Loader />
            </div>
          )}
          {hover && hover.n.depth !== 0 && (
            <div className="const-tip" style={{ left: Math.min(hover.x + 18, (wrap.current?.clientWidth ?? 800) - 280), top: hover.y + 18 }}>
              <img src={img(hover.n.img.capsule ?? hover.n.img.header)} alt="" />
              <b>{hover.n.name}</b>
              <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                Proximité {hover.n.score} %{hover.n.reviewPct != null && hover.n.reviewCount >= 10 ? ` · ${hover.n.reviewPct} % positifs` : ''}
              </div>
              {hover.n.tags.length > 0 && <div style={{ fontSize: 12, marginTop: 6, color: 'var(--text-2)' }}>{hover.n.tags.slice(0, 4).join(' · ')}</div>}
            </div>
          )}
          {centerNode && (
            <div className="const-side panel" style={{ padding: 16, background: 'rgba(14,12,17,0.88)', backdropFilter: 'blur(16px)' }}>
              <div className="eyebrow">Au centre</div>
              <h3 style={{ margin: '8px 0 10px', fontSize: 19 }}>{centerNode.name}</h3>
              <div className="row wrap" style={{ gap: 8 }}>
                <button className="btn sm primary" onClick={() => openGame(centerNode.id)}>Fiche <ArrowRight /></button>
                <button className="btn sm" onClick={() => navigate('similaires', { ids: [centerNode.id] })}><GitCompareArrows /> Similaires</button>
                <button className="btn sm ghost" onClick={() => { manualRef.current = false; }} title="Recentrer"><Crosshair /></button>
              </div>
              {trail.length > 1 && (
                <>
                  <div className="where-group">Votre voyage</div>
                  <div className="chips">
                    {trail.map((t) => (
                      <button key={t.id} className={cx('chip', t.id === centerNode.id && 'on')} onClick={() => setCenter(t.id)} style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {t.name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          <div className="const-legend">
            <span>Molette : zoom</span>
            <span>Glisser : se déplacer</span>
            <span>Clic : voyager</span>
          </div>
        </div>
      )}
    </div>
  );
}
