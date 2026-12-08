import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Fingerprint, Download, Heart, Ban, Users, Plus, Library, Gamepad2, RefreshCw, Gift } from 'lucide-react';
import { api } from '../lib/api';
import { navigate, toast, useStore, store } from '../lib/store';
import { PageHead, Loader, Shelf, updateUser, Toggle } from '../components/ui';
import type { ArcadiaStatus } from '../lib/api';
import { GamePicker } from './Similar';
import type { GameCard, TasteProfile } from '../../shared/types';

export function ProfilePage() {
  const userVersion = useStore((s) => s.userVersion);
  const [p, setP] = useState<TasteProfile | null>(null);
  const [favs, setFavs] = useState<GameCard[]>([]);
  useEffect(() => {
    api.profile().then(setP);
    api.userList('favoris', 0, 30).then((r) => setFavs(r.items));
  }, [userVersion]);
  if (!p) return <div className="page"><Loader /></div>;
  const maxTag = Math.max(...p.topTags.map((t) => t.score), 1);
  const s = p.stats;
  return (
    <div className="page">
      <PageHead eyebrow="Mon ADN de joueur" title={<>Ce que vos jeux <span className="serif-it">disent de vous</span></>}>
        Votre profil se construit à partir de vos favoris, notes, jeux terminés, swipes et bibliothèques importées. Tout reste sur votre PC.
      </PageHead>

      <motion.section className="persona" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
        <div>
          <div className="eyebrow">
            <Fingerprint size={14} /> {p.ready ? `Profil établi sur ${p.signals} signaux` : 'Profil en construction'}
          </div>
          <h2>{p.persona?.title ?? 'Explorateur en devenir'}</h2>
          <p>
            {p.persona?.text ??
              'Atlas a besoin de quelques repères : ajoutez des favoris, notez des jeux ou importez votre bibliothèque Steam pour révéler votre profil.'}
          </p>
          {p.concepts.length > 0 && (
            <div className="chips mt">
              {p.concepts.slice(0, 8).map((c) => (
                <span key={c.id} className="chip dim-concept">{c.label}</span>
              ))}
            </div>
          )}
        </div>
        <Radar dims={p.dims} />
      </motion.section>

      <div className="stat-grid mt2">
        {(
          [
            ['favoris', s.favorites, 'favoris'],
            ['notes', s.rated, 'jeux notés'],
            ['termines', s.done, 'terminés'],
            ['liste', s.wishlist, 'à découvrir'],
            ['aimes', s.liked, 'coups de cœur (swipe)'],
            ['possedes', s.owned, 'possédés'],
            ['masques', s.hidden, 'masqués'],
          ] as [string, number, string][]
        ).map(([k, n, l]) => (
          <button key={k} className="stat" onClick={() => navigate('listes', { tab: k })}>
            <b>{n.toLocaleString('fr-FR')}</b>
            <span>{l}</span>
          </button>
        ))}
      </div>

      <div className="cols-2 mt2">
        <div className="panel">
          <div className="panel-title"><Heart /><h3>Ce qui vous attire</h3></div>
          {p.topTags.length ? (
            <div className="tagcloud">
              {p.topTags.slice(0, 26).map((t) => (
                <span key={t.id} style={{ fontSize: 13 + (t.score / maxTag) * 17, opacity: 0.55 + (t.score / maxTag) * 0.45 }}>{t.name}</span>
              ))}
            </div>
          ) : (
            <p className="muted">Pas encore assez de données.</p>
          )}
        </div>
        <div className="panel">
          <div className="panel-title"><Ban /><h3>Ce qui vous laisse froid</h3></div>
          {p.avoided.length ? (
            <div className="chips">
              {p.avoided.slice(0, 18).map((t) => (
                <span key={t.id} className="chip">{t.name}</span>
              ))}
            </div>
          ) : (
            <p className="muted">Rien de marqué pour l’instant. Les jeux masqués, mal notés ou rejetés en swipe alimentent cette liste.</p>
          )}
        </div>
      </div>

      <section className="mt2">
        <div className="shelf-head">
          <div className="grow">
            <h2>Vos favoris</h2>
            <p>Les jeux qui comptent le plus dans vos recommandations</p>
          </div>
          <GamePicker onPick={(g) => updateUser(g.id, { favorite: true }, g.name)} placeholder="Ajouter un favori…" />
        </div>
        {favs.length ? (
          <Shelf title="" games={favs} portrait />
        ) : (
          <p className="muted" style={{ marginBottom: 30 }}><Plus size={14} style={{ verticalAlign: -2 }} /> Ajoutez vos jeux préférés avec le champ ci-dessus.</p>
        )}
      </section>

      <LibraryImport />
    </div>
  );
}

