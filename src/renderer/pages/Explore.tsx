import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, RotateCcw, SlidersHorizontal, Wand2 } from 'lucide-react';
import { api } from '../lib/api';
import { useStore, usePageState, useLoadEffect } from '../lib/store';
import { cx, debounce } from '../lib/util';
import { GameGrid, Empty, PageHead, Toggle } from '../components/ui';
import { CONCEPTS } from '../../shared/concepts';
import type { FacetGroup, GameCard, SearchFilters, SortKey } from '../../shared/types';

const SORTS: { k: SortKey; l: string }[] = [
  { k: 'pertinence', l: 'Les plus recommandables' },
  { k: 'note', l: 'Les mieux notés' },
  { k: 'popularite', l: 'Les plus populaires' },
  { k: 'pepite', l: 'Pépites méconnues' },
  { k: 'recent', l: 'Les plus récents' },
  { k: 'ancien', l: 'Les plus anciens' },
  { k: 'prix', l: 'Prix croissant' },
  { k: 'nom', l: 'Ordre alphabétique' },
  { k: 'hasard', l: 'Au hasard' },
];

const STORES: { k: string; l: string }[] = [
  { k: 'steam', l: 'Steam' },
  { k: 'gog', l: 'GOG' },
  { k: 'epic', l: 'Epic Games' },
  { k: 'gamepass', l: 'PC Game Pass' },
  { k: 'msstore', l: 'Microsoft Store' },
  { k: 'itch', l: 'itch.io' },
  { k: 'ubisoft', l: 'Ubisoft' },
  { k: 'bnet', l: 'Battle.net' },
  { k: 'humble', l: 'Humble' },
];

const LANGS: { k: string; l: string }[] = [
  { k: 'french', l: 'Français' },
  { k: 'english', l: 'Anglais' },
  { k: 'german', l: 'Allemand' },
  { k: 'spanish', l: 'Espagnol' },
  { k: 'italian', l: 'Italien' },
  { k: 'japanese', l: 'Japonais' },
  { k: 'portuguese', l: 'Portugais' },
  { k: 'russian', l: 'Russe' },
  { k: 'schinese', l: 'Chinois' },
];

const MODES: { k: 'solo' | 'coop' | 'multi' | 'local'; l: string }[] = [
  { k: 'solo', l: 'Solo' },
  { k: 'coop', l: 'Coopération' },
  { k: 'multi', l: 'Multijoueur' },
  { k: 'local', l: 'Écran partagé / local' },
];

const DURATIONS: { l: string; min?: number; max?: number }[] = [
  { l: 'Peu importe' },
  { l: 'Une soirée (< 4 h)', max: 4 },
  { l: 'Un week-end (< 12 h)', max: 12 },
  { l: 'Long (20 h et +)', min: 20 },
  { l: 'Sans fin (80 h et +)', min: 80 },
];

const POPULARITY: { l: string; min?: number; max?: number }[] = [
  { l: 'Tous' },
  { l: 'Confidentiels', min: 10, max: 500 },
  { l: 'Méconnus', min: 50, max: 3000 },
  { l: 'Connus', min: 3000 },
  { l: 'Incontournables', min: 50000 },
];

function Group({ title, children, open: initOpen = false, count, transient = false }: { title: string; children: ReactNode; open?: boolean; count?: number; transient?: boolean }) {
  // groupes ouverts ou fermés : retrouvés au retour (sauf pendant une recherche de tag, où tout s'ouvre)
  const [kept, setKept] = usePageState(`group:${title}`, initOpen);
  const [local, setLocal] = useState(initOpen);
  const [open, setOpen] = transient ? [local, setLocal] : [kept, setKept];
  return (
    <div className={cx('fgroup', open && 'open')}>
      <button onClick={() => setOpen(!open)}>
        <span>
          {title}
          {count ? <span style={{ color: 'var(--amber)', marginLeft: 6 }}>· {count}</span> : null}
        </span>
        <ChevronDown />
      </button>
      {open && <div className="body">{children}</div>}
    </div>
  );
}

