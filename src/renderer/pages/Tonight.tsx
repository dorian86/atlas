import { useState } from 'react';
import { motion } from 'motion/react';
import { MoonStar, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { cx } from '../lib/util';
import { usePageState } from '../lib/store';
import { PageHead, GameGrid, Empty } from '../components/ui';
import type { GameCard, TonightRequest } from '../../shared/types';

const MOODS = [
  { k: 'frissonner', e: '🕯️', l: 'Frissonner', s: 'Peur, tension, malaise' },
  { k: 'rire', e: '😄', l: 'Rire', s: 'Absurde et bonne humeur' },
  { k: 'reflechir', e: '🧩', l: 'Réfléchir', s: 'Énigmes et déductions' },
  { k: 'emotion', e: '💧', l: 'Être ému', s: 'Une histoire qui touche' },
  { k: 'decompresser', e: '🍵', l: 'Décompresser', s: 'Doux, calme, cosy' },
  { k: 'adrenaline', e: '⚡', l: 'De l’adrénaline', s: 'Action et réflexes' },
  { k: 'explorer', e: '🧭', l: 'Explorer', s: 'Se perdre dans un monde' },
  { k: 'histoire', e: '📖', l: 'Vivre une histoire', s: 'Narration avant tout' },
  { k: 'creer', e: '🛠️', l: 'Construire', s: 'Bâtir, gérer, créer' },
  { k: 'surprendre', e: '✨', l: 'Être surpris', s: 'Original et inattendu' },
];
const TIMES = [
  { k: '30min', l: '30 minutes' },
  { k: '1-2h', l: '1 à 2 heures' },
  { k: 'soiree', l: 'Toute la soirée' },
  { k: 'weekend', l: 'Un week-end' },
  { k: 'long', l: 'Une longue aventure' },
];

export function TonightPage() {
  // réponses et suggestions : retrouvées en revenant d'une fiche
  const [r, setR] = usePageState<TonightRequest>('request', { mood: '', time: 'soiree', social: 'solo', energy: 'peu-importe', budget: 'peu-importe' });
  const [res, setRes] = usePageState<GameCard[] | null>('results', null);
  const [loading, setLoading] = useState(false);
  const go = async (req = r) => {
    if (!req.mood) return;
    setLoading(true);
    setRes(await api.tonight(req));
    setLoading(false);
    setTimeout(() => document.getElementById('tonight-res')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  const upd = (p: Partial<TonightRequest>) => {
    const n = { ...r, ...p };
    setR(n);
    if (res) go(n);
  };
  return (
    <div className="page">
      <PageHead eyebrow="Ce soir" title={<>À quoi jouer <span className="serif-it">ce soir ?</span></>}>
        Trois questions, une poignée de suggestions taillées pour votre soirée. Vos jeux possédés mais jamais lancés sont mis en avant.
      </PageHead>
      <div className="step-label"><i>1</i> Quelle envie ?</div>
      <div className="mood-grid">
        {MOODS.map((m, k) => (
          <motion.button key={m.k} className={cx('mood', r.mood === m.k && 'on')} onClick={() => upd({ mood: m.k })} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: k * 0.03 } }}>
            <span className="e">{m.e}</span>
            <b>{m.l}</b>
            <span>{m.s}</span>
          </motion.button>
        ))}
      </div>
      <div className="cols-2" style={{ gridTemplateColumns: '1.3fr 1fr' }}>
        <div>
          <div className="step-label"><i>2</i> Combien de temps ?</div>
          <div className="seg">
            {TIMES.map((t) => (
              <button key={t.k} className={cx(r.time === t.k && 'on')} onClick={() => upd({ time: t.k })}>{t.l}</button>
            ))}
          </div>
        </div>
        <div>
          <div className="step-label"><i>3</i> Avec qui ?</div>
          <div className="seg">
            {([['solo', 'Seul'], ['amis', 'Avec des amis'], ['peu-importe', 'Peu importe']] as const).map(([k, l]) => (
              <button key={k} className={cx(r.social === k && 'on')} onClick={() => upd({ social: k })}>{l}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="row wrap mt" style={{ gap: 26 }}>
        <div>
          <div className="step-label" style={{ marginTop: 6 }}>Rythme</div>
          <div className="seg">
            {([['calme', 'Posé'], ['intense', 'Intense'], ['peu-importe', 'Peu importe']] as const).map(([k, l]) => (
              <button key={k} className={cx(r.energy === k && 'on')} onClick={() => upd({ energy: k })}>{l}</button>
            ))}
          </div>
        </div>
        <div>
          <div className="step-label" style={{ marginTop: 6 }}>Budget</div>
          <div className="seg">
            {([['possede', 'Dans ma bibliothèque'], ['gratuit', 'Gratuit'], ['peu-importe', 'Peu importe']] as const).map(([k, l]) => (
              <button key={k} className={cx(r.budget === k && 'on')} onClick={() => upd({ budget: k })}>{l}</button>
            ))}
          </div>
        </div>
        <span className="grow" />
        <button className="btn primary lg" disabled={!r.mood || loading} onClick={() => go()} style={{ alignSelf: 'flex-end' }}>
          {res ? <RefreshCw /> : <MoonStar />} {res ? 'D’autres idées' : 'Éclairer ma soirée'}
        </button>
      </div>
      <div id="tonight-res" className="mt2">
        {res && !res.length && (
          <Empty title="Rien ne correspond à tous ces critères">
            {r.budget === 'possede' ? 'Aucun jeu de votre bibliothèque ne colle : importez-la depuis votre profil, ou élargissez le budget.' : 'Essayez une autre durée ou un autre rythme.'}
          </Empty>
        )}
        {(loading || (res && res.length > 0)) && <GameGrid games={res ?? []} reasons loading={loading} />}
      </div>
    </div>
  );
}