function Radar({ dims }: { dims: TasteProfile['dims'] }) {
  const d = dims.slice(0, 8);
  if (d.length < 3) return <div />;
  const R = 130;
  const cx = 190;
  const cy = 170;
  const max = Math.max(...d.map((x) => x.score), 0.0001);
  const pt = (i: number, v: number) => {
    const a = (Math.PI * 2 * i) / d.length - Math.PI / 2;
    return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v];
  };
  const poly = d.map((x, i) => pt(i, 0.12 + 0.88 * (x.score / max)).join(',')).join(' ');
  return (
    <svg viewBox="0 0 380 340" className="radar" style={{ width: '100%' }}>
      {[0.25, 0.5, 0.75, 1].map((r) => (
        <polygon key={r} points={d.map((_, i) => pt(i, r).join(',')).join(' ')} fill="none" stroke="rgba(255,236,210,0.09)" />
      ))}
      {d.map((_, i) => {
        const [x, y] = pt(i, 1);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(255,236,210,0.07)" />;
      })}
      <motion.polygon
        points={poly}
        fill="rgba(246,180,76,0.22)"
        stroke="#f6b44c"
        strokeWidth={2}
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        style={{ transformOrigin: `${cx}px ${cy}px` }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
      />
      {d.map((x, i) => {
        const [tx, ty] = pt(i, 1.17);
        return (
          <text key={x.dim} x={tx} y={ty} textAnchor="middle" dominantBaseline="middle">
            {x.label}
          </text>
        );
      })}
    </svg>
  );
}

