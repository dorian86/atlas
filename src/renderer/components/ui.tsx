import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Heart, Bookmark, EyeOff, Star, ChevronLeft, ChevronRight, Sparkles, Check, Info, Gem, ScanEye, Brain, HeartCrack, Hourglass,
  Infinity as InfinityIcon, Gift, ArchiveRestore, Ghost, CloudSun, Sofa, Users, Crown, Coins, BadgePercent, Compass, BookOpen, Orbit,
  Search, Puzzle, Swords, Flame, Library, Feather, Grid3x3, MoonStar, type LucideIcon,
} from 'lucide-react';
import type { GameCard as Game, UserGameState } from '../../shared/types';
import { api } from '../lib/api';
import { img, fmtPrice, reviewLabel, releaseLabel, cx, dominantColor, fmtNum } from '../lib/util';
import { openGame, store, toast, useStore } from '../lib/store';

export const ICONS: Record<string, LucideIcon> = {
  gem: Gem, 'scan-eye': ScanEye, brain: Brain, 'heart-crack': HeartCrack, hourglass: Hourglass, infinity: InfinityIcon, gift: Gift,
  'archive-restore': ArchiveRestore, ghost: Ghost, 'cloud-sun': CloudSun, sofa: Sofa, users: Users, crown: Crown, coins: Coins,
  'badge-percent': BadgePercent, compass: Compass, 'book-open': BookOpen, orbit: Orbit, search: Search, puzzle: Puzzle, swords: Swords,
  flame: Flame, library: Library, feather: Feather, 'grid-3x3': Grid3x3, 'moon-star': MoonStar, sparkles: Sparkles,
};

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden>
      <defs>
        <radialGradient id="lg-sea" cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor="#4a3018" />
          <stop offset="60%" stopColor="#22160d" />
          <stop offset="100%" stopColor="#120c08" />
        </radialGradient>
        <linearGradient id="lg-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffd38a" />
          <stop offset="100%" stopColor="#c9822f" />
        </linearGradient>
        <linearGradient id="lg-ring" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#c9822f" />
          <stop offset="55%" stopColor="#ffd38a" />
          <stop offset="100%" stopColor="#fff1cf" />
        </linearGradient>
        <radialGradient id="lg-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff4d6" />
          <stop offset="45%" stopColor="#ffc864" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#f08a2c" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="30" cy="34" r="19" fill="url(#lg-sea)" />
      <circle cx="30" cy="34" r="19" stroke="url(#lg-body)" fill="none" strokeWidth="2.6" />
      <ellipse cx="30" cy="34" rx="8" ry="19" stroke="url(#lg-body)" fill="none" strokeWidth="1.6" strokeOpacity="0.75" />
      <path d="M11 34h38M13.5 24.5h33M13.5 43.5h33" stroke="url(#lg-body)" fill="none" strokeWidth="1.5" strokeOpacity="0.6" />
      <ellipse className="lg-orbit" cx="32" cy="34" rx="28.5" ry="8.5" transform="rotate(-24 32 34)" stroke="url(#lg-ring)" fill="none" strokeWidth="2.2" strokeLinecap="round" pathLength={120} strokeDasharray="53 7" />
      <circle className="lg-halo" cx="51" cy="12" r="9" fill="url(#lg-glow)" />
      <path className="lg-star" d="M51 4.5l1.9 5.6 5.6 1.9-5.6 1.9L51 19.5l-1.9-5.6-5.6-1.9 5.6-1.9Z" fill="#fff6e0" />
    </svg>
  );
}

export function Loader({ label }: { label?: string }) {
  return (
    <div className="center-load">
      <div className="lantern-load" />
      {label && <span>{label}</span>}
    </div>
  );
}

