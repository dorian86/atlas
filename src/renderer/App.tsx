import { useEffect, useLayoutEffect, useRef, type ComponentType } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sidebar, TopBar } from './components/Shell';
import { Backdrop, Toasts, pageMotion, pageMotionPlus, Loader } from './components/ui';
import { plusOn, usePlusLeaving } from './plus/plus';
import { PlusLayer } from './plus/PlusSwitch';
import { store, useStore, restoreScroll, openGame, navigate } from './lib/store';
import { api, on } from './lib/api';
import { HomePage } from './pages/Home';
import { SearchPage } from './pages/Search';
import { ExplorePage } from './pages/Explore';
import { CollectionsPage, CollectionPage } from './pages/Collections';
import { GamePage } from './pages/Game';
import { SimilarPage } from './pages/Similar';
import { ForYouPage, GemsPage, UpcomingPage } from './pages/Lists';
import { TonightPage } from './pages/Tonight';
import { RoulettePage } from './pages/Roulette';
import { SwipePage } from './pages/Swipe';
import { BlindPage } from './pages/Blind';
import { ConstellationPage } from './pages/Constellation';
import { ProfilePage } from './pages/Profile';
import { MyListsPage, HistoryPage } from './pages/Library';
import { SettingsPage } from './pages/Settings';
import { Onboarding } from './pages/Onboarding';

const PAGES: Record<string, ComponentType<{ params: Record<string, any> }>> = {
  accueil: HomePage,
  recherche: SearchPage,
  explorer: ExplorePage,
  collections: CollectionsPage,
  collection: CollectionPage,
  jeu: GamePage,
  similaires: SimilarPage,
  'pour-vous': ForYouPage,
  'ce-soir': TonightPage,
  roulette: RoulettePage,
  swipe: SwipePage,
  aveugle: BlindPage,
  constellation: ConstellationPage,
  pepites: GemsPage,
  sorties: UpcomingPage,
  profil: ProfilePage,
  listes: MyListsPage,
  historique: HistoryPage,
  reglages: SettingsPage,
};

export function App() {
  const route = useStore((s) => s.route);
  const settings = useStore((s) => s.settings);
  const catalogVersion = useStore((s) => s.catalogVersion);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.settings().then((settings) => store.set({ settings }));
    api.syncStatus().then((sync) => sync && store.set({ sync }));
    const offs = [
      on('sync:status', (sync) => store.set({ sync })),
      on('catalog:changed', () => store.set((s) => ({ catalogVersion: s.catalogVersion + 1 }))),
      on('user:changed', () => {
        store.set((s) => ({ userVersion: s.userVersion + 1 }));
        // certains imports (liste de souhaits, Arcadia) mettent aussi les réglages à jour
        api.settings().then((settings) => store.set({ settings })).catch(() => undefined);
      }),
      on('alerts:changed', () => {
        store.set((s) => ({ alertsVersion: s.alertsVersion + 1 }));
        api.alerts().then((a) => store.set({ alertsUnread: a.unread })).catch(() => undefined);
      }),
      on('update:status', (update) => store.set({ update })),
      // clic sur une notification Windows
      on('open', (t: { game?: number; page?: string }) => {
        if (t?.game) openGame(t.game);
        else if (t?.page) navigate(t.page);
      }),
    ];
    api.alerts().then((a) => store.set({ alertsUnread: a.unread })).catch(() => undefined);
    api.updateStatus().then((update) => store.set({ update })).catch(() => undefined);
    return () => offs.forEach((f) => f());
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', !!settings?.reduceMotion);
  }, [settings?.reduceMotion]);
  const plus = plusOn(settings);
  const leaving = usePlusLeaving();
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('atlas-plus', plus);
  }, [plus]);

  const Page = PAGES[route.page] ?? HomePage;
  // la clé inclut la version du catalogue pour les pages qui en dépendent fortement
  const key = `${route.page}:${JSON.stringify(route.params ?? {})}`;

  return (
    <div className="app">
      <Backdrop />
      {(plus || leaving) && <PlusLayer still={!!settings?.reduceMotion} />}
      <div className="grain" />
      <Sidebar />
      <main className="main">
        <TopBar />
        <div className="main-scroll" ref={scroller}>
          {!settings ? (
            <Loader label="Ouverture de l’atlas…" />
          ) : (
            <AnimatePresence mode="wait" onExitComplete={() => restoreScroll(scroller.current)}>
              <motion.div key={key} {...(plus && !settings.reduceMotion ? pageMotionPlus : pageMotion)} data-catalog={catalogVersion}>
                <Page params={route.params ?? {}} />
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </main>
      <Toasts />
      {settings && !settings.onboardingDone && <Onboarding />}
    </div>
  );
}
