import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Sparkles, UserRound } from 'lucide-react';
import { api } from '../lib/api';
import { navigate, useStore, usePageState, useLoadEffect } from '../lib/store';
import { img, cx } from '../lib/util';
import { GameGrid, ICONS, PageHead, Empty, Loader } from '../components/ui';
import type { CollectionInfo, GameCard } from '../../shared/types';

export function CollectionsPage() {
  const catalogVersion = useStore((s) => s.catalogVersion);
  const [colls, setColls] = useState<CollectionInfo[] | null>(null);
  useEffect(() => {
    api.collections(3).then(setColls);
  }, [catalogVersion]);
  return (
    <div className="page">
      <PageHead eyebrow="Collections" title={<>Des chemins de traverse <span className="serif-it">à travers le jeu vidéo</span></>}>
        Chaque collection est calculée en direct à partir des données du catalogue et de ce qu’en disent les joueurs — aucune n’est figée
        ni sponsorisée.
      </PageHead>
      {!colls ? (
        <Loader />
      ) : (
        <div className="coll-grid">
          {colls.map((c, k) => (
            <CollTile key={c.id} c={c} k={k} />
          ))}
        </div>
      )}
    </div>
  );
}

function CollTile({ c, k }: { c: CollectionInfo; k: number }) {
  const Icon = ICONS[c.icon] ?? Sparkles;
  return (
    <motion.button
      className="coll"
      style={{ ['--acc' as any]: c.accent }}
      onClick={() => navigate('collection', { id: c.id })}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0, transition: { delay: Math.min(k * 0.035, 0.5), duration: 0.5 } }}
    >
      <div className="stack">
        {(c.preview ?? []).slice(0, 3).map((g) => (
          <img key={g.id} src={img(g.img.portrait ?? g.img.capsule)} alt="" loading="lazy" />
        ))}
      </div>
      {c.count != null && <span className="pill n">{c.count.toLocaleString('fr-FR')} jeux</span>}
      <div className="ic">
        <Icon />
      </div>
      <h3>{c.title}</h3>
      <p>{c.subtitle}</p>
    </motion.button>
  );
}

export function CollectionPage({ params }: { params: Record<string, any> }) {
  const id = params.id as string;
  const catalogVersion = useStore((s) => s.catalogVersion);
  // classement choisi et jeux chargés : retrouvés tels quels en revenant d'une fiche
  const [info, setInfo] = usePageState<CollectionInfo | null>('info', null);
  const [items, setItems] = usePageState<GameCard[]>('items', []);
  const [total, setTotal] = usePageState('total', 0);
  // en chargement dès l'arrivée, sauf si les jeux sont retrouvés
  const [loading, setLoading] = useState(() => items.length === 0);
  const [personal, setPersonal] = usePageState('personal', false);
  const req = useRef(0);
  const load = useCallback(
    async (offset: number) => {
      const r = ++req.current;
      setLoading(true);
      const res = await api.collection(id, offset, 48, personal);
      if (r !== req.current) return;
      setInfo(res.info);
      setTotal(res.total);
      setItems((p) => (offset ? [...p, ...res.items] : res.items));
      setLoading(false);
    },
    [id, personal],
  );
  useLoadEffect(() => {
    setItems([]);
    load(0);
  }, [load, catalogVersion]);
  const Icon = info ? ICONS[info.icon] ?? Sparkles : Sparkles;
  return (
    <div className="page" style={info ? { ['--acc' as any]: info.accent } : undefined}>
      <PageHead
        eyebrow="Collection"
        title={
          <span className="row" style={{ gap: 16 }}>
            <Icon style={{ width: 38, height: 38, color: info?.accent }} />
            {info?.title ?? '…'}
          </span>
        }
        right={
          <div className="seg">
            <button className={cx(!personal && 'on')} onClick={() => setPersonal(false)}>
              <Sparkles size={13} style={{ verticalAlign: -2, marginRight: 5 }} /> Classement général
            </button>
            <button className={cx(personal && 'on')} onClick={() => setPersonal(true)}>
              <UserRound size={13} style={{ verticalAlign: -2, marginRight: 5 }} /> Selon mes goûts
            </button>
          </div>
        }
      >
        {info?.subtitle}
        {total > 0 && <span className="muted"> · {total.toLocaleString('fr-FR')} jeux</span>}
      </PageHead>
      {!loading && !items.length ? (
        <Empty title="Collection vide pour l’instant">Le catalogue se remplit encore : revenez un peu plus tard.</Empty>
      ) : (
        <GameGrid games={items} reasons={personal} loading={loading} hasMore={items.length < total} onMore={() => !loading && load(items.length)} />
      )}
    </div>
  );
}
