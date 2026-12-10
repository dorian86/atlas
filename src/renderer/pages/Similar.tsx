import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, X, GitCompareArrows, Search } from 'lucide-react';
import { api } from '../lib/api';
import { navigate, useStore, usePageState, useLoadEffect } from '../lib/store';
import { img, cx, debounce, fmtYear } from '../lib/util';
import { GameGrid, PageHead, Toggle, Empty } from '../components/ui';
import type { GameCard, SearchFilters } from '../../shared/types';

export function GamePicker({ onPick, placeholder = 'Ajouter un jeu…', exclude = [] }: { onPick: (g: GameCard) => void; placeholder?: string; exclude?: number[] }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<GameCard[]>([]);
  const [open, setOpen] = useState(false);
  const lookup = useRef(
    debounce(async (t: string) => {
      if (t.trim().length < 2) return setHits([]);
      setHits(await api.titleSearch(t, 8));
    }, 150),
  ).current;
  return (
    <div className="omnibox" style={{ width: 340 }}>
      <Search />
      <input
        value={q}
        placeholder={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          lookup(e.target.value);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && hits.length > 0 && (
        <div className="omni-pop">
          {hits
            .filter((g) => !exclude.includes(g.id))
            .map((g) => (
              <div
                key={g.id}
                className="omni-row"
                onMouseDown={() => {
                  onPick(g);
                  setQ('');
                  setHits([]);
                }}
              >
                <img src={img(g.img.header ?? g.img.capsule)} alt="" />
                <div style={{ minWidth: 0 }}>
                  <div className="t">{g.name}</div>
                  <div className="s">{[fmtYear(g.releaseTs), g.developers[0]].filter(Boolean).join(' · ')}</div>
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

export function SimilarPage({ params }: { params: Record<string, any> }) {
  const catalogVersion = useStore((s) => s.catalogVersion);
  // jeux choisis, réglages et résultats : retrouvés tels quels en revenant d'une fiche
  const [seeds, setSeeds] = usePageState<GameCard[]>('seeds', []);
  const [audace, setAudace] = usePageState('audace', 0.3);
  const [excludeFranchise, setExcludeFranchise] = usePageState('excludeFranchise', true);
  const [filters, setFilters] = usePageState<SearchFilters>('filters', {});
  const [items, setItems] = usePageState<GameCard[]>('items', []);
  const [total, setTotal] = usePageState('total', 0);
  const [loading, setLoading] = useState(false);
  const req = useRef(0);

  // jeux de départ passés par un lien (« Jeux similaires » d'une fiche) ; au retour, on garde ceux de l'utilisateur
  useLoadEffect(() => {
    const ids = (params.ids as number[]) ?? [];
    if (ids.length) api.cards(ids).then(setSeeds);
  }, [JSON.stringify(params.ids ?? [])], 'seeds');

  const ids = seeds.map((s) => s.id);
  const run = useCallback(
    async (offset: number) => {
      if (!ids.length) return;
      const r = ++req.current;
      setLoading(true);
      const res = await api.similar({ ids, audace, excludeFranchise, filters, offset, limit: 36 });
      if (r !== req.current) return;
      setTotal(res.total);
      setItems((p) => (offset ? [...p, ...res.items] : res.items));
      setLoading(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids.join(','), audace, excludeFranchise, filters],
  );
  const debouncedRun = useRef(debounce((fn: () => void) => fn(), 250)).current;
  useLoadEffect(() => {
    debouncedRun(() => {
      setItems([]);
      run(0);
    });
  }, [run, catalogVersion]);

  const add = (g: GameCard) => setSeeds((s) => (s.some((x) => x.id === g.id) ? s : [...s, g].slice(0, 6)));
  const remove = (id: number) => setSeeds((s) => s.filter((x) => x.id !== id));
  const flag = (k: keyof SearchFilters, v: any) => setFilters((f) => ({ ...f, [k]: f[k] === v ? undefined : v }));

  return (
    <div className="page">
      <PageHead eyebrow="Jeux similaires" title={<>Trouvez les âmes sœurs <span className="serif-it">de vos jeux préférés</span></>}>
        Combinez jusqu’à six jeux : Atlas cherche ce qu’ils ont en commun — ambiance, émotions, narration, mécaniques, et ce que
        racontent leurs joueurs.
      </PageHead>
      <div className="panel mb">
        <div className="seedbar">
          {seeds.map((s) => (
            <div key={s.id} className="seed">
              <img src={img(s.img.capsule ?? s.img.header)} alt="" />
              <b title={s.name}>{s.name}</b>
              <button className="qbtn" style={{ width: 26, height: 26 }} onClick={() => remove(s.id)} aria-label="Retirer">
                <X size={13} />
              </button>
            </div>
          ))}
          <GamePicker onPick={add} placeholder={seeds.length ? 'Combiner avec un autre jeu…' : 'Un jeu que vous avez adoré…'} exclude={ids} />
        </div>
        <div className="divider" />
        <div className="row wrap" style={{ gap: 26 }}>
          <div style={{ width: 340 }}>
            <div className="row" style={{ justifyContent: 'space-between', fontSize: 12.5, marginBottom: 8 }}>
              <b>Fidèle au modèle</b>
              <span className="muted">Audace</span>
              <b>Ose l’inattendu</b>
            </div>
            <input type="range" className="slider" min={0} max={1} step={0.05} value={audace} style={{ ['--p' as any]: `${audace * 100}%` }} onChange={(e) => setAudace(+e.target.value)} />
          </div>
          <Toggle checked={excludeFranchise} onChange={setExcludeFranchise}>Écarter la même série</Toggle>
          <div className="chips">
            <button className={cx('chip', filters.freeOnly && 'on')} onClick={() => flag('freeOnly', true)}>Gratuits</button>
            <button className={cx('chip', filters.maxReviews === 5000 && 'on')} onClick={() => flag('maxReviews', 5000)}>Méconnus</button>
            <button className={cx('chip', filters.minReviewPct === 85 && 'on')} onClick={() => flag('minReviewPct', 85)}>Très bien notés</button>
            <button className={cx('chip', filters.durationMax === 6 && 'on')} onClick={() => flag('durationMax', 6)}>Courts</button>
            <button className={cx('chip', !!filters.languages?.length && 'on')} onClick={() => setFilters((f) => ({ ...f, languages: f.languages?.length ? undefined : ['french'] }))}>En français</button>
            <button className={cx('chip', filters.hideOwned && 'on')} onClick={() => flag('hideOwned', true)}>Non possédés</button>
          </div>
        </div>
      </div>
      {!seeds.length ? (
        <Empty icon={GitCompareArrows} title="Choisissez un jeu de départ">
          Tapez le nom d’un jeu que vous avez aimé — puis ajoutez-en d’autres pour trouver leur point commun.
          <span style={{ display: 'block', marginTop: 16 }}>
            <button className="btn" onClick={() => api.userList('favoris', 0, 4).then((r) => (r.items.length ? setSeeds(r.items) : navigate('profil')))}>
              <Plus /> Partir de mes favoris
            </button>
          </span>
        </Empty>
      ) : !loading && !items.length ? (
        <Empty title="Aucun jeu ne correspond">Essayez de retirer un filtre ou d’augmenter l’audace.</Empty>
      ) : (
        <GameGrid games={items} reasons loading={loading} hasMore={items.length < total && items.length < 400} onMore={() => !loading && run(items.length)} />
      )}
    </div>
  );
}
