import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Bookmark, Gift, Info, Sparkles, Wand2 } from 'lucide-react';
import { api } from '../lib/api';
import { img, fmtDate, cx } from '../lib/util';
import { navigate, openGame, setAmbient, useStore } from '../lib/store';
import { Shelf, ICONS, updateUser, useUserStates } from '../components/ui';
import type { CollectionInfo, GameCard } from '../../shared/types';

type EpicFree = Awaited<ReturnType<typeof api.epicFree>>[number];

export function HomePage() {
  const catalogVersion = useStore((s) => s.catalogVersion);
  const userVersion = useStore((s) => s.userVersion);
  // seul le compteur compte ici (et seulement tant que le catalogue est petit) : pas de nouveau rendu à chaque tick de synchro
  const smallCount = useStore((s) => (s.sync?.running && (s.sync.counts.games ?? 0) < 20000 ? s.sync.counts.games : 0));
  const [hero, setHero] = useState<GameCard[]>([]);
  const [recs, setRecs] = useState<{ ready: boolean; items: GameCard[] } | null>(null);
  const [colls, setColls] = useState<CollectionInfo[] | null>(null);
  const [epic, setEpic] = useState<EpicFree[]>([]);
  const [gems, setGems] = useState<GameCard[]>([]);
  const [upcoming, setUpcoming] = useState<GameCard[]>([]);

  useEffect(() => {
    let alive = true;
    api.recommendations(24).then(async (r) => {
      if (!alive) return;
      setRecs(r);
      let pool = r.ready ? r.items : [];
      if (pool.length < 5) {
        const c = await api.collection('chefs-doeuvre', 0, 30);
        pool = [...pool, ...c.items.sort(() => Math.random() - 0.5)];
      }
      if (alive) setHero(pool.filter((g) => g.img.hero || g.img.capsule).slice(0, 5));
    });
    api.collections(14).then((c) => alive && setColls(c));
    api.gems(16).then((g) => alive && setGems(g.items));
    api.upcoming(16).then((u) => alive && setUpcoming(u.items));
    api.epicFree().then((e) => alive && setEpic(e)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [catalogVersion, userVersion]);

  const small = smallCount > 0;

  return (
    <div className="page">
      <Hero games={hero} />
      {small && (
        <div className="notice mb">
          <Info />
          <div>
            Atlas est en train de rassembler le catalogue ({smallCount.toLocaleString('fr-FR')} jeux pour l’instant). Les
            recommandations s’affineront d’elles-mêmes à mesure que les données arrivent.
          </div>
        </div>
      )}
      {recs?.ready ? (
        <Shelf
          title={<>Choisis pour <span className="serif-it">vous</span></>}
          subtitle="D’après vos favoris, vos notes et vos coups de cœur"
          games={recs.items}
          reasons
          action={<button className="btn sm ghost" onClick={() => navigate('pour-vous')}>Tout voir <ArrowRight /></button>}
        />
      ) : (
        recs && <StartCard />
      )}
      {epic.length > 0 && <EpicShelf items={epic} />}
      {(colls ?? []).slice(0, 4).map((c) => (
        <CollShelf key={c.id} c={c} />
      ))}
      {gems.length > 0 && (
        <Shelf
          title="Radar à pépites"
          subtitle="Encensés par leurs joueurs, ignorés par presque tout le monde"
          games={gems}
          action={<button className="btn sm ghost" onClick={() => navigate('pepites')}>Ouvrir le radar <ArrowRight /></button>}
        />
      )}
      {(colls ?? []).slice(4, 9).map((c) => (
        <CollShelf key={c.id} c={c} />
      ))}
      {upcoming.length > 0 && (
        <Shelf
          title="Bientôt dans la nuit"
          subtitle="Les sorties à venir qui pourraient vous parler"
          games={upcoming}
          action={<button className="btn sm ghost" onClick={() => navigate('sorties')}>Radar des sorties <ArrowRight /></button>}
        />
      )}
      {(colls ?? []).slice(9).map((c) => (
        <CollShelf key={c.id} c={c} />
      ))}
      {!colls && <Shelf title="Chargement…" games={[]} loading />}
    </div>
  );
}

function CollShelf({ c }: { c: CollectionInfo }) {
  const Icon = ICONS[c.icon] ?? Sparkles;
  if (!c.preview?.length) return null;
  return (
    <Shelf
      title={
        <span className="row" style={{ gap: 10 }}>
          <Icon style={{ width: 20, height: 20, color: c.accent }} /> {c.title}
        </span>
      }
      subtitle={c.subtitle}
      games={c.preview}
      action={
        <button className="btn sm ghost" onClick={() => navigate('collection', { id: c.id })}>
          {c.count ? `${c.count.toLocaleString('fr-FR')} jeux` : 'Tout voir'} <ArrowRight />
        </button>
      }
    />
  );
}

function Hero({ games }: { games: GameCard[] }) {
  const [i, setI] = useState(0);
  const states = useUserStates(games.map((g) => g.id));
  const g = games[i];
  useEffect(() => {
    if (games.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % games.length), 9000);
    return () => clearInterval(t);
  }, [games.length, i]);
  useEffect(() => {
    if (g) setAmbient(g.img.hero ?? g.img.capsule);
  }, [g]);
  useEffect(() => () => setAmbient(null), []);
  if (!g) return <div className="hero"><div className="skel" style={{ position: 'absolute', inset: 0, borderRadius: 0 }} /></div>;
  const st = states[g.id];
  return (
    <section className="hero">
      <AnimatePresence mode="popLayout">
        <motion.div key={g.id} className="hero-bg" initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}>
          <img src={img(g.img.hero ?? g.img.capsule)} alt="" />
        </motion.div>
      </AnimatePresence>
      <AnimatePresence mode="wait">
        <motion.div key={g.id} className="hero-content" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}>
          <div className="eyebrow">{g.score != null ? `Pertinence ${g.score} %` : 'Repéré dans l’atlas'}</div>
          <h1 className="h-display h-xl" style={{ margin: '12px 0 0' }}>{g.name}</h1>
          {g.reasons?.length ? (
            <p>{g.reasons.slice(0, 2).join(' · ')}</p>
          ) : (
            <p>{g.shortDesc ?? g.tags.slice(0, 5).map((t) => t.name).join(' · ')}</p>
          )}
          <div className="row wrap">
            <button className="btn primary lg" onClick={() => openGame(g.id)}>
              Découvrir <ArrowRight />
            </button>
            <button className={cx('btn lg', st?.wishlist && 'on')} onClick={() => updateUser(g.id, { wishlist: !st?.wishlist }, g.name)}>
              <Bookmark fill={st?.wishlist ? 'currentColor' : 'none'} /> À découvrir
            </button>
            <button className="btn lg ghost" onClick={() => navigate('similaires', { ids: [g.id] })}>
              Jeux similaires
            </button>
          </div>
        </motion.div>
      </AnimatePresence>
      <div className="hero-dots">
        {games.map((x, k) => (
          <button key={x.id} className={cx(k === i && 'on')} onClick={() => setI(k)} aria-label={x.name} />
        ))}
      </div>
      <div className="hero-thumbs">
        {games.map((x, k) => (
          <button key={x.id} className={cx(k === i && 'on')} onClick={() => setI(k)} title={x.name}>
            <img src={img(x.img.capsule ?? x.img.header)} alt="" />
          </button>
        ))}
      </div>
    </section>
  );
}

