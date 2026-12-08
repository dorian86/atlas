// Concepts ludiques que Steam ne propose pas comme tags (rupture du 4e mur,
// retournements de situation, jeux qui font pleurer…). Ils sont détectés dans
// les descriptions et dans les avis des joueurs (jamais affichés : seul le
// concept extrait est conservé, ce qui évite les spoilers).

import type { DimensionKey } from './taxonomy';

export interface ConceptDef {
  id: string;
  label: string;
  /** phrase courte utilisée dans les explications */
  reason: string;
  dim: DimensionKey;
  /** motifs (anglais + français), insensibles à la casse */
  patterns: RegExp[];
  /** proportion d'avis qui doivent le mentionner pour un score de 1 */
  saturation: number;
  /** tags Steam qui renforcent ce concept */
  tags?: number[];
  weight: number;
}

const r = (s: string) => new RegExp(s, 'i');

export const CONCEPTS: ConceptDef[] = [
  {
    id: 'fourth_wall', label: 'Brise le quatrième mur', reason: 'brise le quatrième mur', dim: 'narration', weight: 2.2,
    patterns: [r('fourth[- ]wall'), r('4th[- ]wall'), r('quatri[eè]me mur'), r('4e mur'), r('talks? (directly )?to (you|the player)'), r('breaks? the wall')],
    saturation: 0.04,
  },
  {
    id: 'meta', label: 'Expérience méta', reason: 'joue avec le joueur et ses attentes (méta)', dim: 'narration', weight: 2.0,
    patterns: [r('\\bmeta\\b'), r('meta[- ]?(narrative|fiction|game|horror|commentary)'), r('self[- ]aware'), r('knows? (that )?(you|you\'re|it\'s) (are )?(playing|a game)'), r('metafiction'), r('m[ée]ta[- ]?(fiction|narratif|jeu)'), r('m[eé]ta\\b'), r('save files?'), r('game files'), r('\\barg\\b')],
    saturation: 0.05,
  },
  {
    id: 'plot_twist', label: 'Retournements de situation', reason: 'réserve des retournements inattendus', dim: 'narration', weight: 1.6,
    patterns: [r('plot[- ]twists?'), r('\\btwists?\\b'), r("didn'?t see (it|that) coming"), r('rebondissements?'), r('retournements?'), r('unexpected (ending|turn)')],
    saturation: 0.08,
  },
  {
    id: 'mind_bending', label: 'Retourne le cerveau', reason: 'retourne le cerveau', dim: 'emotion', weight: 1.6,
    patterns: [r('mind[- ]?(bending|blowing|blown|boggling|fuck|screw)'), r('blew my mind'), r('trippy'), r('existential'), r('reality[- ]bending'), r('d[ée]routant'), r('perturbant'), r('head ?ache'), r('confus(ing|ed) in a good')],
    saturation: 0.05,
    tags: [1710, 1714, 15277, 4400],
  },
  {
    id: 'tearjerker', label: 'Émotionnellement marquant', reason: 'touche profondément', dim: 'emotion', weight: 1.7,
    patterns: [r('\\bcr(y|ied|ying)\\b'), r('tears?\\b'), r('tear[- ]?jerker'), r('heart[- ]?(breaking|wrenching|broken|warming)'), r('bawl'), r('sob(bed|bing)'), r('emotional rollercoaster'), r('pleur'), r('larmes?'), r('bouleversant'), r('poignant'), r('touching'), r('moving story')],
    saturation: 0.08,
    tags: [5608],
  },
  {
    id: 'bittersweet', label: 'Mélancolique', reason: 'porte une douce mélancolie', dim: 'ambiance', weight: 1.2,
    patterns: [r('melanchol'), r('m[ée]lancol'), r('bittersweet'), r('doux[- ]amer'), r('nostalgi')],
    saturation: 0.04,
  },
  {
    id: 'unsettling', label: 'Dérangeant', reason: 'installe un malaise durable', dim: 'ambiance', weight: 1.4,
    patterns: [r('unsettling'), r('disturbing'), r('creepy'), r('eerie'), r('uncanny'), r('d[ée]rangeant'), r('malaise'), r('glauque'), r('inqui[ée]tant')],
    saturation: 0.06,
    tags: [1721, 7432],
  },
  {
    id: 'terrifying', label: 'Terrifiant', reason: 'fait vraiment peur', dim: 'emotion', weight: 1.3,
    patterns: [r('terrif(ying|ied)'), r('\\bscar(y|ed|iest)\\b'), r('nightmares?'), r('pee?d my pants'), r('jump ?scares?'), r('terrifiant'), r('flipp[ée]'), r('cauchemar')],
    saturation: 0.08,
    tags: [1667, 3978, 42089],
  },
  {
    id: 'cute_dark', label: 'Mignon en apparence, sombre en réalité', reason: 'cache sa noirceur derrière une façade mignonne', dim: 'ambiance', weight: 1.8,
    patterns: [r('(cute|adorable|innocent)[^.]{0,40}(dark|disturbing|horror|creepy)'), r('not (as )?(cute|innocent) as'), r("don'?t (be fooled|let the (cute|art))"), r('mignon[^.]{0,40}(sombre|horreur|glauque)')],
    saturation: 0.03,
  },
  {
    id: 'hilarious', label: 'Hilarant', reason: 'fait vraiment rire', dim: 'emotion', weight: 1.1,
    patterns: [r('hilarious'), r('laugh(ed|ing)? (so hard|out loud)'), r('\\blol\\b'), r('funniest'), r('hilarant'), r('mort de rire'), r('dr[ôo]le')],
    saturation: 0.08,
    tags: [4136, 1719],
  },
  {
    id: 'cozy', label: 'Réconfortant', reason: 'apaise et réconforte', dim: 'ambiance', weight: 1.1,
    patterns: [r('\\bcozy\\b'), r('\\bcosy\\b'), r('wholesome'), r('relaxing'), r('calming'), r('peaceful'), r('chill'), r('r[ée]confortant'), r('apaisant'), r('relaxant')],
    saturation: 0.08,
    tags: [97376, 552282, 1654],
  },
  {
    id: 'addictive', label: 'Extrêmement addictif', reason: 'est redoutablement addictif', dim: 'rejouabilite', weight: 1.4,
    patterns: [r('addict'), r('one more (run|turn|round|game|day)'), r("(couldn'?t|can'?t) stop playing"), r('hours (just )?(fly|disappear|vanish)'), r('time (flies|sink)'), r('drogue'), r('encore une partie')],
    saturation: 0.08,
    tags: [4190, 4711],
  },
  {
    id: 'hundreds_hours', label: 'Des centaines d’heures', reason: 'peut occuper des centaines d’heures', dim: 'rejouabilite', weight: 1.3,
    patterns: [r('(hundreds|thousands) of hours'), r('[1-9][0-9]{2,3}\\+? ?(hours|hrs|h\\b)'), r('centaines d.heures')],
    saturation: 0.06,
  },
  {
    id: 'one_sitting', label: 'Se termine en une soirée', reason: 'se boucle en une soirée', dim: 'rejouabilite', weight: 1.2,
    patterns: [r('one sitting'), r('short (but|and) (sweet|memorable)'), r('(a|one|single) (evening|afternoon)'), r('(1|2|3|two|three|couple of) hours? (long|to (beat|finish|complete))'), r('une soir[ée]e'), r('court mais')],
    saturation: 0.06,
    tags: [4234],
  },
  {
    id: 'original', label: 'Concept original', reason: 'propose un concept rarement vu', dim: 'ambiance', weight: 1.4,
    patterns: [r('unique (concept|idea|experience|game)'), r('never (played|seen) anything like'), r('one of a kind'), r('innovative'), r('fresh (take|idea|concept)'), r('original(ity)? '), r('creative'), r('concept original'), r('in[ée]dit')],
    saturation: 0.07,
    tags: [13782],
  },
  {
    id: 'masterpiece', label: 'Chef-d’œuvre selon les joueurs', reason: 'est qualifié de chef-d’œuvre par ses joueurs', dim: 'meta', weight: 0.8,
    patterns: [r('masterpiece'), r('chef[- ]d.?(oe|œ)uvre'), r('best game (i|ive|i\'ve) ever'), r('goty'), r('10/10')],
    saturation: 0.12,
  },
  {
    id: 'underrated', label: 'Sous-estimé', reason: 'mérite bien plus d’attention', dim: 'meta', weight: 1.0,
    patterns: [r('underrated'), r('hidden gem'), r('deserves (way |so )?(more|much more) (attention|love|players|recognition)'), r('criminally'), r('p[ée]pite'), r('sous[- ]?(estim|cot)')],
    saturation: 0.05,
  },
  {
    id: 'time_loop', label: 'Boucle temporelle', reason: 'repose sur une boucle temporelle', dim: 'mecanique', weight: 1.6,
    patterns: [r('time[- ]loop'), r('groundhog'), r('boucle temporelle'), r('relive the same'), r('loops? (again|back)')],
    saturation: 0.04,
    tags: [6625],
  },
  {
    id: 'exploration_freedom', label: 'Grande liberté d’exploration', reason: 'laisse une grande liberté d’exploration', dim: 'mecanique', weight: 1.3,
    patterns: [r('go anywhere'), r('freedom'), r('explore (anywhere|everything|freely)'), r('non[- ]?linear'), r('libert[ée]'), r('open[- ]ended')],
    saturation: 0.08,
    tags: [1695, 3834, 6869, 3810],
  },
  {
    id: 'secrets', label: 'Secrets et mystères cachés', reason: 'regorge de secrets à percer', dim: 'narration', weight: 1.2,
    patterns: [r('secrets?'), r('hidden (stuff|things|areas|meaning)'), r('easter eggs?'), r('lore (digging|hunting)'), r('cryptic'), r('cipher')],
    saturation: 0.08,
    tags: [5716, 3854],
  },
  {
    id: 'aha_puzzles', label: 'Énigmes « eurêka »', reason: 'offre de vrais moments « eurêka »', dim: 'mecanique', weight: 1.3,
    patterns: [r('aha moments?'), r('eureka'), r('(feel|felt) (so )?(smart|genius|clever)'), r('brain ?(teaser|burn)'), r('clever puzzles?')],
    saturation: 0.05,
    tags: [1664, 6129],
  },
  {
    id: 'atmosphere', label: 'Ambiance saisissante', reason: 'a une ambiance saisissante', dim: 'ambiance', weight: 1.0,
    patterns: [r('atmospher'), r('ambiance'), r('immersi')],
    saturation: 0.15,
    tags: [4166, 3934],
  },
  {
    id: 'soundtrack', label: 'Bande-son marquante', reason: 'porte une bande-son marquante', dim: 'ambiance', weight: 0.9,
    patterns: [r('soundtrack'), r('\\bost\\b'), r('music (is|was) (amazing|beautiful|incredible|great|fantastic)'), r('bande[- ]son'), r('musique')],
    saturation: 0.15,
    tags: [1756],
  },
  {
    id: 'writing', label: 'Écriture remarquable', reason: 'est remarquablement écrit', dim: 'narration', weight: 1.2,
    patterns: [r('(great|amazing|brilliant|excellent|beautiful|fantastic) (writing|story|narrative|dialogue)'), r('well[- ]written'), r('storytelling'), r('[ée]criture')],
    saturation: 0.12,
    tags: [1742, 7702],
  },
  {
    id: 'brutal', label: 'Difficulté exigeante', reason: 'réclame persévérance et précision', dim: 'difficulte', weight: 1.0,
    patterns: [r('rage ?quit'), r('punishing'), r('brutal(ly)? (hard|difficult)'), r('so hard'), r('git gud'), r('exigeant'), r('die (a lot|over and over)')],
    saturation: 0.08,
    tags: [4026, 1733, 29482],
  },
  {
    id: 'with_friends', label: 'Génial entre amis', reason: 'brille entre amis', dim: 'mode', weight: 1.0,
    patterns: [r('with (your |my )?(friends|buddies|mates)'), r('entre (potes|amis)'), r('co-?op is')],
    saturation: 0.15,
    tags: [1685, 3843, 3841],
  },
  {
    id: 'weird', label: 'Étrange et singulier', reason: 'cultive une étrangeté singulière', dim: 'ambiance', weight: 1.2,
    patterns: [r('\\bweird\\b'), r('bizarre'), r('\\bstrange\\b'), r('surreal'), r('dreamlike'), r('[ée]trange'), r('onirique'), r('lynch')],
    saturation: 0.08,
    tags: [1710, 13782, 1714],
  },
  {
    id: 'philosophical', label: 'Réflexion philosophique', reason: 'invite à la réflexion', dim: 'narration', weight: 1.2,
    patterns: [r('philosoph'), r('makes? you think'), r('thought[- ]provoking'), r('meaning of life'), r('r[ée]flexion')],
    saturation: 0.06,
    tags: [15277],
  },
  {
    id: 'choices', label: 'Vos choix comptent', reason: 'fait vraiment peser vos choix', dim: 'narration', weight: 1.1,
    patterns: [r('choices? (matter|really matter)'), r('your (decisions|choices) (affect|change|matter)'), r('multiple endings'), r('different endings'), r('choix')],
    saturation: 0.08,
    tags: [6426, 6971, 9592],
  },
];

export const CONCEPT_BY_ID = new Map(CONCEPTS.map((c) => [c.id, c]));
