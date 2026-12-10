import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useTransform, AnimatePresence, animate } from 'motion/react';
import { X, Heart, Bookmark, Info, Layers } from 'lucide-react';
import { api } from '../lib/api';
import { img, reviewLabel, releaseLabel, cx } from '../lib/util';
import { openGame, usePageState, useLoadEffect } from '../lib/store';
import { PageHead, updateUser, Loader, Empty } from '../components/ui';
import type { GameCard } from '../../shared/types';

type Verdict = 'like' | 'nope' | 'list';

export function SwipePage() {
  // paquet en cours et compteurs : retrouvés en revenant d'une fiche
  const [deck, setDeck] = usePageState<GameCard[]>('deck', []);
  const [count, setCount] = usePageState('count', { like: 0, nope: 0, list: 0 });
  const [loading, setLoading] = useState(() => deck.length === 0);
  const fetching = useRef(false);
  const [seenSet] = usePageState('seen', () => new Set<number>());
  const seen = useRef(seenSet);

  const refill = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    const more = await api.swipeDeck(20);
    fetching.current = false;
    setDeck((d) => [...d, ...more.filter((g) => !seen.current.has(g.id) && !d.some((x) => x.id === g.id))]);
    setLoading(false);
  }, []);
  useLoadEffect(() => {
    refill();
  }, [refill], 'deck');

  const decide = useCallback(
    (g: GameCard, v: Verdict) => {
      seen.current.add(g.id);
      setDeck((d) => d.filter((x) => x.id !== g.id));
      setCount((c) => ({ ...c, [v]: c[v] + 1 }));
      if (v === 'like') updateUser(g.id, { liked: 1 });
      else if (v === 'nope') updateUser(g.id, { liked: -1 });
      else updateUser(g.id, { wishlist: true, liked: 1 }, g.name);
    },
    [],
  );
  useEffect(() => {
    if (!loading && deck.length < 6) refill();
  }, [deck.length, loading, refill]);

  const top = deck[0];
  return (
    <div className="page">
      <PageHead eyebrow="Mode swipe" title={<>Un jeu, <span className="serif-it">un instinct</span></>}
        right={
          <div className="row muted" style={{ gap: 18, fontSize: 13 }}>
            <span><b style={{ color: 'var(--good)' }}>{count.like}</b> j’aime</span>
            <span><b style={{ color: 'var(--amber)' }}>{count.list}</b> à découvrir</span>
            <span><b style={{ color: 'var(--bad)' }}>{count.nope}</b> pas pour moi</span>
          </div>
        }>
        Glissez à droite si le jeu vous attire, à gauche sinon, vers le haut pour le garder de côté. Chaque geste affine vos recommandations.
      </PageHead>
      {loading ? (
        <Loader />
      ) : !top ? (
        <Empty icon={Layers} title="Plus aucune carte">Le paquet se reconstitue…</Empty>
      ) : (
        <>
          <div className="swipe-zone">
            <div className="swipe-stack">
              <AnimatePresence>
                {deck.slice(0, 3).reverse().map((g) => (
                  <SwipeCard key={g.id} g={g} top={g.id === top.id} depth={deck.indexOf(g)} onDecide={(v) => decide(g, v)} />
                ))}
              </AnimatePresence>
            </div>
          </div>
          <div className="swipe-actions">
            <button className="sbtn nope" onClick={() => (window as any).__swipe?.('nope')} title="Pas pour moi (←)"><X /></button>
            <button className="sbtn list" onClick={() => (window as any).__swipe?.('list')} title="À découvrir (↑)"><Bookmark /></button>
            <button className="sbtn like" onClick={() => (window as any).__swipe?.('like')} title="J’aime (→)"><Heart /></button>
            <button className="sbtn info" onClick={() => openGame(top.id)} title="Voir la fiche (Entrée)"><Info /></button>
          </div>
          <div className="kbd-hint">
            Clavier : <kbd>←</kbd> pas pour moi · <kbd>→</kbd> j’aime · <kbd>↑</kbd> à découvrir · <kbd>Entrée</kbd> fiche
          </div>
        </>
      )}
    </div>
  );
}

function SwipeCard({ g, top, depth, onDecide }: { g: GameCard; top: boolean; depth: number; onDecide: (v: Verdict) => void }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-300, 300], [-16, 16]);
  const likeO = useTransform(x, [30, 140], [0, 1]);
  const nopeO = useTransform(x, [-140, -30], [1, 0]);
  const listO = useTransform(y, [-140, -40], [1, 0]);
  const [leaving, setLeaving] = useState<Verdict | null>(null);
  const rv = reviewLabel(g.reviewPct, g.reviewCount);

  const fly = useCallback(
    async (v: Verdict) => {
      if (leaving) return;
      setLeaving(v);
      const tx = v === 'like' ? 700 : v === 'nope' ? -700 : 0;
      const ty = v === 'list' ? -800 : 60;
      await Promise.all([animate(x, tx, { duration: 0.35 }), animate(y, ty, { duration: 0.35 })]);
      onDecide(v);
    },
    [leaving, onDecide, x, y],
  );

  useEffect(() => {
    if (!top) return;
    (window as any).__swipe = fly;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') fly('like');
      else if (e.key === 'ArrowLeft') fly('nope');
      else if (e.key === 'ArrowUp') {
        e.preventDefault();
        fly('list');
      } else if (e.key === 'Enter') openGame(g.id);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if ((window as any).__swipe === fly) (window as any).__swipe = undefined;
    };
  }, [top, fly, g.id]);

  return (
    <motion.div
      className="scard"
      style={{ x, y, rotate, zIndex: 10 - depth }}
      initial={{ scale: 0.9, opacity: 0, y: 30 }}
      animate={{ scale: 1 - depth * 0.045, opacity: 1, y: depth * 16 }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
      drag={top}
      dragElastic={0.7}
      dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      onDragEnd={(_, info) => {
        if (info.offset.x > 130 || info.velocity.x > 700) fly('like');
        else if (info.offset.x < -130 || info.velocity.x < -700) fly('nope');
        else if (info.offset.y < -130 || info.velocity.y < -700) fly('list');
      }}
    >
      <img src={img(g.img.portrait ?? g.img.capsule)} alt="" draggable={false} />
      {top && (
        <>
          <motion.div className="stamp like" style={{ opacity: likeO }}>J’aime</motion.div>
          <motion.div className="stamp nope" style={{ opacity: nopeO }}>Bof</motion.div>
          <motion.div className="stamp list" style={{ opacity: listO }}>À découvrir</motion.div>
        </>
      )}
      <div className="info">
        <h2>{g.name}</h2>
        <div className="row" style={{ gap: 10, fontSize: 13 }}>
          <span className={cx('rv', rv.tone)}>{g.reviewPct != null && g.reviewCount >= 10 ? `${g.reviewPct} % positifs` : rv.label}</span>
          <span className="muted">{releaseLabel(g)}</span>
          {g.developers[0] && <span className="muted">{g.developers[0]}</span>}
        </div>
        <div className="tagline" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
          {g.tags.slice(0, 5).map((t) => (
            <span key={t.id} className="chip" style={{ height: 24, fontSize: 11.5 }}>{t.name}</span>
          ))}
        </div>
        {g.shortDesc && <p>{g.shortDesc}</p>}
      </div>
    </motion.div>
  );
}
