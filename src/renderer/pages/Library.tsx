import { useCallback, useEffect, useRef, useState } from 'react';
import { History as HistoryIcon, Trash2, ListChecks, BellRing, BadgePercent, Rocket, RefreshCw } from 'lucide-react';
import { api, type AlertItem } from '../lib/api';
import { navigate, openGame, useStore, store, toast, usePageState } from '../lib/store';
import { img, cx } from '../lib/util';
import { GameGrid, PageHead, Empty, Loader } from '../components/ui';
import type { GameCard, HistoryEntry } from '../../shared/types';

const TABS: { k: string; l: string; empty: string }[] = [
  { k: 'liste', l: 'À découvrir', empty: 'Ajoutez des jeux à découvrir avec le marque-page, sur les cartes ou les fiches.' },
  { k: 'favoris', l: 'Favoris', empty: 'Vos jeux préférés apparaîtront ici.' },
  { k: 'encours', l: 'En cours', empty: 'Marquez les jeux auxquels vous jouez en ce moment.' },
  { k: 'termines', l: 'Terminés', empty: 'Les jeux que vous avez finis apparaîtront ici.' },
  { k: 'notes', l: 'Notés', empty: 'Notez des jeux depuis leur fiche pour affiner vos recommandations.' },
  { k: 'aimes', l: 'Coups de cœur', empty: 'Les jeux aimés en mode swipe apparaîtront ici.' },
  { k: 'possedes', l: 'Possédés', empty: 'Importez votre bibliothèque depuis la page « Mon ADN de joueur ».' },
  { k: 'masques', l: 'Masqués', empty: 'Les jeux que vous avez masqués ne vous sont plus proposés ; vous pouvez les retrouver ici.' },
];

