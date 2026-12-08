import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Home, Search, Compass, LayoutGrid, Sparkles, MoonStar, Dices, Layers, EyeOff, Orbit, Gem, CalendarClock, Fingerprint, ListChecks,
  History, Settings2, ChevronLeft, ChevronRight, Wand2, GitCompareArrows, ArrowRight, Download,
} from 'lucide-react';
import { Logo } from './ui';
import { PlusSwitch } from '../plus/PlusSwitch';
import { plusOn } from '../plus/plus';
import { navigate, goBack, goForward, useStore, openGame } from '../lib/store';
import { api } from '../lib/api';
import { img, cx, fmtYear, debounce } from '../lib/util';
import type { GameCard } from '../../shared/types';

const NAV: { section?: string; page: string; label: string; icon: any }[] = [
  { page: 'accueil', label: 'Accueil', icon: Home },
  { page: 'recherche', label: 'Recherche magique', icon: Wand2 },
  { page: 'similaires', label: 'Jeux similaires', icon: GitCompareArrows },
  { page: 'explorer', label: 'Explorer le catalogue', icon: Compass },
  { page: 'collections', label: 'Collections', icon: LayoutGrid },
  { page: 'pour-vous', label: 'Pour vous', icon: Sparkles },
  { section: 'Jouer à découvrir', page: 'ce-soir', label: 'À quoi jouer ce soir ?', icon: MoonStar },
  { page: 'swipe', label: 'Mode swipe', icon: Layers },
  { page: 'roulette', label: 'Roulette', icon: Dices },
  { page: 'aveugle', label: 'À l’aveugle', icon: EyeOff },
  { page: 'constellation', label: 'Constellation', icon: Orbit },
  { page: 'pepites', label: 'Radar à pépites', icon: Gem },
  { page: 'sorties', label: 'Radar des sorties', icon: CalendarClock },
  { section: 'Ma ludothèque', page: 'profil', label: 'Mon ADN de joueur', icon: Fingerprint },
  { page: 'listes', label: 'Mes listes', icon: ListChecks },
  { page: 'historique', label: 'Historique', icon: History },
];

