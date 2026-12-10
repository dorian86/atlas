
import { AnimatePresence, motion } from 'motion/react';
import { EyeOff, Eye, Shuffle, ArrowRight, Bookmark } from 'lucide-react';
import { api } from '../lib/api';
import { img } from '../lib/util';
import { openGame, usePageState, useLoadEffect } from '../lib/store';
import { PageHead, Loader, Empty, Toggle, updateUser } from '../components/ui';
import type { GameCard, TagRef } from '../../shared/types';

type Blind = { id: number; pitch: string; tags: TagRef[]; era: string; price: string; reviewHint: string };

export function BlindPage() {
  // jeu mystère (et révélé) : retrouvé en revenant de sa fiche
  const [b, setB] = usePageState<Blind | null | undefined>('blind', undefined);
  const [personal, setPersonal] = usePageState('personal', true);
  const [revealed, setRevealed] = usePageState<GameCard | null>('revealed', null);
  const next = async () => {
    setRevealed(null);
    setB(undefined);
    setB(await api.blind(personal));
  };
  useLoadEffect(() => {
    next();
  }, [personal], 'blind');
  const reveal = async () => {
    if (!b) return;
    const [g] = await api.cards([b.id]);
    setRevealed(g ?? null);
  };
  const parts = (b?.pitch ?? '').split(/(▇+)/);
  return (
    <div className="page">
      <PageHead eyebrow="À l’aveugle" title={<>Jugez un jeu <span className="serif-it">sans le voir</span></>} right={<Toggle checked={personal} onChange={setPersonal}>Selon mes goûts</Toggle>}>
        Ni titre, ni image, ni réputation : juste ce que le jeu propose. Laissez-vous tenter avant de découvrir de quoi il s’agit.
      </PageHead>
      {b === undefined ? (
        <Loader />
      ) : b === null ? (
        <Empty icon={EyeOff} title="Aucun jeu mystère disponible">Le catalogue n’a pas encore assez de descriptions.</Empty>
      ) : (
        <motion.div className="blind-card" key={b.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <div className="eyebrow">Jeu mystère</div>
          <div className="pitch selectable">
            « {parts.map((p, i) => (p.startsWith('▇') ? <span key={i} className="mask">{p}</span> : <span key={i}>{p}</span>))} »
          </div>
          <div className="blind-clues">
            <div className="clue"><div className="k">Époque</div><div className="v">{b.era}</div></div>
            <div className="clue"><div className="k">Prix</div><div className="v">{b.price}</div></div>
            <div className="clue"><div className="k">Accueil</div><div className="v">{b.reviewHint}</div></div>
          </div>
          <div className="chips" style={{ marginBottom: 28 }}>
            {b.tags.map((t) => (
              <span key={t.id} className={`chip dim-${t.dim}`}>{t.name}</span>
            ))}
          </div>
          <AnimatePresence mode="wait">
            {revealed ? (
              <motion.div key="r" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 24, alignItems: 'center' }}>
                <img src={img(revealed.img.capsule ?? revealed.img.header)} alt="" style={{ width: '100%', borderRadius: 14 }} />
                <div>
                  <h2 className="h-display h-md" style={{ margin: '0 0 12px' }}>{revealed.name}</h2>
                  <div className="row wrap">
                    <button className="btn primary" onClick={() => openGame(revealed.id)}>Voir la fiche <ArrowRight /></button>
                    <button className="btn" onClick={() => updateUser(revealed.id, { wishlist: true }, revealed.name)}><Bookmark /> À découvrir</button>
                    <button className="btn ghost" onClick={next}><Shuffle /> Un autre</button>
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div key="a" className="row" exit={{ opacity: 0 }}>
                <button className="btn primary lg" onClick={reveal}><Eye /> Révéler le jeu</button>
                <button className="btn lg" onClick={() => { updateUser(b.id, { liked: -1 }); next(); }}>Pas tenté</button>
                <button className="btn lg ghost" onClick={next}><Shuffle /> Passer</button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </div>
  );
}