export function MyListsPage({ params }: { params: Record<string, any> }) {
  // onglet retrouvé au retour ; la liste, elle, est relue (un jeu a pu y entrer ou en sortir depuis sa fiche)
  const [tab, setTab] = usePageState<string>('tab', params.tab ?? 'liste');
  const userVersion = useStore((s) => s.userVersion);
  const [items, setItems] = useState<GameCard[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const req = useRef(0);
  const [snap, setSnap] = useState(userVersion);
  // rafraîchir quand on change d'onglet, pas à chaque clic (évite que les cartes disparaissent sous la souris)
  useEffect(() => setSnap(userVersion), [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback(
    async (offset: number) => {
      const r = ++req.current;
      setLoading(true);
      const res = await api.userList(tab, offset, 60);
      if (r !== req.current) return;
      setTotal(res.total);
      setItems((p) => (offset ? [...p, ...res.items] : res.items));
      setLoading(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, snap],
  );
  useEffect(() => {
    setItems([]);
    load(0);
  }, [load]);
  const t = TABS.find((x) => x.k === tab) ?? TABS[0];
  return (
    <div className="page">
      <PageHead eyebrow="Ma ludothèque" title={<>Mes <span className="serif-it">listes</span></>} />
      <div className="tabs" style={{ position: 'static', background: 'none' }}>
        {TABS.map((x) => (
          <button key={x.k} className={cx('tab', tab === x.k && 'on')} onClick={() => setTab(x.k)}>
            {x.l}
          </button>
        ))}
      </div>
      {tab === 'liste' && <AlertsPanel />}
      {loading && !items.length ? (
        <Loader />
      ) : !items.length ? (
        <Empty icon={ListChecks} title="Rien pour l’instant">{t.empty}</Empty>
      ) : (
        <>
          <div className="toolbar"><span className="count">{total.toLocaleString('fr-FR')} jeux</span></div>
          <GameGrid games={items} loading={loading} hasMore={items.length < total} onMore={() => !loading && load(items.length)} />
        </>
      )}
    </div>
  );
}

/** Promos et sorties repérées parmi les jeux « À découvrir ». */
function AlertsPanel() {
  const version = useStore((s) => s.alertsVersion);
  const [data, setData] = useState<{ items: AlertItem[]; unread: number; checkedAt: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.alerts().then((a) => {
      setData(a);
      if (a.unread) {
        api.alertsRead();
        store.set({ alertsUnread: 0 });
      }
    });
  }, [version]);
  if (!data) return null;
  const check = async () => {
    setBusy(true);
    try {
      const n = await api.checkAlertsNow();
      toast(n ? `${n} nouvelle${n > 1 ? 's' : ''} alerte${n > 1 ? 's' : ''}` : 'Rien de nouveau pour l’instant', n ? 'ok' : 'info');
      setData(await api.alerts());
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel alerts-panel">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: data.items.length ? 10 : 0 }}>
        <div className="panel-title" style={{ margin: 0 }}>
          <BellRing />
          <h3>Promos et sorties</h3>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <span className="muted" style={{ fontSize: 12.5 }}>
            {data.checkedAt ? `Vérifié ${new Date(data.checkedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Pas encore vérifié'} · prix Steam
          </span>
          <button className="btn sm" disabled={busy} onClick={check}>
            {busy ? <span className="loader" /> : <RefreshCw />} Vérifier
          </button>
        </div>
      </div>
      {data.items.length === 0 ? (
        <p className="muted" style={{ fontSize: 13, margin: '8px 0 0' }}>
          Atlas surveille les jeux de cette liste et vous prévient (notification Windows) dès qu’ils passent en promotion ou sortent.
        </p>
      ) : (
        <div className="alerts-list">
          {data.items.slice(0, 12).map((a, i) => (
            <button key={i} className={cx('alert-row', !a.read && 'new')} onClick={() => openGame(a.gameId)}>
              {a.kind === 'promo' ? <BadgePercent /> : <Rocket />}
              <span className="t">{a.title}</span>
              <span className="b">{a.body}</span>
              <span className="d">{new Date(a.ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

const KIND: Record<string, string> = { vu: 'Fiche consultée', favori: 'Ajouté aux favoris', liste: 'Ajouté à découvrir', termine: 'Marqué terminé', note: 'Noté', masque: 'Masqué', aime: 'Aimé', ignore: 'Écarté' };

export function HistoryPage() {
  const [h, setH] = useState<HistoryEntry[] | null>(null);
  const load = () => api.history(150).then(setH);
  useEffect(() => {
    load();
  }, []);
  if (!h) return <div className="page"><Loader /></div>;
  const days = new Map<string, HistoryEntry[]>();
  for (const e of h) {
    const d = new Date(e.ts);
    const today = new Date();
    const yest = new Date(Date.now() - 86400000);
    const k = d.toDateString() === today.toDateString() ? 'Aujourd’hui' : d.toDateString() === yest.toDateString() ? 'Hier' : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    days.set(k, [...(days.get(k) ?? []), e]);
  }
  return (
    <div className="page">
      <PageHead
        eyebrow="Historique"
        title={<>Vos pas <span className="serif-it">dans la nuit</span></>}
        right={h.length > 0 && <button className="btn ghost" onClick={() => api.clearHistory().then(load)}><Trash2 /> Effacer les consultations</button>}
      >
        Les fiches consultées et vos actions récentes. Les jeux déjà vus peuvent être masqués dans l’explorateur.
      </PageHead>
      {!h.length ? (
        <Empty icon={HistoryIcon} title="Aucune trace pour l’instant" action={<button className="btn" onClick={() => navigate('accueil')}>Commencer à explorer</button>} />
      ) : (
        [...days.entries()].map(([d, list]) => (
          <div key={d}>
            <div className="hist-day">{d.charAt(0).toUpperCase() + d.slice(1)}</div>
            {list.map((e, i) => (
              <div key={i} className="hist-row" onClick={() => openGame(e.game.id)}>
                <img src={img(e.game.img.capsule ?? e.game.img.header)} alt="" loading="lazy" />
                <span className="k">{new Date(e.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · {KIND[e.kind] ?? e.kind}</span>
                <b className="grow">{e.game.name}</b>
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
