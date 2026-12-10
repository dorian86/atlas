import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, Layers, Fingerprint } from 'lucide-react';
import { api } from '../lib/api';
import { navigate, useStore, usePageState, useLoadEffect } from '../lib/store';
import { GameGrid, PageHead, Empty } from '../components/ui';
import type { GameCard } from '../../shared/types';

function usePaged(fetcher: (offset: number) => Promise<{ total: number; items: GameCard[] } & Record<string, any>>, deps: unknown[]) {
  // jeux déjà chargés : retrouvés tels quels (et à la même hauteur) en revenant d'une fiche
  const [items, setItems] = usePageState<GameCard[]>('items', []);
  const [total, setTotal] = usePageState('total', 0);
  // en chargement dès l'arrivée, sauf si les jeux sont retrouvés
  const [loading, setLoading] = useState(() => items.length === 0);
  const [extra, setExtra] = usePageState<Record<string, any>>('extra', {});
  const req = useRef(0);
  const load = useCallback(async (offset: number) => {
    const r = ++req.current;
    setLoading(true);
    const res = await fetcher(offset);
    if (r !== req.current) return;
    setTotal(res.total);
    setExtra(res);
    setItems((p) => (offset ? [...p, ...res.items] : res.items));
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useLoadEffect(() => {
    setItems([]);
    load(0);
  }, [load]);
  return { items, total, loading, extra, more: () => !loading && items.length < total && load(items.length) };
}

export function ForYouPage() {
  const v = useStore((s) => s.catalogVersion);
  const u = useStore((s) => s.userVersion);
  // on ne recalcule pas à chaque clic : seulement en arrivant sur la page ou si le catalogue change
  const [userSnap] = usePageState('userSnap', u);
  const p = usePaged((o) => api.recommendations(36, o), [v, userSnap]);
  return (
    <div className="page">
      <PageHead
        eyebrow="Pour vous"
        title={<>Votre sélection <span className="serif-it">sur mesure</span></>}
        right={
          <button className="btn" onClick={() => navigate('profil')}>
            <Fingerprint /> Mon ADN de joueur
          </button>
        }
      >
        Calculée à partir de vos favoris, notes, jeux terminés, swipes et de votre bibliothèque. Elle évolue à chaque interaction.
      </PageHead>
      {!p.loading && !p.extra.ready ? (
        <Empty icon={Sparkles} title="Atlas ne vous connaît pas encore" action={
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn primary" onClick={() => navigate('swipe')}><Layers /> Quelques swipes</button>
            <button className="btn" onClick={() => navigate('profil')}>Importer ma bibliothèque</button>
          </div>
        }>
          Ajoutez au moins deux ou trois jeux en favoris, notez-en quelques-uns ou importez votre bibliothèque Steam.
        </Empty>
      ) : (
        <GameGrid games={p.items} reasons loading={p.loading} hasMore={p.items.length < p.total} onMore={p.more} />
      )}
    </div>
  );
}

export function GemsPage() {
  const v = useStore((s) => s.catalogVersion);
  const p = usePaged((o) => api.gems(36, o), [v]);
  return (
    <div className="page">
      <PageHead eyebrow="Radar à pépites" title={<>Des trésors <span className="serif-it">que presque personne n’a vus</span></>}>
        Des jeux adorés par ceux qui y ont joué mais restés dans l’ombre : très bien notés, peu d’avis, et proches de vos goûts quand
        Atlas les connaît.
      </PageHead>
      {!p.loading && !p.items.length ? (
        <Empty title="Le radar ne capte rien pour l’instant">Le catalogue est encore en cours de construction.</Empty>
      ) : (
        <GameGrid games={p.items} reasons loading={p.loading} hasMore={p.items.length < p.total} onMore={p.more} />
      )}
    </div>
  );
}

export function UpcomingPage() {
  const v = useStore((s) => s.catalogVersion);
  const p = usePaged((o) => api.upcoming(36, o), [v]);
  return (
    <div className="page">
      <PageHead eyebrow="Radar des sorties" title={<>Ce qui arrive <span className="serif-it">bientôt</span></>}>
        {p.extra.personalized
          ? 'Les jeux à venir classés selon votre profil et l’attente qu’ils suscitent.'
          : 'Les jeux à venir les plus attendus. Ajoutez des favoris pour un radar personnalisé.'}
      </PageHead>
      {!p.loading && !p.items.length ? (
        <Empty title="Aucune sortie détectée">Le catalogue des sorties à venir se remplit lors de la synchronisation.</Empty>
      ) : (
        <GameGrid games={p.items} reasons={!!p.extra.personalized} loading={p.loading} hasMore={p.items.length < p.total} onMore={p.more} />
      )}
    </div>
  );
}