export function Sidebar() {
  const route = useStore((s) => s.route);
  const sync = useStore((s) => s.sync);
  const active = route.page === 'collection' ? 'collections' : route.page;
  const alertsUnread = useStore((s) => s.alertsUnread);
  const plus = useStore((s) => plusOn(s.settings));
  const update = useStore((s) => s.update);
  const busy = !!sync?.running || (sync != null && sync.progress < 1 && sync.phase !== 'À jour');
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <Logo />
        </div>
        <div className="brand-name">
          At<em>las</em>
        </div>
      </div>
      <nav className="nav no-scrollbar">
        {NAV.map((n) => (
          <div key={n.page}>
            {n.section && <div className="nav-section">{n.section}</div>}
            <button className={cx('nav-item', active === n.page && 'active')} onClick={() => navigate(n.page)}>
              {plus && active === n.page && <motion.span layoutId="nav-glow" className="nav-glow" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
              <n.icon />
              <span>{n.label}</span>
              {n.page === 'listes' && alertsUnread > 0 && <span className="nav-badge" title="Promos et sorties de votre liste « À découvrir »">{alertsUnread}</span>}
            </button>
          </div>
        ))}
      </nav>
      <PlusSwitch />
      <button className={cx('nav-item', active === 'reglages' && 'active')} onClick={() => navigate('reglages')}>
        {plus && active === 'reglages' && <motion.span layoutId="nav-glow" className="nav-glow" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
        <Settings2 />
        <span>Réglages</span>
      </button>
      {update?.state === 'ready' && (
        <button className="update-pill" onClick={() => api.installUpdate()} title={update.notes ? `Nouveautés :
${update.notes}` : undefined}>
          <Download />
          <span>
            <b>Atlas {update.version} est prêt</b>
            <small>Cliquer pour redémarrer dessus</small>
          </span>
        </button>
      )}
      <div className="sync-mini" onClick={() => navigate('reglages')} title="État du catalogue">
        <div className="row">
          <span className={cx('dot', busy && 'busy')} />
          <span style={{ flex: 1 }}>{sync ? (busy ? sync.phase : 'Catalogue à jour') : 'Connexion au catalogue…'}</span>
        </div>
        <div style={{ marginTop: 4, color: 'var(--text-3)', fontSize: 11.5 }}>
          {sync ? `${sync.counts.games.toLocaleString('fr-FR')} jeux` : ''}
          {sync && busy && sync.detail ? ` · ${sync.detail}` : ''}
        </div>
        {busy && (
          <div className="bar">
            <i style={{ width: `${Math.round((sync?.progress ?? 0) * 100)}%` }} />
          </div>
        )}
      </div>
    </aside>
  );
}

export function TopBar() {
  const back = useStore((s) => s.back.length);
  const fwd = useStore((s) => s.forward.length);
  return (
    <div className="topbar">
      <div className="nav-arrows">
        <button className="icon-btn" disabled={!back} onClick={goBack} aria-label="Retour">
          <ChevronLeft />
        </button>
        <button className="icon-btn" disabled={!fwd} onClick={goForward} aria-label="Suivant">
          <ChevronRight />
        </button>
      </div>
      <Omnibox />
      <div className="spacer" />
    </div>
  );
}

function Omnibox() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<GameCard[]>([]);
  const [sel, setSel] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const lookup = useRef(
    debounce(async (text: string) => {
      if (text.trim().length < 2) return setHits([]);
      setHits(await api.titleSearch(text, 7));
    }, 140),
  ).current;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
      if (e.altKey && e.key === 'ArrowLeft') goBack();
      if (e.altKey && e.key === 'ArrowRight') goForward();
    };
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) goBack();
      if (e.button === 4) goForward();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
    };
  }, []);
  const ask = () => {
    if (!q.trim()) return;
    navigate('recherche', { q: q.trim() });
    setOpen(false);
    input.current?.blur();
  };
  const choose = (g: GameCard) => {
    openGame(g.id);
    setOpen(false);
    setQ('');
    input.current?.blur();
  };
  return (
    <div className="omnibox">
      <span className="omni-ring" aria-hidden>
        <i />
      </span>
      <Search />
      <input
        ref={input}
        value={q}
        placeholder="Un titre, ou décrivez le jeu de vos rêves…"
        onChange={(e) => {
          setQ(e.target.value);
          setSel(-1);
          setOpen(true);
          lookup(e.target.value);
        }}
        onFocus={() => {
          setOpen(true);
          api.warmSearch();
        }}
        onBlur={() => setTimeout(() => setOpen(false), 160)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSel((s) => Math.min(hits.length, s + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSel((s) => Math.max(-1, s - 1));
          } else if (e.key === 'Enter') {
            if (sel >= 1 && hits[sel - 1]) choose(hits[sel - 1]);
            else ask();
          } else if (e.key === 'Escape') input.current?.blur();
        }}
      />
      <kbd>Ctrl K</kbd>
      <AnimatePresence>
        {open && q.trim().length >= 2 && (
          <motion.div className="omni-pop" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}>
            <div className={cx('omni-ask', sel <= 0 && 'sel')} onMouseDown={ask}>
              <Wand2 size={17} />
              <span style={{ flex: 1 }}>Recherche magique : « {q.trim()} »</span>
              <ArrowRight size={16} />
            </div>
            {hits.length > 0 && <div className="omni-label">Jeux</div>}
            {hits.map((g, i) => (
              <div key={g.id} className={cx('omni-row', sel === i + 1 && 'sel')} onMouseDown={() => choose(g)}>
                <img src={img(g.img.header ?? g.img.capsule)} alt="" />
                <div style={{ minWidth: 0 }}>
                  <div className="t">{g.name}</div>
                  <div className="s">
                    {[fmtYear(g.releaseTs), g.developers[0], g.reviewPct != null && g.reviewCount >= 10 ? `${g.reviewPct} % positifs` : null].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
