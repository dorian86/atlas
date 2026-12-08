import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ArrowRight, Download } from 'lucide-react';
import { api } from '../lib/api';
import { img } from '../lib/util';
import { store, toast, useStore } from '../lib/store';
import { Logo, Loader } from '../components/ui';
import { GamePicker } from './Similar';
import type { GameCard } from '../../shared/types';

export function Onboarding() {
  const sync = useStore((s) => s.sync);
  const catalogVersion = useStore((s) => s.catalogVersion);
  const [picks, setPicks] = useState<GameCard[] | null>(null);
  const [chosen, setChosen] = useState<GameCard[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.onboarding(60).then(setPicks);
  }, [catalogVersion]);
  const toggle = (g: GameCard) => setChosen((c) => (c.some((x) => x.id === g.id) ? c.filter((x) => x.id !== g.id) : [...c, g]));
  const finish = async (skip = false) => {
    setBusy(true);
    if (!skip) for (const g of chosen) await api.setUser(g.id, { favorite: true });
    store.set({ settings: await api.setSettings({ onboardingDone: true }) });
    store.set((s) => ({ userVersion: s.userVersion + 1 }));
    if (chosen.length && !skip) toast(`${chosen.length} favoris enregistrés : vos recommandations sont prêtes`);
  };
  const importSteam = async () => {
    setBusy(true);
    try {
      const r = await api.importLibrary('steam-local');
      toast(`${r.matched} jeux Steam importés`);
    } catch (e: any) {
      toast(String(e?.message ?? e).replace(/^Error invoking remote method 'api': (Error: )?/, ''), 'warn');
    }
    setBusy(false);
  };
  const tooEarly = (sync?.counts.games ?? 0) < 1000;
  return (
    <motion.div className="onboard" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="onboard-inner">
        <div className="row" style={{ gap: 16 }}>
          <Logo size={52} />
          <div className="eyebrow">Bienvenue dans Atlas</div>
        </div>
        <h1 className="h-display h-xl" style={{ margin: '20px 0 14px', maxWidth: 900 }}>
          Quels jeux vous ont <span className="serif-it" style={{ color: 'var(--amber)' }}>marqué</span> ?
        </h1>
        <p className="lede">
          Choisissez quelques jeux que vous avez adorés : Atlas s’en sert pour comprendre vos goûts et révéler des jeux que vous ne
          connaissez pas encore. Vous pourrez tout modifier plus tard.
        </p>
        <div className="row wrap mt" style={{ gap: 14 }}>
          <GamePicker onPick={(g) => setChosen((c) => (c.some((x) => x.id === g.id) ? c : [...c, g]))} placeholder="Chercher un jeu précis…" />
          <button className="btn" onClick={importSteam} disabled={busy}><Download /> Importer mes jeux Steam installés</button>
        </div>
        {tooEarly ? (
          <div style={{ marginTop: 40 }}>
            <Loader label={`Construction du catalogue en cours… ${sync?.counts.games.toLocaleString('fr-FR') ?? 0} jeux`} />
          </div>
        ) : !picks ? (
          <Loader />
        ) : (
          <div className="grid portrait mt2" style={{ ['--min' as any]: '150px' }}>
            {picks.map((g, k) => {
              const on = chosen.some((x) => x.id === g.id);
              return (
                <motion.button key={g.id} className="gcard portrait pick" onClick={() => toggle(g)} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(k * 0.02, 0.6) } }}>
                  <div className="art">
                    <img src={img(g.img.portrait ?? g.img.capsule)} alt="" className="ok" loading="lazy" />
                  </div>
                  {on && (
                    <div className="check">
                      <span><Check size={16} /></span>
                    </div>
                  )}
                  <div className="meta"><div className="title" style={{ fontSize: 13 }}>{g.name}</div></div>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>
      <div className="onboard-bar">
        <div className="picked" style={{ paddingLeft: 12 }}>
          {chosen.slice(-8).map((g) => (
            <img key={g.id} src={img(g.img.capsule ?? g.img.header)} alt="" title={g.name} />
          ))}
        </div>
        <span className="muted">{chosen.length ? `${chosen.length} jeu${chosen.length > 1 ? 'x' : ''} choisi${chosen.length > 1 ? 's' : ''}` : 'Choisissez-en au moins trois pour de bonnes recommandations'}</span>
        <span className="grow" />
        <button className="btn ghost" onClick={() => finish(true)} disabled={busy}>Passer</button>
        <button className="btn primary lg" onClick={() => finish()} disabled={busy || !chosen.length}>
          Ouvrir l’atlas <ArrowRight />
        </button>
      </div>
    </motion.div>
  );
}
