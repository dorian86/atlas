import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Heart, Bookmark, Check, EyeOff, Gamepad2, Play, ExternalLink, Store, Gift, Tag, Info, Globe, BadgePercent, CalendarDays,
  Sparkles, Orbit, GitCompareArrows, Languages, Cpu, Clock, Users, Eye, PlayCircle, Download, CircleCheck, Minus,
} from 'lucide-react';
import Hls from 'hls.js';
import { api, on } from '../lib/api';
import { img, cx, fmtHours, fmtNum, fmtDate, reviewLabel, releaseLabel, fmtPrice } from '../lib/util';
import { navigate, setAmbient, useStore } from '../lib/store';
import { sanitizeHtml, realHref } from '../lib/sanitize';
import { Shelf, Loader, ScoreRing, Stars, updateUser, Empty } from '../components/ui';
import type { GameCard, GameDetail, Trailer, WhereToPlay } from '../../shared/types';

type Tab = 'presentation' | 'medias' | 'adn' | 'config' | 'langues';

export function GamePage({ params }: { params: Record<string, any> }) {
  const id = params.id as number;
  const [g, setG] = useState<GameDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('presentation');
  const [similar, setSimilar] = useState<GameCard[] | null>(null);
  const [deals, setDeals] = useState<WhereToPlay[] | null>(null);
  const userCache = useStore((s) => s.userCache);
  const user = userCache[id] ?? g?.user;

  useEffect(() => {
    let alive = true;
    setG(null);
    setErr(null);
    setSimilar(null);
    setDeals(null);
    setTab('presentation');
    api
      .game(id)
      .then((d) => {
        if (!alive) return;
        setG(d);
        setAmbient(d.img.hero ?? d.screenshots[0]?.full ?? d.img.capsule);
      })
      .catch((e) => alive && setErr(String(e?.message ?? e).replace(/^Error invoking remote method 'api': (Error: )?/, '')));
    api.similar({ ids: [id], limit: 24 }).then((r) => alive && setSimilar(r.items)).catch(() => alive && setSimilar([]));
    api.deals(id).then((d) => alive && setDeals(d)).catch(() => alive && setDeals([]));
    const off = on('game:enriched', (gid) => {
      if (gid === id) api.game(id, true).then((d) => alive && setG(d));
    });
    return () => {
      alive = false;
      off();
      setAmbient(null);
    };
  }, [id]);

  if (err) return <div className="page"><Empty title="Impossible d’ouvrir cette fiche">{err}</Empty></div>;
  if (!g) return <div className="page"><Loader label="Ouverture de la fiche…" /></div>;

  const rv = reviewLabel(g.reviewPct, g.reviewCount);
  const set = (patch: Parameters<typeof updateUser>[1]) => updateUser(g.id, patch, g.name);
  const heroImg = g.img.hero ?? g.screenshots[0]?.full ?? g.img.capsule;

  return (
    <div className="page">
      <section className="game-hero">
        <div className="bgimg">{heroImg && <img src={img(heroImg)} alt="" />}</div>
        <div className="game-top">
          <motion.div className="cover" initial={{ opacity: 0, y: 20, rotate: -1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
            <img src={img(g.img.portrait ?? g.img.capsule ?? g.img.header)} alt="" />
          </motion.div>
          <div>
            {g.franchise && <div className="eyebrow">Univers {g.franchise}</div>}
            <h1 className="h-display game-title" style={{ marginTop: 10 }}>{g.name}</h1>
            <div className="game-meta">
              {g.developers.length > 0 && (
                <span>
                  par <b>{g.developers.slice(0, 2).join(', ')}</b>
                </span>
              )}
              {releaseLabel(g) && (
                <span className="row" style={{ gap: 6 }}>
                  <CalendarDays size={15} /> {g.comingSoon ? releaseLabel(g) : fmtDate(g.releaseTs) ?? releaseLabel(g)}
                </span>
              )}
              {g.reviewCount > 0 && (
                <span className={cx('rv', rv.tone)}>
                  {rv.label}
                  {g.reviewPct != null && g.reviewCount >= 10 && <span className="muted"> · {g.reviewPct} % de {fmtNum(g.reviewCount)} avis</span>}
                </span>
              )}
              {g.compat && g.compat.level > 0 && <CompatPill level={g.compat.level} onClick={() => setTab('config')} />}
              {fmtPrice(g) && (
                <span>
                  {g.discountPct > 0 && <span className="pill sale" style={{ marginRight: 6 }}>−{g.discountPct} %</span>}
                  <b>{fmtPrice(g)}</b>
                </span>
              )}
            </div>
            <div className="game-actions">
              <button className={cx('btn', user?.favorite && 'on')} onClick={() => set({ favorite: !user?.favorite })}>
                <Heart fill={user?.favorite ? 'currentColor' : 'none'} /> Favori
              </button>
              <button className={cx('btn', user?.wishlist && 'on')} onClick={() => set({ wishlist: !user?.wishlist })}>
                <Bookmark fill={user?.wishlist ? 'currentColor' : 'none'} /> À découvrir
              </button>
              <button className={cx('btn', user?.playing && 'on')} onClick={() => set({ playing: !user?.playing })}>
                <Gamepad2 /> En cours
              </button>
              <button className={cx('btn', user?.done && 'on')} onClick={() => set({ done: !user?.done })}>
                <Check /> Terminé
              </button>
              <button className={cx('btn danger', user?.hidden && 'on')} onClick={() => set({ hidden: !user?.hidden })} title="Ne plus me proposer ce jeu">
                <EyeOff /> {user?.hidden ? 'Masqué' : 'Masquer'}
              </button>
              <span style={{ width: 8 }} />
              <Stars value={user?.rating ?? null} onChange={(v) => set({ rating: v })} />
            </div>
          </div>
        </div>
      </section>

      <div className="game-body">
        <div style={{ minWidth: 0 }}>
          <div className="tabs">
            {(
              [
                ['presentation', 'Présentation'],
                ['medias', `Médias${g.screenshots.length + g.trailers.length ? ` (${g.screenshots.length + g.trailers.length})` : ''}`],
                ['adn', 'ADN du jeu'],
                ['config', 'Configuration PC'],
                ['langues', 'Langues'],
              ] as [Tab, string][]
            ).map(([k, l]) => (
              <button key={k} className={cx('tab', tab === k && 'on')} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
              {tab === 'presentation' && <Presentation g={g} onMedia={() => setTab('medias')} />}
              {tab === 'medias' && <Media g={g} />}
              {tab === 'adn' && <Dna g={g} />}
              {tab === 'config' && <Requirements g={g} />}
              {tab === 'langues' && <LanguagesTab g={g} />}
            </motion.div>
          </AnimatePresence>
        </div>
        <aside style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
          {g.forYou && g.forYou.length > 0 && (
            <div className="foryou">
              <div className="panel-title" style={{ marginBottom: 6 }}>
                <Sparkles />
                <h3 style={{ fontSize: 18 }}>Pourquoi il pourrait vous plaire</h3>
              </div>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {g.forYou.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          <WherePanel g={g} deals={deals} />
          <InfoPanel g={g} />
        </aside>
      </div>

      <div className="mt2">
        <Shelf
          title={<>Si vous aimez <span className="serif-it">{g.name}</span></>}
          subtitle="Jeux proches par l’ambiance, les émotions, la narration et les mécaniques — avec les raisons"
          games={similar ?? []}
          loading={!similar}
          reasons
          action={
            <div className="row">
              <button className="btn sm" onClick={() => navigate('constellation', { id: g.id })}>
                <Orbit /> Constellation
              </button>
              <button className="btn sm" onClick={() => navigate('similaires', { ids: [g.id] })}>
                <GitCompareArrows /> Affiner
              </button>
            </div>
          }
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ présentation */
function HtmlBlock({ html, className }: { html: string; className?: string }) {
  const clean = useMemo(() => sanitizeHtml(html), [html]);
  return (
    <div
      className={cx(className, 'selectable')}
      dangerouslySetInnerHTML={{ __html: clean }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest('a[data-href]') as HTMLElement | null;
        if (a) {
          e.preventDefault();
          api.openExternal(realHref(a.dataset.href!));
        }
      }}
    />
  );
}

function Presentation({ g, onMedia }: { g: GameDetail; onMedia: () => void }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      {g.descriptionLang === 'en' && (
        <div className="lang-note">
          <Globe />
          <span>Ce jeu ne propose pas de description en français : voici le texte officiel de l’éditeur, en anglais.</span>
        </div>
      )}
      {g.shortDesc && <p className="lede selectable" style={{ fontSize: 17, marginTop: 0, color: 'var(--text)' }}>{g.shortDesc}</p>}
      {(g.trailers.length > 0 || g.screenshots.length > 0) && (
        <div className="media-strip" style={{ gridAutoColumns: 210, marginBottom: 18 }}>
          {g.trailers.slice(0, 1).map((t, i) => (
            <button key={'t' + i} onClick={onMedia} className="on" style={{ opacity: 1 }}>
              <img src={img(t.thumb)} alt="" />
              <span className="play"><PlayCircle size={34} /></span>
            </button>
          ))}
          {g.screenshots.slice(0, 6).map((s, i) => (
            <button key={i} onClick={onMedia} style={{ opacity: 0.9 }}>
              <img src={img(s.thumb)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      {g.descriptionHtml ? (
        <div style={{ position: 'relative', maxHeight: expanded ? 'none' : 720, overflow: 'hidden' }}>
          <HtmlBlock html={g.descriptionHtml} className="desc" />
          {!expanded && (
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 160, background: 'linear-gradient(180deg, transparent, var(--bg))', display: 'grid', placeItems: 'end center' }}>
              <button className="btn" onClick={() => setExpanded(true)}>Lire la suite</button>
            </div>
          )}
        </div>
      ) : (
        <div className="notice">
          <Info />
          <div>
            {g.detailsStatus === 'hors-ligne'
              ? 'La description complète n’a pas pu être chargée (connexion indisponible ?). Elle apparaîtra dès que la boutique répondra.'
              : 'Aucune description détaillée n’est disponible pour ce jeu dans les sources consultées.'}
          </div>
        </div>
      )}
      {g.features.length > 0 && (
        <>
          <div className="where-group" style={{ marginTop: 26 }}>Fonctionnalités</div>
          <div className="chips">
            {g.features.map((f) => (
              <span key={f} className="chip">{f}</span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ médias */
function youtubeId(u?: string) {
  if (!u) return null;
  const m = u.match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([\w-]{6,})/);
  return m ? m[1] : /^[\w-]{11}$/.test(u) ? u : null;
}

function VideoPlayer({ t }: { t: Trailer }) {
  const ref = useRef<HTMLVideoElement>(null);
  const yt = youtubeId(t.youtube);
  useEffect(() => {
    const v = ref.current;
    if (!v || yt) return;
    if (t.mp4 || t.webm) return;
    if (t.hls && Hls.isSupported()) {
      const h = new Hls({ enableWorker: false, capLevelToPlayerSize: true });
      h.loadSource(t.hls);
      h.attachMedia(v);
      return () => h.destroy();
    }
  }, [t, yt]);
  if (yt) return <iframe src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0`} allow="autoplay; encrypted-media; fullscreen" allowFullScreen title={t.name} />;
  return (
    <video ref={ref} controls autoPlay poster={img(t.thumb)} style={{ objectFit: 'contain' }}>
      {t.webm && <source src={t.webm} type="video/webm" />}
      {t.mp4 && <source src={t.mp4} type="video/mp4" />}
    </video>
  );
}

function Media({ g }: { g: GameDetail }) {
  type M = { kind: 'video'; t: Trailer } | { kind: 'shot'; full: string; thumb: string };
  const items: M[] = [...g.trailers.map((t) => ({ kind: 'video' as const, t })), ...g.screenshots.map((s) => ({ kind: 'shot' as const, ...s }))];
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState<string | null>(null);
  if (!items.length) return <Empty icon={Eye} title="Aucun média disponible">Les sources consultées ne fournissent ni capture ni bande-annonce pour ce jeu.</Empty>;
  const cur = items[Math.min(i, items.length - 1)];
  return (
    <div>
      <div className="media-main">
        {cur.kind === 'video' ? (
          <VideoPlayer key={i} t={cur.t} />
        ) : (
          <img src={img(cur.full)} alt="" style={{ cursor: 'zoom-in', objectFit: 'contain' }} onClick={() => setZoom(cur.full)} />
        )}
      </div>
      <div className="media-strip">
        {items.map((m, k) => (
          <button key={k} className={cx(k === i && 'on')} onClick={() => setI(k)}>
            <img src={img(m.kind === 'video' ? m.t.thumb : m.thumb)} alt="" loading="lazy" />
            {m.kind === 'video' && <span className="play"><Play size={22} fill="currentColor" /></span>}
          </button>
        ))}
      </div>
      <AnimatePresence>
        {zoom && (
          <motion.div className="lightbox" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setZoom(null)}>
            <img src={img(zoom)} alt="" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* --------------------------------------------------------------------- ADN */
function Dna({ g }: { g: GameDetail }) {
  return (
    <div style={{ display: 'grid', gap: 22 }}>
      {g.concepts.length > 0 && (
        <div className="panel">
          <div className="panel-title">
            <Users />
            <h3>Ce qu’en retiennent les joueurs</h3>
          </div>
          <p className="muted" style={{ marginTop: -6 }}>Analysé localement à partir des critiques des joueurs (aucun spoiler affiché).</p>
          <div style={{ display: 'grid', gap: 8 }}>
            {g.concepts.map((c) => (
              <div key={c.id} className="row" style={{ gap: 14 }}>
                <span style={{ width: 230, fontWeight: 600 }}>{c.label}</span>
                <div className="bar grow" style={{ marginTop: 0, height: 6 }}>
                  <i style={{ width: `${Math.max(8, c.score)}%` }} />
                </div>
                <span className="muted" style={{ width: 44, textAlign: 'right', fontSize: 12 }}>{c.score >= 70 ? 'fort' : c.score >= 45 ? 'net' : 'présent'}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="panel">
        <div className="panel-title">
          <Tag />
          <h3>Ses ingrédients</h3>
        </div>
        {(g.dims ?? []).map((d) => (
          <div key={d.dim} className="dimbar">
            <span className="k">{d.label}</span>
            <div className="chips">
              {d.tags.map((t) => (
                <button key={t.id} className={cx('chip', `dim-${d.dim}`)} onClick={() => navigate('explorer', { filters: { tagsAll: [t.id] } })} title="Explorer les jeux avec ce tag">
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!g.dims?.length && <p className="muted">Ce jeu n’a pas encore été décrit par la communauté.</p>}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- configuration */
const COMPAT_LABEL: Record<number, { text: string; tone: string }> = {
  3: { text: 'Tourne bien sur votre PC', tone: 'ok' },
  2: { text: 'Configuration minimale atteinte', tone: 'mid' },
  1: { text: 'Trop exigeant pour votre PC', tone: 'bad' },
};
function CompatPill({ level, onClick }: { level: number; onClick?: () => void }) {
  const l = COMPAT_LABEL[level];
  if (!l) return null;
  return (
    <button className={cx('compat-pill', l.tone)} onClick={onClick} title="Comparaison estimée entre la configuration demandée et votre matériel">
      <Cpu size={14} /> {l.text}
    </button>
  );
}
const PART_LEVEL: Record<number, string> = { 3: 'Recommandée atteinte', 2: 'Minimum atteint', 1: 'En dessous du minimum', 0: 'Non évaluable' };
function CompatPanel({ g }: { g: GameDetail }) {
  const c = g.compat;
  if (!c || !c.parts.length) return null;
  return (
    <div className="panel compat-panel" style={{ marginBottom: 16 }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <h3 style={{ margin: 0 }}>Votre PC face à ce jeu</h3>
        {c.level > 0 && <CompatPill level={c.level} />}
      </div>
      <table className="compat-table">
        <tbody>
          {c.parts.map((p) => (
            <tr key={p.part}>
              <th>{p.label}</th>
              <td className="selectable">{p.have}</td>
              <td className={cx('lvl', p.level === 3 ? 'ok' : p.level === 2 ? 'mid' : p.level === 1 ? 'bad' : '')}>{PART_LEVEL[p.level]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted" style={{ fontSize: 12.5, margin: '10px 0 0' }}>
        Estimation : chaque composant demandé est comparé à votre matériel grâce à des indices de performance tirés de bancs d’essai publics.
        Un composant que la fiche ne permet pas d’identifier n’est pas évalué.
      </p>
    </div>
  );
}
function Requirements({ g }: { g: GameDetail }) {
  const r = g.requirements;
  if (!r?.minimum && !r?.recommended)
    return (
      <Empty icon={Cpu} title="Configuration non communiquée">
        La boutique source ne publie pas de configuration requise pour ce jeu.{' '}
        <a onClick={() => api.openExternal(`https://www.pcgamingwiki.com/w/index.php?search=${encodeURIComponent(g.name)}`)} style={{ cursor: 'pointer' }}>Voir PCGamingWiki</a>
      </Empty>
    );
  return (
    <>
    <CompatPanel g={g} />
    <div className="cols-2">
      {r.minimum && (
        <div className="panel">
          <h3>Minimale</h3>
          <HtmlBlock html={r.minimum} className="req" />
        </div>
      )}
      {r.recommended && (
        <div className="panel">
          <h3>Recommandée</h3>
          <HtmlBlock html={r.recommended} className="req" />
        </div>
      )}
    </div>
    </>
  );
}

/* ------------------------------------------------------------------ langues */
function LanguagesTab({ g }: { g: GameDetail }) {
  if (!g.languages?.length) {
    if (g.languagesHtml) return <div className="panel"><HtmlBlock html={g.languagesHtml} className="req" /></div>;
    return <Empty icon={Languages} title="Langues non communiquées">Les sources consultées n’indiquent pas les langues prises en charge.</Empty>;
  }
  const yes = <CircleCheck size={17} color="var(--good)" />;
  const no = <Minus size={17} color="var(--text-3)" />;
  return (
    <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
        <thead>
          <tr style={{ color: 'var(--text-3)', textAlign: 'left' }}>
            <th style={{ padding: '14px 20px' }}>Langue</th>
            <th style={{ textAlign: 'center' }}>Interface</th>
            <th style={{ textAlign: 'center' }}>Doublage</th>
            <th style={{ textAlign: 'center' }}>Sous-titres</th>
          </tr>
        </thead>
        <tbody>
          {g.languages.map((l) => (
            <tr key={l.name} style={{ borderTop: '1px solid var(--line)', background: l.name === 'Français' ? 'rgba(246,180,76,0.06)' : undefined }}>
              <td style={{ padding: '10px 20px', fontWeight: l.name === 'Français' ? 800 : 600 }}>{l.name}</td>
              <td><div style={{ display: 'grid', placeItems: 'center' }}>{l.interface ? yes : no}</div></td>
              <td><div style={{ display: 'grid', placeItems: 'center' }}>{l.audio ? yes : no}</div></td>
              <td><div style={{ display: 'grid', placeItems: 'center' }}>{l.subtitles ? yes : no}</div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ----------------------------------------------------------------- où jouer */
const KIND_LABEL: Record<WhereToPlay['kind'], string> = {
  store: 'Boutiques officielles',
  subscription: 'Abonnements',
  free: 'Gratuit',
  demo: 'Démos',
  official: 'Site officiel',
  deal: 'Meilleurs prix chez les revendeurs officiels',
  info: 'Pour aller plus loin',
};
const KIND_ICON: Record<WhereToPlay['kind'], any> = { store: Store, subscription: Sparkles, free: Gift, demo: Download, official: Globe, deal: BadgePercent, info: ExternalLink };
const STORE_ABBR: Record<string, string> = { steam: 'S', gog: 'G', epic: 'E', gamepass: 'GP', msstore: 'MS', ubisoft: 'U', battlenet: 'B', humble: 'H', itch: 'io' };

function WherePanel({ g, deals }: { g: GameDetail; deals: WhereToPlay[] | null }) {
  const all = [...g.where, ...(deals ?? [])];
  const order: WhereToPlay['kind'][] = ['free', 'subscription', 'store', 'demo', 'deal', 'official', 'info'];
  return (
    <div className="panel">
      <div className="panel-title">
        <Play />
        <h3>Où jouer ?</h3>
      </div>
      {order.map((k) => {
        const rows = all.filter((w) => w.kind === k);
        if (!rows.length) return null;
        const Icon = KIND_ICON[k];
        return (
          <div key={k}>
            <div className="where-group">{KIND_LABEL[k]}</div>
            <div className="where">
              {rows.map((w, i) => (
                <div key={i} className="where-row" onClick={() => api.openExternal(w.url)} title={w.url}>
                  <span className="ico">{STORE_ABBR[w.store] ?? <Icon />}</span>
                  <span className="l">
                    <b>{w.label}</b>
                    {w.note && <span>{w.note}</span>}
                  </span>
                  {w.price && <span className="p">{w.price}</span>}
                  <ExternalLink size={14} color="var(--text-3)" />
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {deals === null && (
        <div className="row muted" style={{ marginTop: 12, fontSize: 12.5 }}>
          <span className="loader" style={{ width: 14, height: 14 }} /> Recherche des meilleurs prix…
        </div>
      )}
    </div>
  );
}

function InfoPanel({ g }: { g: GameDetail }) {
  const pt = g.playtimeMedian ? fmtHours(g.playtimeMedian) : null;
  return (
    <div className="panel">
      <div className="panel-title">
        <Info />
        <h3>En bref</h3>
      </div>
      {(g.reviewPct != null && g.reviewCount >= 10) || g.metacritic ? (
        <div className="row" style={{ gap: 18, marginBottom: 16 }}>
          {g.reviewPct != null && g.reviewCount >= 10 && (
            <div className="scorebox">
              <ScoreRing value={g.reviewPct} label="Avis des joueurs" />
              <div style={{ fontSize: 12 }}>
                <b style={{ display: 'block', fontSize: 13 }}>Joueurs</b>
                <span className="muted">{fmtNum(g.reviewCount)} avis</span>
              </div>
            </div>
          )}
          {g.metacritic && (
            <div className="scorebox" style={{ cursor: g.metacritic.url ? 'pointer' : undefined }} onClick={() => g.metacritic?.url && api.openExternal(g.metacritic.url)}>
              <ScoreRing value={g.metacritic.score} label="Metacritic" />
              <div style={{ fontSize: 12 }}>
                <b style={{ display: 'block', fontSize: 13 }}>Presse</b>
                <span className="muted">Metacritic</span>
              </div>
            </div>
          )}
        </div>
      ) : null}
      <dl className="kv">
        {g.developers.length > 0 && (<><dt>Développement</dt><dd>{g.developers.join(', ')}</dd></>)}
        {g.publishers.length > 0 && (<><dt>Édition</dt><dd>{g.publishers.join(', ')}</dd></>)}
        {(g.releaseTs || g.releaseText) && (<><dt>Sortie</dt><dd>{g.comingSoon ? releaseLabel(g) : fmtDate(g.releaseTs) ?? g.releaseText}</dd></>)}
        {pt && (<><dt>Temps de jeu</dt><dd className="row" style={{ gap: 6 }}><Clock size={14} /> {pt} <span className="muted">(médiane des joueurs)</span></dd></>)}
        {g.ageRating && (<><dt>Classification</dt><dd>{g.ageRating}</dd></>)}
        {g.controller ? (<><dt>Manette</dt><dd>{g.controller === 2 ? 'Prise en charge complète' : 'Prise en charge partielle'}</dd></>) : null}
        {g.deck ? (<><dt>Steam Deck</dt><dd>{['Inconnu', 'Non pris en charge', 'Jouable', 'Vérifié'][g.deck]}</dd></>) : null}
        {g.website && (<><dt>Site</dt><dd><a style={{ cursor: 'pointer' }} onClick={() => api.openExternal(g.website!)}>{g.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 40)}</a></dd></>)}
        {g.sources.length > 0 && (<><dt>Sources</dt><dd className="muted">{g.sources.join(', ')}</dd></>)}
      </dl>
    </div>
  );
}
