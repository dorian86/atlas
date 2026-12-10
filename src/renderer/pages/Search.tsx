import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Sparkles, Wand2, History, X, Info } from 'lucide-react';
import { api } from '../lib/api';
import { navigate, useStore, usePageState, useLoadEffect } from '../lib/store';
import { GameGrid, Empty, PageHead } from '../components/ui';
import type { GameCard, ParsedIntent, SortKey } from '../../shared/types';

export const EXAMPLES = [
  'Un jeu d’horreur psychologique qui joue avec le joueur',
  'Un monde ouvert avec beaucoup d’exploration comme Zelda Breath of the Wild',
  'Un jeu avec une histoire bouleversante',
  'Un petit jeu indé original qui se termine en une soirée',
  'Un jeu addictif auquel je peux jouer des centaines d’heures',
  'Une enquête où il faut vraiment réfléchir, sans combat',
  'Un jeu coop pour jouer à deux en local sur le canapé',
  'Un jeu cosy et relaxant pour décompresser après le travail',
  'Un roguelike difficile mais juste, avec beaucoup de rejouabilité',
  'Quelque chose de vraiment étrange que personne ne connaît',
  'Un jeu narratif à choix avec plusieurs fins',
  'Un jeu comme Outer Wilds avec des mystères à percer',
];

const SORTS: { k: SortKey; l: string }[] = [
  { k: 'pertinence', l: 'Pertinence' },
  { k: 'note', l: 'Mieux notés' },
  { k: 'pepite', l: 'Pépites' },
  { k: 'popularite', l: 'Populaires' },
  { k: 'recent', l: 'Récents' },
];

export function SearchPage({ params }: { params: Record<string, any> }) {
  const q = (params.q as string) ?? '';
  // texte, tri et résultats : retrouvés tels quels en revenant d'une fiche
  const [text, setText] = usePageState('text', q);
  const [items, setItems] = usePageState<GameCard[]>('items', []);
  const [total, setTotal] = usePageState('total', 0);
  const [intent, setIntent] = usePageState<ParsedIntent | null>('intent', null);
  const [mode, setMode] = usePageState<string>('mode', '');
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = usePageState<SortKey>('sort', 'pertinence');
  const [recent, setRecent] = useState<string[]>([]);
  const catalogVersion = useStore((s) => s.catalogVersion);
  const reqId = useRef(0);

  useLoadEffect(() => setText(q), [q], 'text');
  useEffect(() => api.warmSearch(), []);
  useEffect(() => {
    if (!q) api.recentSearches().then(setRecent);
  }, [q]);

  const run = useCallback(
    async (offset: number) => {
      if (!q) return;
      const id = ++reqId.current;
      setLoading(true);
      try {
        const r = await api.search({ text: q, sort, offset, limit: 36 });
        if (id !== reqId.current) return;
        setTotal(r.total);
        setIntent(r.intent ?? null);
        setMode(r.mode);
        setItems((prev) => (offset ? [...prev, ...r.items] : r.items));
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [q, sort],
  );

  useLoadEffect(() => {
    setItems([]);
    run(0);
    if (q) api.logSearch(q);
  }, [run, catalogVersion]);

  const submit = () => {
    const t = text.trim();
    if (t) navigate('recherche', { q: t });
  };

  return (
    <div className="page">
      <PageHead eyebrow="Recherche magique" title={<>Décrivez le jeu <span className="serif-it">que vous cherchez</span></>}>
        Écrivez comme vous parleriez à un ami passionné. Atlas comprend les ambiances, les émotions, les mécaniques, les références à
        d’autres jeux — tout est analysé sur votre PC, sans service d’IA payant.
      </PageHead>
      <div className="ask">
        <textarea
          value={text}
          autoFocus={!q}
          placeholder="Un jeu d’horreur psychologique qui joue avec le joueur…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button className="btn primary" onClick={submit}>
          <Wand2 /> Chercher
        </button>
      </div>

      {!q && (
        <>
          {recent.length > 0 && (
            <>
              <div className="step-label">
                <History size={14} /> Vos dernières recherches
              </div>
              <div className="chips mb">
                {recent.map((r) => (
                  <button key={r} className="chip" onClick={() => navigate('recherche', { q: r })}>
                    {r}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="step-label">
            <Sparkles size={14} /> Quelques idées pour commencer
          </div>
          <div className="examples">
            {EXAMPLES.map((e) => (
              <button key={e} className="example" onClick={() => navigate('recherche', { q: e })}>
                « {e} »
              </button>
            ))}
          </div>
        </>
      )}

      {q && (
        <>
          {mode === 'langage' && intent && (intent.summary.length > 0 || intent.references.length > 0) && (
            <div className="understood">
              <span className="lbl">
                <Sparkles /> Atlas a compris
              </span>
              {intent.references.map((r) => (
                <span key={r.name} className="chip dim-concept">
                  comme {r.name}
                </span>
              ))}
              {intent.summary.map((s) => (
                <span key={s} className={s.startsWith('sans ') ? 'chip neg' : 'chip'}>
                  {s}
                </span>
              ))}
            </div>
          )}
          {mode === 'langage' && intent && !intent.summary.length && !intent.references.length && (
            <div className="notice mb">
              <Info />
              <div>Aucun mot-clé précis reconnu : les résultats viennent uniquement de la compréhension sémantique de votre phrase.</div>
            </div>
          )}
          <div className="toolbar">
            <span className="count">
              {loading && !items.length
                ? 'Recherche en cours…'
                : mode === 'titre'
                  ? `${total.toLocaleString('fr-FR')} jeu${total > 1 ? 'x' : ''} correspondant au titre`
                  : `${total.toLocaleString('fr-FR')} résultats classés par pertinence`}
            </span>
            <span className="grow" />
            {mode === 'langage' && (
              <div className="seg">
                {SORTS.map((s) => (
                  <button key={s.k} className={sort === s.k ? 'on' : ''} onClick={() => setSort(s.k)}>
                    {s.l}
                  </button>
                ))}
              </div>
            )}
            {mode === 'titre' && (
              <button className="btn sm" onClick={() => navigate('explorer', { text: q })}>
                Voir dans l’explorateur <ArrowRight />
              </button>
            )}
            <button className="btn sm ghost" onClick={() => navigate('recherche')}>
              <X /> Effacer
            </button>
          </div>
          {!loading && !items.length ? (
            <Empty title="Rien trouvé dans l’atlas">
              Essayez une formulation plus large, ou décrivez plutôt l’ambiance et ce que vous aimeriez ressentir.
            </Empty>
          ) : (
            <GameGrid games={items} reasons={mode === 'langage'} loading={loading} hasMore={items.length < total && items.length < 600} onMore={() => !loading && run(items.length)} />
          )}
        </>
      )}
    </div>
  );
}