export function ExplorePage({ params }: { params: Record<string, any> }) {
  const catalogVersion = useStore((s) => s.catalogVersion);
  const [facets, setFacets] = useState<FacetGroup[]>([]);
  // filtres, tags, tri et résultats : retrouvés tels quels en revenant d'une fiche
  const [f, setF] = usePageState<SearchFilters>('filters', () => params.filters ?? {});
  const [text, setText] = usePageState<string>('text', params.text ?? '');
  const [liveText, setLiveText] = usePageState<string>('liveText', params.text ?? '');
  const [sort, setSort] = usePageState<SortKey>('sort', params.sort ?? 'pertinence');
  const [items, setItems] = usePageState<GameCard[]>('items', []);
  const [total, setTotal] = usePageState('total', 0);
  const [loading, setLoading] = useState(false);
  const [dur, setDur] = usePageState('dur', 0);
  const [pop, setPop] = usePageState('pop', 0);
  const [tagQuery, setTagQuery] = usePageState('tagQuery', '');
  const reqId = useRef(0);

  useEffect(() => {
    api.facets().then(setFacets);
  }, [catalogVersion]);

  const setText2 = useMemo(() => debounce((v: string) => setText(v), 450), []);

  const filters = useMemo<SearchFilters>(() => {
    const d = DURATIONS[dur];
    const p = POPULARITY[pop];
    return { ...f, durationMax: d.max ?? null, durationMin: d.min ?? null, minReviews: p.min ?? f.minReviews, maxReviews: p.max };
  }, [f, dur, pop]);

  const run = useCallback(
    async (offset: number) => {
      const id = ++reqId.current;
      setLoading(true);
      try {
        const req = { filters, sort, offset, limit: 48 };
        const r = text.trim() ? await api.search({ ...req, text: text.trim() }) : await api.explore(req);
        if (id !== reqId.current) return;
        setTotal(r.total);
        setItems((prev) => (offset ? [...prev, ...r.items] : r.items));
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [filters, sort, text],
  );
  useLoadEffect(() => {
    setItems([]);
    run(0);
  }, [run, catalogVersion]);

  const tagState = (id: number) => (f.tagsAll?.includes(id) ? 1 : f.tagsNot?.includes(id) ? -1 : 0);
  const cycleTag = (id: number, neg = false) => {
    const s = tagState(id);
    const all = (f.tagsAll ?? []).filter((t) => t !== id);
    const not = (f.tagsNot ?? []).filter((t) => t !== id);
    if (neg) {
      if (s !== -1) not.push(id);
    } else if (s === 0) all.push(id);
    else if (s === 1) not.push(id);
    setF({ ...f, tagsAll: all, tagsNot: not });
  };
  const toggleIn = <K extends 'stores' | 'languages' | 'modes' | 'concepts'>(k: K, v: string) => {
    const cur = (f[k] as string[] | undefined) ?? [];
    setF({ ...f, [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const reset = () => {
    setF({});
    setDur(0);
    setPop(0);
    setText('');
    setLiveText('');
  };
  const active = (f.tagsAll?.length ?? 0) + (f.tagsNot?.length ?? 0) + (f.stores?.length ?? 0) + (f.languages?.length ?? 0) + (f.modes?.length ?? 0) + (f.concepts?.length ?? 0) + (dur ? 1 : 0) + (pop ? 1 : 0) +
    ['freeOnly', 'onSale', 'fitsPc', 'controller', 'deckVerified', 'frenchAudio', 'includeUpcoming', 'hideOwned', 'hideSeen', 'indie', 'yearMin', 'yearMax', 'priceMax', 'minReviewPct'].filter((k) => (f as any)[k] != null && (f as any)[k] !== false).length;

  const tq = tagQuery.trim().toLowerCase();

  return (
    <div className="page">
      <PageHead eyebrow="Explorer" title={<>Le catalogue, <span className="serif-it">à votre façon</span></>}>
        Combinez librement genres, ambiances, mécaniques, durée, prix, langues et plateformes. Un clic inclut un tag, un second l’exclut.
      </PageHead>
      <div className="explore">
        <aside className="filters">
          <div className="row" style={{ marginBottom: 8 }}>
            <SlidersHorizontal size={16} color="var(--amber)" />
            <b style={{ flex: 1 }}>Filtres{active ? ` (${active})` : ''}</b>
            {active > 0 && (
              <button className="btn sm ghost" onClick={reset}>
                <RotateCcw /> Tout effacer
              </button>
            )}
          </div>
          <div style={{ position: 'relative', margin: '6px 0 8px' }}>
            <input
              className="field"
              placeholder="Affiner par une description…"
              value={liveText}
              onChange={(e) => {
                setLiveText(e.target.value);
                setText2(e.target.value);
              }}
              style={{ paddingLeft: 34 }}
            />
            <Wand2 size={15} style={{ position: 'absolute', left: 11, top: 10, color: 'var(--text-3)' }} />
          </div>

          <Group title="Essentiel" open>
            <Toggle checked={!!f.freeOnly} onChange={(v) => setF({ ...f, freeOnly: v })}>Gratuits uniquement</Toggle>
            <Toggle checked={!!f.onSale} onChange={(v) => setF({ ...f, onSale: v })}>En promotion</Toggle>
            <Toggle checked={!!f.fitsPc} onChange={(v) => setF({ ...f, fitsPc: v })}>
              <span title="Écarte les jeux dont la configuration minimale dépasse votre PC (quand elle est connue)">Tourne sur mon PC</span>
            </Toggle>
            <Toggle checked={!!f.controller} onChange={(v) => setF({ ...f, controller: v })}>Jouable à la manette</Toggle>
            <Toggle checked={!!f.deckVerified} onChange={(v) => setF({ ...f, deckVerified: v })}>Vérifié Steam Deck</Toggle>
            <Toggle checked={!!f.hideOwned} onChange={(v) => setF({ ...f, hideOwned: v })}>Masquer les jeux possédés</Toggle>
            <Toggle checked={!!f.hideSeen} onChange={(v) => setF({ ...f, hideSeen: v })}>Masquer les jeux déjà consultés</Toggle>
            <Toggle checked={!!f.includeUpcoming} onChange={(v) => setF({ ...f, includeUpcoming: v, upcomingOnly: false })}>Inclure les jeux à venir</Toggle>
            <Toggle checked={!!f.upcomingOnly} onChange={(v) => setF({ ...f, upcomingOnly: v })}>Uniquement les jeux à venir</Toggle>
          </Group>

          <Group title="Production">
            <div className="seg">
              {[
                { v: null, l: 'Tous' },
                { v: 'indie', l: 'Indépendants' },
                { v: 'aaa', l: 'Gros studios' },
              ].map((o) => (
                <button key={String(o.v)} className={(f.indie ?? null) === o.v ? 'on' : ''} onClick={() => setF({ ...f, indie: o.v as any })}>
                  {o.l}
                </button>
              ))}
            </div>
          </Group>

          <Group title="Notoriété" count={pop ? 1 : 0}>
            <div className="chips">
              {POPULARITY.map((p, i) => (
                <button key={p.l} className={cx('chip', pop === i && 'on')} onClick={() => setPop(i)}>
                  {p.l}
                </button>
              ))}
            </div>
          </Group>

          <Group title="Avis des joueurs" count={f.minReviewPct ? 1 : 0}>
            <div className="chips">
              {[0, 70, 80, 90, 95].map((v) => (
                <button key={v} className={cx('chip', (f.minReviewPct ?? 0) === v && 'on')} onClick={() => setF({ ...f, minReviewPct: v || undefined })}>
                  {v ? `≥ ${v} %` : 'Tous'}
                </button>
              ))}
            </div>
          </Group>

          <Group title="Durée de jeu" count={dur ? 1 : 0}>
            <div className="chips">
              {DURATIONS.map((d, i) => (
                <button key={d.l} className={cx('chip', dur === i && 'on')} onClick={() => setDur(i)}>
                  {d.l}
                </button>
              ))}
            </div>
            <p className="muted" style={{ fontSize: 11.5, margin: '8px 0 0' }}>Estimée d’après le temps de jeu médian (SteamSpy) et les tags.</p>
          </Group>

          <Group title="Prix" count={f.priceMax != null ? 1 : 0}>
            <div className="chips">
              {[null, 0, 500, 1000, 2000, 3000].map((v) => (
                <button key={String(v)} className={cx('chip', (f.priceMax ?? null) === v && 'on')} onClick={() => setF({ ...f, priceMax: v })}>
                  {v == null ? 'Tous' : v === 0 ? 'Gratuit' : `≤ ${v / 100} €`}
                </button>
              ))}
            </div>
          </Group>

          <Group title="Années de sortie" count={f.yearMin || f.yearMax ? 1 : 0}>
            <div className="range">
              <input type="number" placeholder="De" min={1970} max={2035} value={f.yearMin ?? ''} onChange={(e) => setF({ ...f, yearMin: e.target.value ? +e.target.value : undefined })} />
              <span className="muted">à</span>
              <input type="number" placeholder="À" min={1970} max={2035} value={f.yearMax ?? ''} onChange={(e) => setF({ ...f, yearMax: e.target.value ? +e.target.value : undefined })} />
            </div>
          </Group>

          <Group title="Modes de jeu" count={f.modes?.length}>
            <div className="chips">
              {MODES.map((m) => (
                <button key={m.k} className={cx('chip', f.modes?.includes(m.k) && 'on')} onClick={() => toggleIn('modes', m.k)}>
                  {m.l}
                </button>
              ))}
            </div>
          </Group>

          <Group title="Boutiques et abonnements" count={f.stores?.length}>
            <div className="chips">
              {STORES.map((s) => (
                <button key={s.k} className={cx('chip', f.stores?.includes(s.k) && 'on')} onClick={() => toggleIn('stores', s.k)}>
                  {s.l}
                </button>
              ))}
            </div>
          </Group>

          <Group title="Langues" count={(f.languages?.length ?? 0) + (f.frenchAudio ? 1 : 0)}>
            <div className="chips">
              {LANGS.map((s) => (
                <button key={s.k} className={cx('chip', f.languages?.includes(s.k) && 'on')} onClick={() => toggleIn('languages', s.k)}>
                  {s.l}
                </button>
              ))}
            </div>
            <Toggle checked={!!f.frenchAudio} onChange={(v) => setF({ ...f, frenchAudio: v })}>Doublage français</Toggle>
          </Group>

          <Group title="Ce qu’en disent les joueurs" count={f.concepts?.length}>
            <div className="tagpick">
              {CONCEPTS.map((c) => (
                <button key={c.id} className={cx('chip', f.concepts?.includes(c.id) && 'on')} onClick={() => toggleIn('concepts', c.id)} title={c.reason}>
                  {c.label}
                </button>
              ))}
            </div>
          </Group>

          <div style={{ margin: '14px 0 4px' }}>
            <input className="field" placeholder="Chercher un tag…" value={tagQuery} onChange={(e) => setTagQuery(e.target.value)} />
          </div>
          {facets.map((g) => {
            const tags = tq ? g.tags.filter((t) => t.name.toLowerCase().includes(tq)) : g.tags;
            if (!tags.length) return null;
            const n = g.tags.filter((t) => tagState(t.id) !== 0).length;
            return (
              <Group key={g.dim + (tq ? ':q' : '')} title={g.label} count={n} open={!!tq || ['genre', 'ambiance'].includes(g.dim)} transient={!!tq}>
                <div className="tagpick">
                  {tags.slice(0, tq ? 60 : 90).map((t) => {
                    const s = tagState(t.id);
                    return (
                      <button
                        key={t.id}
                        className={cx('chip', s === 1 && 'on', s === -1 && 'neg')}
                        onClick={() => cycleTag(t.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          cycleTag(t.id, true);
                        }}
                        title="Clic : inclure · second clic ou clic droit : exclure"
                      >
                        {t.name} <span className="n">{t.count >= 1000 ? `${Math.round(t.count / 1000)}k` : t.count}</span>
                      </button>
                    );
                  })}
                </div>
              </Group>
            );
          })}
        </aside>
        <section>
          <div className="toolbar">
            <span className="count">{loading && !items.length ? 'Recherche…' : `${total.toLocaleString('fr-FR')} jeux`}</span>
            <span className="grow" />
            <select className="field" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {SORTS.map((s) => (
                <option key={s.k} value={s.k}>
                  {s.l}
                </option>
              ))}
            </select>
          </div>
          {!loading && !items.length ? (
            <Empty title="Aucun jeu ne passe tous ces filtres">Retirez un ou deux critères pour élargir la recherche.</Empty>
          ) : (
            <GameGrid games={items} reasons={!!text.trim()} loading={loading} hasMore={items.length < total} onMore={() => !loading && run(items.length)} />
          )}
        </section>
      </div>
    </div>
  );
}