export function Empty({ icon: Icon = Sparkles, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/* --------------------------------------------- état utilisateur partagé -- */
export function useUserStates(ids: number[]) {
  const cache = useStore((s) => s.userCache);
  const version = useStore((s) => s.userVersion);
  const key = ids.join(',');
  useEffect(() => {
    if (!ids.length) return;
    let alive = true;
    api.userStates(ids).then((m) => {
      if (!alive) return;
      const next = { ...store.get().userCache };
      for (const id of ids) next[id] = m[id] ?? { favorite: false, wishlist: false, done: false, playing: false, hidden: false, owned: false, rating: null, liked: 0 };
      store.set({ userCache: next });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);
  return cache;
}

export async function updateUser(id: number, patch: Partial<UserGameState>, name?: string) {
  const s = await api.setUser(id, patch);
  store.set((st) => ({ userCache: { ...st.userCache, [id]: s }, userVersion: st.userVersion + 1 }));
  if (name) {
    if (patch.favorite !== undefined) toast(patch.favorite ? `« ${name} » ajouté à vos favoris` : `« ${name} » retiré des favoris`);
    else if (patch.wishlist !== undefined) toast(patch.wishlist ? `« ${name} » ajouté à vos jeux à découvrir` : `« ${name} » retiré de la liste`);
    else if (patch.hidden !== undefined) toast(patch.hidden ? `« ${name} » ne vous sera plus proposé` : `« ${name} » est de nouveau visible`, 'info');
    else if (patch.done !== undefined) toast(patch.done ? `« ${name} » marqué comme terminé` : `« ${name} » n’est plus marqué terminé`);
  }
  return s;
}

/* ---------------------------------------------------------- carte jeu -- */
// mémorisée : une carte ne se redessine que si son jeu ou son état (favori…) change
export const GameCard = memo(function GameCard({ g, portrait, reasons = false, state, onOpen, compact }: { g: Game; portrait?: boolean; reasons?: boolean; state?: UserGameState; onOpen?: (g: Game) => void; compact?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const src = img(portrait ? g.img.portrait ?? g.img.capsule : g.img.capsule ?? g.img.header);
  const rv = reviewLabel(g.reviewPct, g.reviewCount);
  const price = fmtPrice(g);
  const prefetch = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onLeave = () => {
    if (prefetch.current) clearTimeout(prefetch.current);
    prefetch.current = null;
  };
  const onHover = () => {
    // la souris s'attarde : on prépare la fiche pour qu'elle s'ouvre sans attente
    if (!onOpen) prefetch.current = setTimeout(() => api.prefetchGame(g.id), 140);
    if (!src || ref.current?.style.getPropertyValue('--card-rgb')) return;
    dominantColor(src).then(([r, gg, b]) => ref.current?.style.setProperty('--card-rgb', `${r | 0}, ${gg | 0}, ${b | 0}`));
  };
  const toggle = (e: React.MouseEvent, patch: Partial<UserGameState>) => {
    e.stopPropagation();
    updateUser(g.id, patch, g.name);
  };
  return (
    <div
      ref={ref}
      className={cx('gcard', portrait && 'portrait')}
      role="button"
      tabIndex={0}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onClick={() => (onOpen ? onOpen(g) : openGame(g.id))}
      onKeyDown={(e) => e.key === 'Enter' && (onOpen ? onOpen(g) : openGame(g.id))}
    >
      <div className="art">
        {src && !failed ? (
          <img src={src} alt="" loading="lazy" decoding="async" className={loaded ? 'ok' : ''} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
        ) : (
          <div className="fallback">{g.name}</div>
        )}
        <div className="badges">
          {g.score != null && (
            <span className="pill score" title="Score de pertinence">
              {g.score} %
            </span>
          )}
          <span className="grow" />
          {g.comingSoon ? <span className="pill soon">À venir</span> : g.isFree ? <span className="pill free">Gratuit</span> : g.discountPct > 0 ? <span className="pill sale">−{g.discountPct} %</span> : null}
        </div>
        <div className="quick">
          <button className={cx('qbtn', state?.favorite && 'on')} title="Favori" onClick={(e) => toggle(e, { favorite: !state?.favorite })}>
            <Heart fill={state?.favorite ? 'currentColor' : 'none'} />
          </button>
          <button className={cx('qbtn', state?.wishlist && 'on')} title="À découvrir" onClick={(e) => toggle(e, { wishlist: !state?.wishlist })}>
            <Bookmark fill={state?.wishlist ? 'currentColor' : 'none'} />
          </button>
          <button className="qbtn" title="Ne plus me proposer" onClick={(e) => toggle(e, { hidden: true })}>
            <EyeOff />
          </button>
        </div>
      </div>
      <div className="meta">
        <div className="title">{g.name}</div>
        <div className="sub">
          <span className={cx('rv', rv.tone)} title={g.reviewPct != null ? `${g.reviewPct} % de ${fmtNum(g.reviewCount)} avis` : undefined}>
            {g.reviewPct != null && g.reviewCount >= 10 ? `${g.reviewPct} %` : rv.label}
          </span>
          {g.reviewCount >= 10 && <span>{fmtNum(g.reviewCount)} avis</span>}
          {releaseLabel(g) && (
            <>
              <span className="dot" />
              <span>{releaseLabel(g)}</span>
            </>
          )}
          {price && !compact && (
            <>
              <span className="dot" />
              <span>{price}</span>
            </>
          )}
        </div>
        {reasons && g.reasons?.length ? (
          <ul className="reasons">
            {g.reasons.slice(0, 3).map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        ) : !compact ? (
          <div className="tagline">
            {g.tags.slice(0, 3).map((t) => (
              <span key={t.id}>{t.name}</span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
});

export function Shelf({ title, subtitle, games, portrait, reasons, action, col, loading }: { title: ReactNode; subtitle?: ReactNode; games: Game[]; portrait?: boolean; reasons?: boolean; action?: ReactNode; col?: number; loading?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const states = useUserStates(games.map((g) => g.id));
  const scroll = (d: number) => {
    setShown(games.length);
    track.current?.scrollBy({ left: d * (track.current.clientWidth * 0.8), behavior: 'smooth' });
  };
  // rendu progressif : les cartes visibles d'abord, celles hors champ (à droite) dès que le navigateur souffle
  const [shown, setShown] = useState(8);
  useEffect(() => {
    if (games.length <= shown) return;
    const ric = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
    const h = ric ? ric(() => setShown(games.length), { timeout: 700 }) : window.setTimeout(() => setShown(games.length), 200);
    return () => ((window as any).cancelIdleCallback && ric ? (window as any).cancelIdleCallback(h) : clearTimeout(h));
  }, [games.length, shown]);
  if (!loading && !games.length) return null;
  return (
    <section className="shelf">
      <div className="shelf-head">
        <div className="grow">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
        <div className="shelf-nav">
          <button className="icon-btn" onClick={() => scroll(-1)} aria-label="Précédent">
            <ChevronLeft />
          </button>
          <button className="icon-btn" onClick={() => scroll(1)} aria-label="Suivant">
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="shelf-track no-scrollbar" ref={track} onScroll={() => shown < games.length && setShown(games.length)} style={{ ['--col' as any]: `${col ?? (portrait ? 190 : 300)}px` }}>
        {loading && !games.length
          ? Array.from({ length: 6 }, (_, i) => <div key={i} className="skel" style={{ aspectRatio: portrait ? '2/3' : '616/353' }} />)
          : games.slice(0, shown).map((g) => <GameCard key={g.id} g={g} portrait={portrait} reasons={reasons} state={states[g.id]} />)}
      </div>
    </section>
  );
}

export function GameGrid({ games, portrait, reasons, onMore, hasMore, loading }: { games: Game[]; portrait?: boolean; reasons?: boolean; onMore?: () => void; hasMore?: boolean; loading?: boolean }) {
  const sentinel = useRef<HTMLDivElement>(null);
  const states = useUserStates(games.map((g) => g.id));
  useEffect(() => {
    if (!onMore || !hasMore || !sentinel.current) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && onMore(), { rootMargin: '900px' });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [onMore, hasMore, games.length]);
  return (
    <>
      <div className={cx('grid', portrait && 'portrait')}>
        {games.map((g) => (
          <GameCard key={g.id} g={g} portrait={portrait} reasons={reasons} state={states[g.id]} />
        ))}
        {loading && Array.from({ length: games.length ? 4 : 12 }, (_, i) => <div key={`s${i}`} className="skel" style={{ aspectRatio: portrait ? '2/3' : '616/353' }} />)}
      </div>
      <div ref={sentinel} style={{ height: 1 }} />
    </>
  );
}

export function ScoreRing({ value, size = 58, label }: { value: number; size?: number; label?: string }) {
  const r = 24;
  const c = 2 * Math.PI * r;
  const color = value >= 90 ? '#9ff0b0' : value >= 75 ? '#8ad89a' : value >= 60 ? '#d9d27a' : value >= 40 ? '#f0a35e' : '#ff6f6f';
  return (
    <div className="ring" style={{ width: size, height: size }} title={label}>
      <svg viewBox="0 0 56 56">
        <circle cx="28" cy="28" r={r} stroke="rgba(255,255,255,0.1)" strokeWidth="5" fill="none" />
        <motion.circle
          cx="28" cy="28" r={r} stroke={color} strokeWidth="5" fill="none" strokeLinecap="round" strokeDasharray={c}
          initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value / 100) }} transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="v" style={{ color }}>{value}</div>
    </div>
  );
}

export function Stars({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const v = hover ?? value ?? 0;
  return (
    <div className="stars" onMouseLeave={() => setHover(null)} title="Votre note">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} className={cx(v >= n && 'on')} onMouseEnter={() => setHover(n)} onClick={() => onChange(value === n ? null : n)} aria-label={`${n} étoile${n > 1 ? 's' : ''}`}>
          <Star fill={v >= n ? 'currentColor' : 'none'} />
        </button>
      ))}
    </div>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toast-zone">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} className="toast" initial={{ opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}>
            {t.tone === 'info' ? <Info /> : <Check />}
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Backdrop() {
  const ambient = useStore((s) => s.ambient);
  const [layers, setLayers] = useState<{ url: string; key: number }[]>([]);
  useEffect(() => {
    if (!ambient) {
      setLayers((l) => l.map((x) => ({ ...x })));
      document.documentElement.style.setProperty('--ambient-rgb', '246, 180, 76');
      return;
    }
    const url = img(ambient)!;
    setLayers((l) => [...l.slice(-1), { url, key: Date.now() }]);
    dominantColor(url).then(([r, g, b]) => document.documentElement.style.setProperty('--ambient-rgb', `${r | 0}, ${g | 0}, ${b | 0}`));
  }, [ambient]);
  return (
    <div className="backdrop">
      {layers.map((l, i) => (
        <BackdropLayer key={l.key} url={l.url} on={!!ambient && i === layers.length - 1} />
      ))}
      <div className="backdrop-glow" />
    </div>
  );
}
function BackdropLayer({ url, on }: { url: string; on: boolean }) {
  const [vis, setVis] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setVis(on));
    return () => cancelAnimationFrame(t);
  }, [on]);
  return <div className={cx('backdrop-img', vis && 'on')} style={{ backgroundImage: `url("${url}")` }} />;
}

export function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="sw" />
      <span>{children}</span>
    </label>
  );
}

export function PageHead({ eyebrow, title, children, right }: { eyebrow?: string; title: ReactNode; children?: ReactNode; right?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="grow">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="h-display h-lg">{title}</h1>
        {children && <div className="lede">{children}</div>}
      </div>
      {right}
    </header>
  );
}

export const pageMotion = {
  initial: { opacity: 0, y: 14, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const } },
  exit: { opacity: 0, y: -8, filter: 'blur(2px)', transition: { duration: 0.18 } },
};

/** Atlas+ : la page arrive de la profondeur, nette en sortant du flou. */
export const pageMotionPlus = {
  initial: { opacity: 0, y: 26, scale: 0.985, filter: 'blur(10px)' },
  animate: { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', transition: { duration: 0.65, ease: [0.16, 1, 0.3, 1] as const } },
  exit: { opacity: 0, y: -10, scale: 1.008, filter: 'blur(6px)', transition: { duration: 0.2 } },
};