function LibraryImport() {
  const settings = useStore((s) => s.settings);
  const [steamId, setSteamId] = useState(settings?.steamId ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const run = async (kind: 'steam-local' | 'steam-online' | 'epic' | 'gog', arg?: string) => {
    setBusy(kind);
    setResult(null);
    try {
      if (kind === 'steam-online' && arg) {
        const s = await api.setSettings({ steamId: arg });
        store.set({ settings: s });
      }
      const r = await api.importLibrary(kind, arg);
      const msg = `${r.matched.toLocaleString('fr-FR')} jeux reconnus sur ${r.total.toLocaleString('fr-FR')}${r.unmatched.length ? ` (${r.unmatched.length} introuvables dans le catalogue)` : ''}.`;
      setResult(msg);
      toast('Bibliothèque importée : ' + msg);
    } catch (e: any) {
      setResult(String(e?.message ?? e).replace(/^Error invoking remote method 'api': (Error: )?/, ''));
    } finally {
      setBusy(null);
    }
  };
  const wishlist = async () => {
    setBusy('wishlist');
    setResult(null);
    try {
      const r = await api.importWishlist(steamId.trim() || undefined);
      store.set({ settings: await api.settings() });
      const msg = `Liste de souhaits : ${r.total} jeux, ${r.added} ajoutés à « À découvrir »${r.pending ? `, ${r.pending} en cours d’ajout au catalogue` : ''}.`;
      setResult(msg);
      toast(msg);
    } catch (e: any) {
      setResult(String(e?.message ?? e).replace(/^Error invoking remote method 'api': (Error: )?/, ''));
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="panel mt2">
      <div className="panel-title"><Library /><h3>Importer vos bibliothèques</h3></div>
      <p className="muted" style={{ marginTop: -6 }}>
        Vos jeux possédés et votre temps de jeu nourrissent le profil, et « Ce soir » peut puiser dans ce que vous avez déjà. Rien n’est envoyé
        ailleurs.
      </p>
      <ArcadiaLink />
      <div className="cols-2" style={{ gap: 16 }}>
        <div className="panel" style={{ padding: 18 }}>
          <b>Steam installé sur ce PC</b>
          <p className="muted" style={{ fontSize: 13 }}>Lit les jeux installés et le temps de jeu enregistré localement par Steam.</p>
          <button className="btn" disabled={!!busy} onClick={() => run('steam-local')}>
            {busy === 'steam-local' ? <span className="loader" /> : <Download />} Importer
          </button>
        </div>
        <div className="panel" style={{ padding: 18 }}>
          <b>Profil Steam public</b>
          <p className="muted" style={{ fontSize: 13 }}>Toute votre bibliothèque, y compris les jeux non installés. Le profil et la liste de jeux doivent être publics.</p>
          <div className="row">
            <input className="field" placeholder="Lien du profil ou SteamID64" value={steamId} onChange={(e) => setSteamId(e.target.value)} />
            <button className="btn" disabled={!!busy || !steamId.trim()} onClick={() => run('steam-online', steamId.trim())}>
              {busy === 'steam-online' ? <span className="loader" /> : <Users />} Importer
            </button>
          </div>
        </div>
        <div className="panel" style={{ padding: 18 }}>
          <b>Liste de souhaits Steam</b>
          <p className="muted" style={{ fontSize: 13 }}>
            Ajoute vos souhaits à « À découvrir », relue chaque jour ensuite. Le compte Steam de ce PC est reconnu tout seul (ou celui du lien
            ci-dessus). La liste doit être publique.
            {settings?.wishlistAt ? ` Dernière lecture : ${new Date(settings.wishlistAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}.` : ''}
          </p>
          <button className="btn" disabled={!!busy} onClick={wishlist}>
            {busy === 'wishlist' ? <span className="loader" /> : <Gift />} {settings?.wishlistSteamId ? 'Relire' : 'Importer'}
          </button>
        </div>
        <div className="panel" style={{ padding: 18 }}>
          <b>Epic Games (jeux installés)</b>
          <p className="muted" style={{ fontSize: 13 }}>Lit les manifestes du lanceur Epic présents sur ce PC.</p>
          <button className="btn" disabled={!!busy} onClick={() => run('epic')}>
            {busy === 'epic' ? <span className="loader" /> : <Download />} Importer
          </button>
        </div>
        <div className="panel" style={{ padding: 18 }}>
          <b>GOG Galaxy (jeux installés)</b>
          <p className="muted" style={{ fontSize: 13 }}>Lit les jeux GOG installés déclarés dans Windows.</p>
          <button className="btn" disabled={!!busy} onClick={() => run('gog')}>
            {busy === 'gog' ? <span className="loader" /> : <Download />} Importer
          </button>
        </div>
      </div>
      {result && <div className="notice mt"><Download />{result}</div>}
    </section>
  );
}

/** Lien avec Arcadia, le lanceur : lecture automatique de sa bibliothèque. */
function ArcadiaLink() {
  const settings = useStore((s) => s.settings);
  const userVersion = useStore((s) => s.userVersion);
  const [st, setSt] = useState<ArcadiaStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.arcadiaStatus().then(setSt).catch(() => undefined);
  }, [userVersion]);
  if (!st || !settings) return null;
  const last = st.last;
  const sync = async () => {
    setBusy(true);
    try {
      const r = await api.arcadiaImport();
      toast(`Arcadia : ${r.matched.toLocaleString('fr-FR')} jeux reconnus, dont ${r.played.toLocaleString('fr-FR')} auxquels vous avez joué`);
    } catch (e: any) {
      toast(String(e?.message ?? e).replace(/^Error invoking remote method 'api': (Error: )?/, ''), 'warn');
    } finally {
      setBusy(false);
      api.arcadiaStatus().then(setSt).catch(() => undefined);
    }
  };
  return (
    <div className="panel arcadia-link" style={{ padding: 18, marginBottom: 16 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 16, alignItems: 'flex-start' }}>
        <div>
          <b className="row" style={{ gap: 8 }}><Gamepad2 size={18} /> Arcadia</b>
          <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }}>
            {st.found
              ? 'Votre lanceur connaît tous vos jeux, quel que soit le magasin : Atlas lit son temps de jeu, vos sessions récentes, vos favoris, vos statuts (terminé, abandonné, à faire) et vos notes pour mieux cerner vos goûts. Vos choix faits dans Atlas restent prioritaires, et Arcadia n’est jamais modifié.'
              : 'Arcadia n’a pas été trouvé sur ce PC. Dès qu’il sera installé et lancé une première fois, Atlas lira sa bibliothèque automatiquement.'}
          </p>
          {last && !last.error && (
            <p style={{ fontSize: 13, margin: '8px 0 0' }}>
              {last.matched.toLocaleString('fr-FR')} jeux reconnus sur {last.total.toLocaleString('fr-FR')}, dont {last.played.toLocaleString('fr-FR')} réellement joués
              {' · '}dernière lecture {new Date(last.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
            </p>
          )}
          {last?.error && <p style={{ fontSize: 13, margin: '8px 0 0', color: '#ffcf9a' }}>{last.error}</p>}
        </div>
        {st.found && (
          <button className="btn" disabled={busy || st.running} onClick={sync} style={{ flexShrink: 0 }}>
            {busy || st.running ? <span className="loader" /> : <RefreshCw />} Synchroniser
          </button>
        )}
      </div>
      {st.found && (
        <div className="mt">
          <Toggle checked={settings.arcadiaSync} onChange={async (v) => store.set({ settings: await api.setSettings({ arcadiaSync: v }) })}>
            Suivre Arcadia automatiquement (à chaque changement de sa bibliothèque)
          </Toggle>
        </div>
      )}
    </div>
  );
}
