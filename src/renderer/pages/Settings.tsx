import { useEffect, useState } from 'react';
import { RefreshCw, Pause, Play, FolderOpen, Trash2, Download, Database, ShieldCheck, Image as ImageIcon, Info, Cpu, BellRing, Rocket } from 'lucide-react';
import { api } from '../lib/api';
import { store, toast, useStore } from '../lib/store';
import { fmtDate } from '../lib/util';
import { PageHead, Toggle } from '../components/ui';
import type { Settings, UpdateStatus } from '../../shared/types';
import { plusOn, setPlus } from '../plus/plus';

const fmtBytes = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(2).replace('.', ',')} Go` : `${Math.round(b / 1e6)} Mo`);

export function SettingsPage() {
  const settings = useStore((s) => s.settings)!;
  const sync = useStore((s) => s.sync);
  const update = useStore((s) => s.update);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.dataInfo>> | null>(null);
  const [stats, setStats] = useState<{ n: number; emb: number } | null>(null);
  const [hw, setHw] = useState<Awaited<ReturnType<typeof api.hardware>> | null>(null);
  useEffect(() => {
    api.hardware().then(setHw).catch(() => undefined);
  }, [settings.hardware?.detectedAt, settings.hideTooDemanding]);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    api.dataInfo().then(setInfo);
    api.engineStats().then(setStats).catch(() => {});
  }, [sync?.counts.games]);
  const set = async (p: Partial<Settings>) => store.set({ settings: await api.setSettings(p) });

  const sources = sync?.counts.sources ?? {};
  return (
    <div className="page">
      <PageHead eyebrow="Réglages" title={<>Les rouages <span className="serif-it">de l’atlas</span></>} />
      <div className="cols-2">
        <div className="panel">
          <div className="panel-title"><Database /><h3>Catalogue</h3></div>
          <dl className="kv">
            <dt>État</dt>
            <dd>{sync ? (sync.running ? `${sync.phase}${sync.detail ? ' — ' + sync.detail : ''}` : 'À jour') : '…'}</dd>
            <dt>Jeux</dt>
            <dd>{sync?.counts.games.toLocaleString('fr-FR') ?? '…'}{stats ? ` (${stats.n.toLocaleString('fr-FR')} indexés)` : ''}</dd>
            <dt>Analyse sémantique</dt>
            <dd>{sync ? `${sync.counts.embedded.toLocaleString('fr-FR')} jeux « compris » par le modèle local` : '…'}</dd>
            <dt>Avis analysés</dt>
            <dd>{sync ? `${sync.counts.enriched.toLocaleString('fr-FR')} jeux${sync.counts.profileQueue ? ` · ${sync.counts.profileQueue.toLocaleString('fr-FR')} jeux proches de vos goûts en priorité` : ''}` : '…'}</dd>
            <dt>Dernière synchro complète</dt>
            <dd>{sync?.lastFullSync ? fmtDate(sync.lastFullSync / 1000) : 'jamais'}</dd>
            <dt>Dernière mise à jour</dt>
            <dd>{sync?.lastIncremental ? new Date(sync.lastIncremental).toLocaleString('fr-FR') : 'jamais'}</dd>
            {Object.keys(sources).length > 0 && (
              <>
                <dt>Par source</dt>
                <dd>{Object.entries(sources).map(([k, v]) => `${k} : ${v.toLocaleString('fr-FR')}`).join(' · ')}</dd>
              </>
            )}
          </dl>
          {sync?.running && <div className="bar"><i style={{ width: `${Math.round(sync.progress * 100)}%` }} /></div>}
          <div className="row wrap mt">
            <button className="btn" onClick={() => { api.syncNow('auto'); toast('Mise à jour du catalogue lancée', 'info'); }}><RefreshCw /> Mettre à jour</button>
            <button className="btn ghost" onClick={() => { api.syncNow('full'); toast('Reconstruction complète lancée (plusieurs dizaines de minutes)', 'info'); }}>Synchronisation complète</button>
            <button className="btn ghost" onClick={() => { api.syncPause(!paused); setPaused(!paused); }}>{paused ? <Play /> : <Pause />} {paused ? 'Reprendre' : 'Pause'}</button>
          </div>
          {sync?.errors?.length ? (
            <div className="notice mt" style={{ color: '#ffcf9a' }}>
              <Info />
              <div>
                <b>Incidents récents (non bloquants)</b>
                {sync.errors.slice(-4).map((e, i) => <div key={i} style={{ fontSize: 12.5 }}>{e}</div>)}
              </div>
            </div>
          ) : null}
        </div>

        <div className="panel">
          <div className="panel-title"><ShieldCheck /><h3>Préférences</h3></div>
          <Toggle checked={settings.hideAdult} onChange={(v) => set({ hideAdult: v })}>Masquer les contenus pour adultes</Toggle>
          <Toggle checked={settings.autoSync} onChange={(v) => set({ autoSync: v })}>Mettre à jour le catalogue automatiquement</Toggle>
          <Toggle checked={settings.enrichReviews} onChange={(v) => set({ enrichReviews: v })}>Analyser les avis des joueurs en arrière-plan</Toggle>
          <Toggle checked={settings.arcadiaSync} onChange={(v) => set({ arcadiaSync: v })}>Suivre la bibliothèque d’Arcadia (temps de jeu, favoris, statuts)</Toggle>
          <Toggle checked={plusOn(settings)} onChange={(v) => setPlus(v)}>
            Atlas+ : interface animée (ciel étoilé, cartes en relief, lumières) — à désactiver sur un PC modeste
          </Toggle>
          <Toggle checked={settings.reduceMotion} onChange={(v) => set({ reduceMotion: v })}>Réduire les animations</Toggle>
          <div className="divider" />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>Revoir l’accueil de découverte</span>
            <button className="btn sm" onClick={() => set({ onboardingDone: false })}>Relancer</button>
          </div>
          <div className="divider" />
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>
            Atlas n’utilise aucune clé d’API ni aucun compte : les données proviennent d’API publiques (Steam, GOG, Microsoft, itch.io,
            Wikidata, SteamSpy, CheapShark, Epic) interrogées avec parcimonie, et toute l’analyse est faite sur votre PC.
          </p>
        </div>

        <div className="panel">
          <div className="panel-title"><Cpu /><h3>Votre PC</h3></div>
          {hw?.hw ? (
            <dl className="kv">
              <dt>Carte graphique</dt>
              <dd>{hw.hw.gpu ? `${hw.hw.gpu.name}${hw.hw.gpu.vramMb ? ` (${Math.round(hw.hw.gpu.vramMb / 1024)} Go)` : ''}${hw.hw.gpu.score == null ? ' — modèle non reconnu' : ''}` : 'non détectée'}</dd>
              <dt>Processeur</dt>
              <dd>{hw.hw.cpu ? `${hw.hw.cpu.name} (${hw.hw.cpu.cores} cœurs)${hw.hw.cpu.score == null ? ' — modèle non reconnu' : ''}` : 'non détecté'}</dd>
              <dt>Mémoire vive</dt>
              <dd>{Math.round(hw.hw.ramMb / 1024)} Go</dd>
              <dt>Jeux évalués</dt>
              <dd>{hw.known.toLocaleString('fr-FR')} jeux dont la configuration est connue{hw.heavy ? `, dont ${hw.heavy.toLocaleString('fr-FR')} trop exigeants` : ''}</dd>
            </dl>
          ) : (
            <p className="muted" style={{ fontSize: 13 }}>Détection du matériel en cours…</p>
          )}
          <Toggle checked={settings.hideTooDemanding} onChange={(v) => set({ hideTooDemanding: v })}>Masquer partout les jeux trop exigeants pour ce PC</Toggle>
          <p className="muted" style={{ fontSize: 12.5, margin: '8px 0 0' }}>
            La configuration de chaque jeu est lue sur sa fiche Steam (en arrière-plan, en commençant par les jeux proches de vos goûts) et
            comparée à votre matériel par des indices de performance estimés. Un jeu dont la configuration est inconnue n’est jamais masqué.
          </p>
        </div>

        <div className="panel">
          <div className="panel-title"><BellRing /><h3>Alertes et arrière-plan</h3></div>
          <Toggle checked={settings.alerts} onChange={(v) => set({ alerts: v })}>Me prévenir des promos et des sorties des jeux « À découvrir »</Toggle>
          <div className="row" style={{ justifyContent: 'space-between', margin: '6px 0 10px', fontSize: 13.5 }}>
            <span>Remise minimale signalée</span>
            <select className="field" style={{ width: 'auto' }} value={settings.alertMinDiscount} onChange={(e) => set({ alertMinDiscount: +e.target.value })}>
              {[10, 20, 30, 50, 75].map((v) => (
                <option key={v} value={v}>−{v} %</option>
              ))}
            </select>
          </div>
          <Toggle checked={settings.keepInTray} onChange={(v) => set({ keepInTray: v })}>Garder Atlas dans la zone de notification quand la fenêtre est fermée</Toggle>
          <Toggle checked={settings.launchAtLogin} onChange={(v) => set({ launchAtLogin: v })}>Lancer Atlas discrètement à l’ouverture de Windows</Toggle>
          <p className="muted" style={{ fontSize: 12.5, margin: '8px 0 0' }}>
            Les prix sont vérifiés sur Steam toutes les 4 heures. Fenêtre fermée, Atlas libère sa mémoire au bout de quelques minutes et continue
            de lire les avis en arrière-plan. Pour le quitter vraiment : clic droit sur son icône, « Quitter Atlas ».
          </p>
        </div>

        <div className="panel">
          <div className="panel-title"><ImageIcon /><h3>Stockage</h3></div>
          <dl className="kv">
            <dt>Dossier des données</dt>
            <dd className="selectable" style={{ wordBreak: 'break-all' }}>{info?.dir ?? '…'}</dd>
            <dt>Catalogue</dt>
            <dd>{info ? fmtBytes(info.catalogBytes) : '…'}</dd>
            <dt>Images en cache</dt>
            <dd>{info ? `${fmtBytes(info.images.bytes)} (${info.images.count.toLocaleString('fr-FR')} fichiers)` : '…'}</dd>
          </dl>
          <div className="mt">
            <div className="row" style={{ justifyContent: 'space-between', fontSize: 13, marginBottom: 8 }}>
              <span>Taille maximale du cache d’images</span>
              <b>{(settings.imageCacheMb / 1000).toFixed(1).replace('.', ',')} Go</b>
            </div>
            <input
              type="range" className="slider" min={500} max={20000} step={500} value={settings.imageCacheMb}
              style={{ ['--p' as any]: `${((settings.imageCacheMb - 500) / 19500) * 100}%` }}
              onChange={(e) => store.set({ settings: { ...settings, imageCacheMb: +e.target.value } })}
              onMouseUp={(e) => set({ imageCacheMb: +(e.target as HTMLInputElement).value })}
            />
          </div>
          <div className="row wrap mt">
            <button className="btn" onClick={() => api.openDataDir()}><FolderOpen /> Ouvrir le dossier</button>
            <button className="btn ghost" onClick={async () => { const r = await api.clearImageCache(); setInfo(info && { ...info, images: r }); toast('Cache d’images vidé'); }}><Trash2 /> Vider le cache d’images</button>
          </div>
        </div>

        <UpdatePanel update={update} />

        <div className="panel">
          <div className="panel-title"><Download /><h3>Vos données</h3></div>
          <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
            Favoris, notes, listes et historique sont stockés dans une base séparée du catalogue, sauvegardée automatiquement chaque jour.
          </p>
          <button className="btn" onClick={async () => { const p = await api.exportData(); toast(`Export enregistré : ${p}`); }}><Download /> Exporter mes données (JSON)</button>
        </div>
      </div>
    </div>
  );
}

export const RELEASES_URL = 'https://github.com/dorian86/atlas/releases';

function updateText(u: UpdateStatus | null): string {
  switch (u?.state) {
    case 'dev': return 'Version de développement : pas de mise à jour automatique.';
    case 'checking': return 'Recherche d’une nouvelle version…';
    case 'none': return `Atlas est à jour${u.checkedAt ? ` (vérifié à ${new Date(u.checkedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })})` : ''}.`;
    case 'downloading': return `Téléchargement de la version ${u.version} en arrière-plan… ${u.percent ?? 0} %`;
    case 'ready': return `La version ${u.version} est téléchargée : elle s’installe au redémarrage d’Atlas.`;
    case 'error': return `Vérification impossible : ${u.error}`;
    default: return 'Première vérification quelques instants après le démarrage.';
  }
}

function UpdatePanel({ update }: { update: UpdateStatus | null }) {
  const ready = update?.state === 'ready';
  const busy = update?.state === 'checking' || update?.state === 'downloading';
  return (
    <div className="panel">
      <div className="panel-title"><Rocket /><h3>Version et mises à jour</h3></div>
      <dl className="kv">
        <dt>Version installée</dt>
        <dd>Atlas {update?.current ?? '…'}</dd>
        <dt>État</dt>
        <dd>{updateText(update)}</dd>
      </dl>
      {update?.state === 'downloading' && <div className="bar"><i style={{ width: `${update.percent ?? 0}%` }} /></div>}
      {(ready || update?.state === 'downloading') && update?.notes && (
        <div className="update-notes">
          <b>Nouveautés de la version {update.version}</b>
          <div>{update.notes}</div>
        </div>
      )}
      <div className="row wrap mt">
        {ready ? (
          <button className="btn" onClick={() => api.installUpdate()}><Rocket /> Redémarrer et mettre à jour</button>
        ) : (
          <button className="btn" disabled={busy || update?.state === 'dev'} onClick={async () => store.set({ update: await api.checkUpdate() })}>
            <RefreshCw /> Rechercher une mise à jour
          </button>
        )}
        <button className="btn ghost" onClick={() => api.openExternal(RELEASES_URL)}>Toutes les versions</button>
      </div>
      <p className="muted" style={{ fontSize: 12.5, margin: '10px 0 0' }}>
        Atlas vérifie les nouvelles versions toutes les 3 heures et les télécharge en arrière-plan. Elles s’installent quand vous redémarrez
        ou quittez Atlas ; vos favoris, notes et listes sont conservés.
      </p>
    </div>
  );
}