function StartCard() {
  return (
    <section className="panel mb" style={{ display: 'flex', gap: 24, alignItems: 'center', padding: '26px 30px', marginBottom: 38 }}>
      <Sparkles style={{ width: 34, height: 34, color: 'var(--amber)', flex: 'none' }} />
      <div className="grow">
        <h3 style={{ margin: 0 }}>Apprenez à Atlas ce que vous aimez</h3>
        <div className="muted" style={{ marginTop: 4 }}>
          Ajoutez quelques favoris, notez des jeux ou importez votre bibliothèque Steam : les recommandations deviennent alors vraiment personnelles.
        </div>
      </div>
      <button className="btn" onClick={() => navigate('swipe')}>Mode swipe</button>
      <button className="btn primary" onClick={() => navigate('profil')}>
        <Wand2 /> Construire mon profil
      </button>
    </section>
  );
}

function EpicShelf({ items }: { items: EpicFree[] }) {
  return (
    <section className="shelf">
      <div className="shelf-head">
        <div className="grow">
          <h2 className="row" style={{ gap: 10 }}>
            <Gift style={{ width: 21, height: 21, color: 'var(--amber)' }} /> Offerts sur l’Epic Games Store
          </h2>
          <p>Gratuits à récupérer pour une durée limitée (données officielles d’Epic)</p>
        </div>
      </div>
      <div className="cols-3" style={{ gridTemplateColumns: `repeat(${Math.min(4, items.length)}, 1fr)` }}>
        {items.slice(0, 4).map((e) => (
          <div
            key={e.title}
            className="epic-card"
            onClick={() => (e.gameId ? openGame(e.gameId) : e.slug && api.openExternal(`https://store.epicgames.com/fr/p/${e.slug}`))}
          >
            {e.image && <img src={img(e.image)} alt="" />}
            <div className="ov">
              <span className="pill" style={{ alignSelf: 'flex-start', marginBottom: 8 }}>
                {e.current ? `Gratuit jusqu’au ${fmtDate(e.end / 1000)}` : `Gratuit dès le ${fmtDate(e.start / 1000)}`}
              </span>
              <b>{e.title}</b>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
