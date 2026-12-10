import { useEffect, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { Dices, ArrowRight, Bookmark } from 'lucide-react';
import { api } from '../lib/api';
import { img, cx } from '../lib/util';
import { openGame, usePageState } from '../lib/store';
import { PageHead, Toggle, updateUser } from '../components/ui';
import type { GameCard, RouletteCriteria } from '../../shared/types';
import { T } from '../../shared/taxonomy';

const GENRES: { l: string; t: number[] }[] = [
  { l: 'Horreur', t: [T.HORROR] },
  { l: 'Aventure', t: [T.ADVENTURE] },
  { l: 'RPG', t: [T.RPG] },
  { l: 'Puzzle', t: [T.PUZZLE] },
  { l: 'Stratégie', t: [T.STRATEGY] },
  { l: 'Roguelike', t: [T.ROGUELIKE, T.ROGUELITE] },
  { l: 'Plateforme', t: [T.PLATFORMER] },
  { l: 'Simulation', t: [T.SIMULATION] },
  { l: 'Narratif', t: [T.STORY_RICH] },
  { l: 'Cosy', t: [T.COZY, T.RELAXING] },
];

const W = 420 + 18;

export function RoulettePage() {
  // critères et jeu tiré : retrouvés en revenant de sa fiche
  const [c, setC] = usePageState<RouletteCriteria>('criteria', { personalized: true, minReviewPct: 75 });
  const [genres, setGenres] = usePageState<number[]>('genres', []);
  const [strip, setStrip] = usePageState<GameCard[]>('strip', []);
  const [winner, setWinner] = usePageState<GameCard | null>('winner', null);
  const [spinning, setSpinning] = useState(false);
  const [pool, setPool] = usePageState<number | null>('pool', null);
  const [empty, setEmpty] = usePageState('empty', false);
  const ctrl = useAnimationControls();
  const wheel = useRef<HTMLDivElement>(null);
  /** position de la roue arrêtée sur le gagnant (le gagnant est le 4e en partant de la fin de la bande) */
  const stopAt = (n: number) => (wheel.current?.clientWidth ?? 1000) / 2 - ((n - 4) * W + 210);
  // au retour, la roue réapparaît arrêtée sur le jeu tiré
  useEffect(() => {
    if (winner && strip.length) ctrl.set({ x: stopAt(strip.length) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const spin = async () => {
    setSpinning(true);
    setWinner(null);
    setEmpty(false);
    const tags = genres.flatMap((i) => GENRES[i].t);
    const r = await api.roulette({ ...c, tagsAny: tags.length ? tags : undefined });
    setPool(r.pool);
    if (!r.game) {
      setSpinning(false);
      setEmpty(true);
      return;
    }
    const items = [...r.strip, r.game, ...r.strip.slice(0, 3)];
    setStrip(items);
    const center = (wheel.current?.clientWidth ?? 1000) / 2;
    await ctrl.set({ x: center - W / 2 });
    await ctrl.start({ x: stopAt(items.length), transition: { duration: 4.6, ease: [0.12, 0.8, 0.18, 1] } });
    setWinner(r.game);
    setSpinning(false);
  };

  return (
    <div className="page">
      <PageHead eyebrow="Roulette" title={<>Laissez le hasard <span className="serif-it">choisir pour vous</span></>}>
        Le hasard, mais pas n’importe lequel : seuls les jeux qui passent vos critères entrent dans la roue.
      </PageHead>
      <div className="panel">
        <div className="chips">
          {GENRES.map((g, i) => (
            <button key={g.l} className={cx('chip', genres.includes(i) && 'on')} onClick={() => setGenres((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}>
              {g.l}
            </button>
          ))}
        </div>
        <div className="row wrap mt" style={{ gap: 24 }}>
          <Toggle checked={!!c.personalized} onChange={(v) => setC({ ...c, personalized: v })}>Selon mes goûts</Toggle>
          <Toggle checked={!!c.obscure} onChange={(v) => setC({ ...c, obscure: v })}>Uniquement des méconnus</Toggle>
          <Toggle checked={!!c.freeOnly} onChange={(v) => setC({ ...c, freeOnly: v })}>Gratuits</Toggle>
          <Toggle checked={c.maxHours === 6} onChange={(v) => setC({ ...c, maxHours: v ? 6 : null })}>Courts</Toggle>
          <Toggle checked={c.maxPriceCents === 1000} onChange={(v) => setC({ ...c, maxPriceCents: v ? 1000 : null })}>Moins de 10 €</Toggle>
          <div className="seg">
            {[0, 75, 85, 92].map((v) => (
              <button key={v} className={cx((c.minReviewPct ?? 0) === v && 'on')} onClick={() => setC({ ...c, minReviewPct: v || undefined })}>
                {v ? `≥ ${v} %` : 'Toutes notes'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={cx('wheel', winner && !spinning && 'done')} ref={wheel}>
        <motion.div className="wheel-track" animate={ctrl}>
          {strip.map((g, i) => (
            <div key={i} className={cx('w', winner && !spinning && i === strip.length - 4 && 'win')}>
              <img src={img(g.img.capsule ?? g.img.header)} alt="" />
            </div>
          ))}
        </motion.div>
        {!strip.length && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--text-3)' }}>
            <div style={{ textAlign: 'center' }}>
              <Dices size={42} style={{ color: 'var(--amber)', opacity: 0.8 }} />
              <div className="mt">Réglez vos critères, puis lancez la roue.</div>
            </div>
          </div>
        )}
        <div className="wheel-needle" />
      </div>

      <div className="row" style={{ justifyContent: 'center', gap: 16 }}>
        <button className="btn primary lg" onClick={spin} disabled={spinning}>
          <Dices /> {winner ? 'Relancer' : 'Lancer la roue'}
        </button>
        {pool != null && <span className="muted">{pool.toLocaleString('fr-FR')} jeux dans la roue</span>}
      </div>
      {empty && <p className="muted" style={{ textAlign: 'center' }}>Aucun jeu ne correspond à ces critères : assouplissez-en un.</p>}

      {winner && (
        <motion.div className="panel mt2" style={{ display: 'grid', gridTemplateColumns: '360px 1fr', gap: 28, alignItems: 'center' }} initial={{ opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}>
          <img src={img(winner.img.capsule ?? winner.img.header)} alt="" style={{ width: '100%', borderRadius: 14 }} />
          <div>
            <div className="eyebrow">La roue a choisi</div>
            <h2 className="h-display h-md" style={{ margin: '10px 0' }}>{winner.name}</h2>
            <p className="muted">{winner.shortDesc ?? winner.tags.slice(0, 5).map((t) => t.name).join(' · ')}</p>
            {winner.reasons?.length ? <p style={{ color: 'var(--amber-2)' }}>{winner.reasons.slice(0, 2).join(' · ')}</p> : null}
            <div className="row">
              <button className="btn primary" onClick={() => openGame(winner.id)}>Voir la fiche <ArrowRight /></button>
              <button className="btn" onClick={() => updateUser(winner.id, { wishlist: true }, winner.name)}><Bookmark /> À découvrir</button>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}
