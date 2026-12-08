// Lexique de compréhension du langage naturel (français + anglais).
// Chaque entrée traduit une expression en tags Steam, concepts ou filtres.
import type { SearchFilters } from '../../shared/types';
import { T } from '../../shared/taxonomy';

export interface LexEntry {
  re: RegExp;
  label: string;
  tags?: [number, number][];
  concepts?: [string, number][];
  filters?: Partial<SearchFilters> | ((m: RegExpMatchArray) => Partial<SearchFilters>);
  sort?: 'pepite' | 'note' | 'recent';
  /** l'expression ne peut pas être niée (ex. « moins de 10 € ») */
  noNeg?: boolean;
}

const w = (s: string) => new RegExp(`(?:^|[^a-z0-9])(?:${s})(?=$|[^a-z0-9])`, 'i');
const YEAR = new Date().getFullYear();

export const LEXICON: LexEntry[] = [
  // --- horreur & tension
  { re: w('horreur psycho(?:logique)?|psychological horror|horreur mentale'), label: 'horreur psychologique', tags: [[T.PSY_HORROR, 1], [T.PSYCHOLOGICAL, 0.5]], concepts: [['unsettling', 0.6]] },
  { re: w('survival horror'), label: 'survival horror', tags: [[T.SURVIVAL_HORROR, 1], [T.HORROR, 0.6]] },
  { re: w('horreur|horror|effrayant|flippant|fait peur|faire peur|terrifiant|epouvante|qui fait flipper'), label: 'horreur', tags: [[T.HORROR, 1]], concepts: [['terrifying', 0.6]] },
  { re: w('derangeant|malaisant|glauque|malsain|inquietant|disturbing|creepy'), label: 'malaise', concepts: [['unsettling', 1]], tags: [[T.PSY_HORROR, 0.4], [T.DARK, 0.4]] },
  { re: w('jump ?scares?'), label: 'jump scares', tags: [[T.JUMP_SCARE, 1]] },
  { re: w('lovecraft\\w*|cthulhu|horreur cosmique|cosmic horror'), label: 'horreur lovecraftienne', tags: [[T.LOVECRAFT, 1]] },
  { re: w('thriller|suspense|tendu'), label: 'suspense', tags: [[T.THRILLER, 1]] },

  // --- méta & narration
  { re: w('quatrieme mur|4e mur|4eme mur|4 eme mur|fourth wall|4th wall'), label: 'rupture du quatrième mur', concepts: [['fourth_wall', 1.2], ['meta', 0.6]] },
  { re: w('meta|metafiction|joue avec (?:le joueur|les joueurs|vous|toi|moi|ton esprit|ta tete)|se joue (?:de|du) (?:vous|toi|moi|joueur)|manipule (?:le joueur|les joueurs)|conscient d.etre un jeu|sait que (?:tu|vous) (?:joues|jouez)|plays with the player|self[- ]aware'), label: 'expérience méta', concepts: [['meta', 1.2], ['fourth_wall', 0.8], ['mind_bending', 0.4]], tags: [[T.PSYCHOLOGICAL, 0.4]] },
  { re: w('retournements?|twists?|plot twists?|rebondissements?|surprenant|inattendu|on ne voit pas venir'), label: 'retournements de situation', concepts: [['plot_twist', 1]], tags: [[T.MYSTERY, 0.3]] },
  { re: w('retourne(?:r)? le cerveau|mind ?(?:blowing|bending|fuck)|casse la tete|perturbant|deroutant|retourne la tete|hallucinant'), label: 'retourne le cerveau', concepts: [['mind_bending', 1.2]], tags: [[T.PSYCHOLOGICAL, 0.5], [T.SURREAL, 0.4]] },
  { re: w('histoire|scenario|narratif|narration|recit|story|intrigue|bien ecrit'), label: 'narration', tags: [[T.STORY_RICH, 1], [T.NARRATIVE, 0.6]], concepts: [['writing', 0.6]] },
  { re: w('choix|decisions?|consequences|choices? matter|embranchements'), label: 'choix qui comptent', tags: [[T.CHOICES, 1], [T.MULTIPLE_ENDINGS, 0.7]], concepts: [['choices', 0.8]] },
  { re: w('fins? multiples|plusieurs fins|multiple endings'), label: 'fins multiples', tags: [[T.MULTIPLE_ENDINGS, 1]] },
  { re: w('enquete|detective|investigation|polar'), label: 'enquête', tags: [[T.DETECTIVE, 1], [T.INVESTIGATION, 0.8], [T.MYSTERY, 0.5]] },
  { re: w('mystere|mysterieux|mystery|secrets?'), label: 'mystère', tags: [[T.MYSTERY, 1]], concepts: [['secrets', 0.6]] },
  { re: w('philosophi\\w*|existentiel|fait reflechir|reflexion sur'), label: 'réflexion philosophique', tags: [[T.PHILOSOPHICAL, 1]], concepts: [['philosophical', 1]] },
  { re: w('visual novel|roman graphique|roman visuel|vn'), label: 'visual novel', tags: [[3799, 1]] },
  { re: w('fiction interactive|interactive fiction|textuel|text[- ]based'), label: 'fiction interactive', tags: [[T.INTERACTIVE_FICTION, 1], [T.TEXT_BASED, 0.6]] },
  { re: w('lore|univers riche|mythologie riche'), label: 'univers riche', tags: [[T.LORE, 1]] },

  // --- émotions & ambiances
  { re: w('bouleversant\\w*|emouvant\\w*|pleurer|larmes|touchant\\w*|poignant\\w*|emotion\\w*|qui fait pleurer|triste|tearjerker|heartbreaking|dechirant'), label: 'émotion forte', tags: [[T.EMOTIONAL, 1], [T.STORY_RICH, 0.4]], concepts: [['tearjerker', 1.2], ['bittersweet', 0.4]] },
  { re: w('melancoli\\w*|nostalgi\\w*|doux[- ]amer|bittersweet'), label: 'mélancolie', concepts: [['bittersweet', 1]], tags: [[T.EMOTIONAL, 0.4]] },
  { re: w('drole|humour|rire|marrant|comique|hilarant|fun(?:ny)?|comedie|deconne'), label: 'humour', tags: [[T.FUNNY, 1], [T.COMEDY, 0.8]], concepts: [['hilarious', 0.8]] },
  { re: w('humour noir|dark humou?r|cynique'), label: 'humour noir', tags: [[T.DARK_HUMOR, 1]] },
  { re: w('cosy|cozy|reconfortant|doux|douceur|chill|relax\\w*|detente|zen|calme|apaisant|paisible|tranquille|bienveillant|wholesome'), label: 'douceur et détente', tags: [[T.COZY, 1], [T.RELAXING, 0.9], [T.WHOLESOME, 0.7]], concepts: [['cozy', 1]] },
  { re: w('mignon|kawaii|cute|adorable'), label: 'mignon', tags: [[T.CUTE, 1]] },
  { re: w('sombre|noirceur|dark|glauque|deprimant'), label: 'sombre', tags: [[T.DARK, 1]] },
  { re: w('atmospher\\w*|ambiance|immersi\\w*'), label: 'ambiance', tags: [[T.ATMOSPHERIC, 1], [T.IMMERSIVE, 0.5]], concepts: [['atmosphere', 0.7]] },
  { re: w('bizarre|etrange|surrealiste|surreal|wtf|onirique|reve|absurde|chelou|weird'), label: 'étrangeté', tags: [[T.SURREAL, 1], [T.EXPERIMENTAL, 0.4]], concepts: [['weird', 1]] },
  { re: w('psychedelique|trippant|trippy'), label: 'psychédélique', tags: [[T.PSYCHEDELIC, 1]] },
  { re: w('epique|grandiose|epic'), label: 'épique', tags: [[T.EPIC, 1]] },
  { re: w('bande[- ]son|musique|soundtrack|ost'), label: 'bande-son', tags: [[T.GREAT_OST, 1]], concepts: [['soundtrack', 0.8]] },
  { re: w('magnifique|beau|joli|sublime|superbe|splendide|beautiful|artistique'), label: 'beauté visuelle', tags: [[T.BEAUTIFUL, 1]] },
  { re: w('original|unique|innovant|jamais vu|inedit|experimental|concept'), label: 'originalité', tags: [[T.EXPERIMENTAL, 0.8]], concepts: [['original', 1.1]] },

  // --- rythme & durée
  { re: w('addictif|addict|accro|accroche|drogue|encore une partie|one more (?:run|turn)'), label: 'addictif', tags: [[T.ADDICTIVE, 1], [T.REPLAY, 0.7]], concepts: [['addictive', 1.2]] },
  { re: w('(?:des )?centaines d.heures|milliers d.heures|des heures et des heures|infini|sans fin|tres long|long terme|enorme duree de vie|rejouab\\w*'), label: 'des centaines d’heures', tags: [[T.REPLAY, 1], [T.SANDBOX, 0.5], [T.OWSC, 0.4], [T.COLONY_SIM, 0.4], [T.AUTOMATION, 0.4], [T.FOURX, 0.35], [T.CRAFTING, 0.3], [T.PROCGEN, 0.4]], concepts: [['hundreds_hours', 1], ['addictive', 0.5]], filters: { durationMin: 30 }, sort: 'note' },
  { re: w('(?:en |sur )?une soiree|une apres[- ]midi|en une seance|d.une traite|one sitting|en 2 heures|en deux heures|quelques heures'), label: 'une soirée', tags: [[T.SHORT, 0.8]], concepts: [['one_sitting', 1]], filters: { durationMax: 4 } },
  { re: w('court|courte|petit jeu|rapide a finir|short'), label: 'court', tags: [[T.SHORT, 1]], concepts: [['one_sitting', 0.6]], filters: { durationMax: 8 } },
  { re: w('week[- ]?end'), label: 'le temps d’un week-end', filters: { durationMax: 15 } },
  { re: w('difficile|dur|exigeant|hardcore|die (?:and|&) retry|punitif|challenge|challengeant'), label: 'exigeant', tags: [[T.DIFFICULT, 1], [T.UNFORGIVING, 0.6]], concepts: [['brutal', 0.8]] },
  { re: w('facile|accessible|casual|detendu|sans prise de tete'), label: 'accessible', tags: [[T.CASUAL, 1]] },
  { re: w('intense|nerveux|frenetique|adrenaline|rapide|fast[- ]paced|speed'), label: 'intensité', tags: [[T.FAST, 1]] },

  // --- genres
  { re: w('monde ouvert|open[- ]world'), label: 'monde ouvert', tags: [[T.OPEN_WORLD, 1]], concepts: [['exploration_freedom', 0.6]] },
  { re: w('explor\\w*'), label: 'exploration', tags: [[T.EXPLORATION, 1]], concepts: [['exploration_freedom', 0.7]] },
  { re: w('liberte|libre|grande liberte|sandbox|bac a sable|non lineaire|nonlinear'), label: 'liberté', tags: [[T.SANDBOX, 0.7], [T.NONLINEAR, 0.8]], concepts: [['exploration_freedom', 1.2]] },
  { re: w('jeu de role|jdr|rpg'), label: 'jeu de rôle', tags: [[T.RPG, 1]] },
  { re: w('jrpg|rpg japonais'), label: 'RPG japonais', tags: [[4434, 1]] },
  { re: w('crpg|rpg (?:old school|a l.ancienne|classique)|baldur.?s? gate'), label: 'RPG classique', tags: [[4474, 1], [10695, 0.7]] },
  { re: w('action[- ]rpg|arpg|hack.?n.?slash|diablo[- ]like'), label: 'action-RPG', tags: [[4231, 1], [1646, 0.5], [4236, 0.4]] },
  { re: w('souls[- ]?like|dark souls|elden ring|soulslike'), label: 'souls-like', tags: [[T.SOULSLIKE, 1], [T.DIFFICULT, 0.6], [T.DARK_FANTASY, 0.5]], concepts: [['brutal', 0.8]] },
  { re: w('metroidvania'), label: 'metroidvania', tags: [[T.METROIDVANIA, 1]] },
  { re: w('plate[- ]?formes?|platformer'), label: 'plateforme', tags: [[T.PLATFORMER, 1]] },
  { re: w('roguelike|rogue[- ]like|roguelite|rogue[- ]lite|roguelike d.action'), label: 'roguelike', tags: [[T.ROGUELIKE, 0.8], [T.ROGUELITE, 0.8], [T.ACTION_ROGUELIKE, 0.5]], concepts: [['addictive', 0.4]] },
  { re: w('deck[- ]?building|deckbuilder|cartes|card game|jeu de cartes'), label: 'cartes', tags: [[T.DECKBUILDING, 0.9], [T.CARD, 0.8], [T.ROGUELIKE_DECK, 0.6]] },
  { re: w('strategie|strategy|stratege'), label: 'stratégie', tags: [[T.STRATEGY, 1]] },
  { re: w('tour par tour|turn[- ]based'), label: 'tour par tour', tags: [[1677, 1], [4325, 0.5]] },
  { re: w('temps reel|rts'), label: 'temps réel', tags: [[1676, 1]] },
  { re: w('4x|grande strategie|grand strategy|civilization|civ'), label: 'grande stratégie', tags: [[T.FOURX, 0.9], [T.GRAND_STRATEGY, 0.8]] },
  { re: w('gestion|management|tycoon'), label: 'gestion', tags: [[T.MANAGEMENT, 1], [T.RESOURCE_MGMT, 0.5]] },
  { re: w('city[- ]?builder|construction de villes?|batir une ville'), label: 'construction de ville', tags: [[T.CITY_BUILDER, 1]] },
  { re: w('colonie|colony sim|rimworld'), label: 'colonie', tags: [[T.COLONY_SIM, 1], [T.BASE_BUILDING, 0.5]] },
  { re: w('automatisation|usine|factory|factorio'), label: 'automatisation', tags: [[T.AUTOMATION, 1]] },
  { re: w('survie|survival'), label: 'survie', tags: [[T.SURVIVAL, 1], [T.OWSC, 0.5]] },
  { re: w('craft\\w*|fabrication|crafting'), label: 'fabrication', tags: [[T.CRAFTING, 1]] },
  { re: w('construction|construire|batir|building'), label: 'construction', tags: [[T.BUILDING, 1], [T.BASE_BUILDING, 0.6]] },
  { re: w('fps|tir a la premiere personne|first[- ]person shooter'), label: 'FPS', tags: [[T.FPS, 1]] },
  { re: w('boomer shooter|retro fps|doom[- ]like'), label: 'boomer shooter', tags: [[1023537, 1], [T.FPS, 0.6]] },
  { re: w('shooter|jeu de tir|tir|fusillades?'), label: 'tir', tags: [[1774, 1]] },
  { re: w('infiltration|stealth|furtif|discretion'), label: 'infiltration', tags: [[T.STEALTH, 1]] },
  { re: w('immersive sim|simulation immersive'), label: 'immersive sim', tags: [[T.IMMERSIVE_SIM, 1]] },
  { re: w('simulation de marche|walking sim\\w*'), label: 'walking simulator', tags: [[T.WALKING_SIM, 1]] },
  { re: w('point (?:and|&|n) click|pointer et cliquer|aventure graphique'), label: 'point & click', tags: [[T.POINT_CLICK, 1]] },
  { re: w('puzzle|enigmes?|casse[- ]tetes?|reflexion|logique'), label: 'énigmes', tags: [[T.PUZZLE, 1], [T.LOGIC, 0.4]], concepts: [['aha_puzzles', 0.6]] },
  { re: w('course|racing|voitures?|pilotage'), label: 'course', tags: [[T.RACING, 1]] },
  { re: w('sport|sports|football|foot'), label: 'sport', tags: [[T.SPORTS, 1]] },
  { re: w('combat|baston|fighting|versus'), label: 'combat', tags: [[1743, 0.8], [3993, 0.5]] },
  { re: w('rythme|rhythm|musical'), label: 'rythme', tags: [[1752, 1]] },
  { re: w('simulation|simulateur'), label: 'simulation', tags: [[T.SIMULATION, 1]] },
  { re: w('vie quotidienne|life sim|simulateur de vie'), label: 'simulation de vie', tags: [[T.LIFE_SIM, 1]] },
  { re: w('ferme|farming|agricole|stardew'), label: 'ferme', tags: [[87918, 1], [4520, 0.8]] },
  { re: w('romance|amour|amoureux|dating sim|drague'), label: 'romance', tags: [[T.ROMANCE, 1], [9551, 0.5]] },
  { re: w('idle|incremental|clicker'), label: 'incrémental', tags: [[T.INCREMENTAL, 1], [T.IDLER, 0.7], [T.CLICKER, 0.5]] },
  { re: w('battle royale'), label: 'battle royale', tags: [[T.BATTLE_ROYALE, 1]] },
  { re: w('boucle temporelle|time loop|voyage dans le temps|manipulation du temps'), label: 'temps', tags: [[T.TIME_TRAVEL, 0.7], [T.TIME_MANIP, 0.7]], concepts: [['time_loop', 1]] },

  // --- thèmes
  { re: w('science[- ]fiction|sci[- ]?fi|spatial|espace|space|galaxie|vaisseaux?'), label: 'science-fiction', tags: [[T.SCIFI, 1], [1755, 0.6]] },
  { re: w('cyberpunk'), label: 'cyberpunk', tags: [[4115, 1]] },
  { re: w('post[- ]?apo\\w*|apocalypse'), label: 'post-apocalyptique', tags: [[3835, 1]] },
  { re: w('dark fantasy'), label: 'dark fantasy', tags: [[T.DARK_FANTASY, 1]] },
  { re: w('fantasy|fantastique|heroic fantasy|magie|dragons?'), label: 'fantasy', tags: [[1684, 1], [4057, 0.4]] },
  { re: w('medieval|moyen[- ]age|chevaliers?'), label: 'médiéval', tags: [[4172, 1]] },
  { re: w('historique|histoire reelle|antiquite'), label: 'historique', tags: [[3987, 1]] },
  { re: w('seconde guerre mondiale|ww2|wwii|39[- ]45'), label: 'Seconde Guerre mondiale', tags: [[4150, 1]] },
  { re: w('guerre|militaire'), label: 'guerre', tags: [[1678, 1], [4168, 0.6]] },
  { re: w('zombies?'), label: 'zombies', tags: [[1659, 1]] },
  { re: w('western|far[- ]west|cowboys?'), label: 'western', tags: [[1647, 1]] },
  { re: w('pirates?'), label: 'pirates', tags: [[1681, 1]] },
  { re: w('samoura\\w*|japon\\w* feodal|ninjas?'), label: 'Japon féodal', tags: [[10617, 1], [1688, 0.6]] },
  { re: w('vikings?|nordique'), label: 'vikings', tags: [[11634, 1]] },
  { re: w('mytholog\\w*|dieux'), label: 'mythologie', tags: [[16094, 1]] },
  { re: w('vampires?'), label: 'vampires', tags: [[12686, 1]] },
  { re: w('chats?|cats?'), label: 'chats', tags: [[17894, 1]] },
  { re: w('chiens?|dogs?'), label: 'chiens', tags: [[1637, 1]] },
  { re: w('dinosaures?'), label: 'dinosaures', tags: [[5160, 1]] },
  { re: w('ocean|sous[- ]marin|sous l.eau|underwater|mer'), label: 'sous l’eau', tags: [[9157, 1]] },
  { re: w('robots?|mechas?|ia|intelligence artificielle'), label: 'robots et IA', tags: [[5752, 0.8], [7926, 0.8], [4821, 0.5]] },
  { re: w('dystopi\\w*|totalitaire'), label: 'dystopie', tags: [[5030, 1]] },
  { re: w('heroine|protagoniste feminine|female protagonist'), label: 'héroïne', tags: [[7208, 1]] },
  { re: w('nature|foret|animaux'), label: 'nature', tags: [[30358, 0.8], [9626, 0.6]] },

  // --- style visuel
  { re: w('pixel[- ]?art|pixelise|16[- ]bits?|8[- ]bits?'), label: 'pixel art', tags: [[T.PIXEL, 1]] },
  { re: w('dessine a la main|hand[- ]drawn|aquarelle|crayonne'), label: 'dessiné à la main', tags: [[T.HAND_DRAWN, 1]] },
  { re: w('anime|manga|style japonais'), label: 'style anime', tags: [[T.ANIME, 1]] },
  { re: w('realiste|photorealiste|realistic|graphismes de fou'), label: 'réalisme', tags: [[T.REALISTIC, 1]] },
  { re: w('minimalis\\w*|epure'), label: 'minimaliste', tags: [[T.MINIMALIST, 1]] },
  { re: w('low[- ]?poly|stylise|cel[- ]shading'), label: 'stylisé', tags: [[T.STYLIZED, 1]] },
  { re: w('colore|coloré|colorful|chatoyant'), label: 'coloré', tags: [[T.COLORFUL, 1]] },
  { re: w('retro|old[- ]school|a l.ancienne|vintage|ps1|n64'), label: 'rétro', tags: [[T.RETRO, 1], [T.OLD_SCHOOL, 0.7]] },
  { re: w('premiere personne|vue fps|first[- ]person'), label: 'vue à la première personne', tags: [[T.FIRST_PERSON, 1]] },
  { re: w('2d'), label: '2D', tags: [[T.TWO_D, 1]] },

  // --- modes de jeu
  { re: w('entre amis|avec (?:des|mes|ses|nos) (?:amis|potes|copains)|a plusieurs|en groupe|avec ma (?:copine|femme)|avec mon (?:copain|mari|frere)|en famille'), label: 'à plusieurs', concepts: [['with_friends', 1]], filters: { modes: ['coop', 'multi'] } },
  { re: w('coop\\w*|cooperation|co[- ]op'), label: 'coopération', tags: [[T.COOP, 1]], filters: { modes: ['coop'] } },
  { re: w('canape|ecran partage|split[- ]?screen|en local|sur le meme ecran'), label: 'en local', tags: [[T.LOCAL_COOP, 0.8], [T.SPLIT_SCREEN, 0.8]], filters: { modes: ['local'] } },
  { re: w('multijoueur|multi|en ligne|online|pvp|competitif'), label: 'multijoueur', tags: [[T.MULTI, 1]], filters: { modes: ['multi'] } },
  { re: w('solo|seul|single[- ]?player|tout seul'), label: 'en solo', tags: [[T.SINGLE, 0.5]], filters: { modes: ['solo'] } },
  { re: w('manette|gamepad|controller'), label: 'jouable à la manette', filters: { controller: true }, noNeg: true },
  { re: w('steam deck'), label: 'vérifié Steam Deck', filters: { deckVerified: true }, noNeg: true },

  // --- marché, prix, popularité
  { re: w('independant|indie|inde|petit studio'), label: 'indépendant', tags: [[492, 0.4]], filters: { indie: 'indie' } },
  { re: w('aaa|gros budget|blockbuster|grosse production'), label: 'grosse production', filters: { indie: 'aaa' } },
  { re: w('gratuits?|free[- ]to[- ]play|f2p|sans payer|free'), label: 'gratuit', filters: { freeOnly: true }, noNeg: true },
  { re: w('pas cher|petit prix|bon marche|abordable'), label: 'petit prix', filters: { priceMax: 1000 }, noNeg: true },
  { re: /moins de (\d+) ?(?:euros?|€|eur)/i, label: 'budget', filters: (m) => ({ priceMax: Number(m[1]) * 100 }), noNeg: true },
  { re: w('en promo\\w*|soldes?|reduction|remise'), label: 'en promotion', filters: { onSale: true }, noNeg: true },
  { re: w('meconnu|peu connu|pepites?|cache|caches|sous[- ]estime\\w*|confidentiel|pas connu|dont personne ne parle|underrated|hidden gem'), label: 'méconnu', concepts: [['underrated', 0.8]], filters: { maxReviews: 4000, minReviewPct: 85 }, sort: 'pepite', noNeg: true },
  { re: w('chef[- ]d.oeuvre|chefs[- ]d.oeuvre|incontournable|meilleurs?|culte|acclame|masterpiece'), label: 'acclamé', concepts: [['masterpiece', 0.5]], filters: { minReviewPct: 90, minReviews: 1000 }, sort: 'note', noNeg: true },
  { re: w('bien note|tres bien note|apprecie'), label: 'bien noté', filters: { minReviewPct: 85 }, noNeg: true },
  { re: w('recents?|nouveaux?|nouveautes?|sorti recemment|cette annee'), label: 'récent', filters: { yearMin: YEAR - 1 }, sort: 'recent', noNeg: true },
  { re: w('annees? 80|eighties'), label: 'années 80', filters: { yearMin: 1980, yearMax: 1989 }, noNeg: true },
  { re: w('annees? 90|nineties'), label: 'années 90', filters: { yearMin: 1990, yearMax: 1999 }, noNeg: true },
  { re: w('annees? 2000'), label: 'années 2000', filters: { yearMin: 2000, yearMax: 2009 }, noNeg: true },
  { re: w('a venir|prochaine sortie|pas encore sorti|bientot'), label: 'à venir', filters: { upcomingOnly: true }, noNeg: true },
  { re: w('en francais|vf|traduit|sous[- ]titre\\w* (?:en )?francais'), label: 'en français', filters: { languages: ['french'] }, noNeg: true },
  { re: w('double en francais|voix francaises|doublage francais|vf integrale'), label: 'doublé en français', filters: { frenchAudio: true }, noNeg: true },
  { re: w('game ?pass'), label: 'dans le PC Game Pass', filters: { stores: ['gamepass'] }, noNeg: true },
  { re: w('gog|sans drm'), label: 'sur GOG', filters: { stores: ['gog'] }, noNeg: true },
  { re: w('itch(?:\\.io)?'), label: 'sur itch.io', filters: { stores: ['itch'] }, noNeg: true },
];

/** Jeux de référence absents du PC : leur « ADN » sert de modèle. */
export const CONSOLE_REFERENCES: { re: RegExp; name: string; tags: [number, number][]; concepts?: [string, number][] }[] = [
  { re: w('zelda|botw|breath of the wild|tears of the kingdom|totk'), name: 'The Legend of Zelda: Breath of the Wild', tags: [[T.OPEN_WORLD, 1.2], [T.EXPLORATION, 1], [4106, 0.8], [1684, 0.7], [T.PHYSICS, 0.35], [T.PUZZLE, 0.25], [T.CRAFTING, 0.3], [T.ATMOSPHERIC, 0.5], [T.SINGLE, 0.4], [T.BEAUTIFUL, 0.4]], concepts: [['exploration_freedom', 1.2], ['secrets', 0.4]] },
  { re: w('super mario|mario odyssey|mario 64|mario galaxy'), name: 'Super Mario', tags: [[5395, 1], [T.PLATFORMER, 0.8], [T.COLORFUL, 0.7], [T.FAMILY, 0.6], [5652, 0.6]] },
  { re: w('mario kart'), name: 'Mario Kart', tags: [[4102, 1], [T.RACING, 0.8], [T.PARTY_GAME, 0.6], [T.LOCAL_MULTI, 0.6], [T.COLORFUL, 0.5]] },
  { re: w('pokemon'), name: 'Pokémon', tags: [[916648, 1], [4325, 0.7], [4434, 0.6], [T.CUTE, 0.6], [T.ADVENTURE, 0.4]] },
  { re: w('animal crossing'), name: 'Animal Crossing', tags: [[T.LIFE_SIM, 1], [T.COZY, 1], [T.RELAXING, 0.8], [T.CUTE, 0.7], [T.WHOLESOME, 0.7], [889937, 0.5]], concepts: [['cozy', 1]] },
  { re: w('smash bros'), name: 'Super Smash Bros.', tags: [[4736, 1], [1743, 0.8], [T.PARTY_GAME, 0.7], [T.LOCAL_MULTI, 0.7]] },
  { re: w('metroid'), name: 'Metroid', tags: [[T.METROIDVANIA, 1], [T.SCIFI, 0.6], [T.EXPLORATION, 0.6], [T.ATMOSPHERIC, 0.5]] },
  { re: w('bloodborne'), name: 'Bloodborne', tags: [[T.SOULSLIKE, 1], [T.LOVECRAFT, 0.9], [T.GOTHIC, 0.8], [T.DARK, 0.7], [T.DIFFICULT, 0.7], [4231, 0.5]], concepts: [['brutal', 0.8]] },
  { re: w('xenoblade'), name: 'Xenoblade Chronicles', tags: [[4434, 1], [T.OPEN_WORLD, 0.8], [T.LORE, 0.7], [T.SCIFI, 0.5], [T.STORY_RICH, 0.6]] },
  { re: w('splatoon'), name: 'Splatoon', tags: [[1774, 1], [T.COLORFUL, 0.8], [T.PVP, 0.6], [5711, 0.6], [T.FAST, 0.4]] },
  { re: w('kirby'), name: 'Kirby', tags: [[T.PLATFORMER, 1], [T.CUTE, 0.9], [T.FAMILY, 0.7], [T.COLORFUL, 0.7]] },
  { re: w('fire emblem'), name: 'Fire Emblem', tags: [[21725, 1], [14139, 0.8], [4434, 0.6], [T.STORY_RICH, 0.5], [T.ANIME, 0.4]] },
  { re: w('shadow of the colossus|ico'), name: 'Shadow of the Colossus', tags: [[T.EPIC, 1], [T.ATMOSPHERIC, 0.9], [11095, 0.7], [T.EMOTIONAL, 0.6], [T.EXPLORATION, 0.6]], concepts: [['bittersweet', 0.6]] },
  { re: w('p\\.?t\\.?|silent hills'), name: 'P.T.', tags: [[T.PSY_HORROR, 1], [T.FIRST_PERSON, 0.7], [T.JUMP_SCARE, 0.6], [T.SHORT, 0.4]], concepts: [['unsettling', 1], ['mind_bending', 0.6]] },
  { re: w('minecraft'), name: 'Minecraft', tags: [[T.SANDBOX, 1], [T.CRAFTING, 0.9], [T.SURVIVAL, 0.7], [1732, 0.8], [T.BUILDING, 0.8], [T.OPEN_WORLD, 0.6], [T.PROCGEN, 0.6]], concepts: [['hundreds_hours', 0.8], ['exploration_freedom', 0.7]] },
  { re: w('fortnite'), name: 'Fortnite', tags: [[T.BATTLE_ROYALE, 1], [T.COLORFUL, 0.5], [T.BUILDING, 0.4], [T.PVP, 0.6]] },
  { re: w('valorant'), name: 'Valorant', tags: [[T.FPS, 1], [620519, 0.8], [T.COMPETITIVE, 0.8], [5711, 0.7], [1708, 0.6]] },
  { re: w('league of legends|lol|moba'), name: 'League of Legends', tags: [[1718, 1], [T.COMPETITIVE, 0.6], [5711, 0.6]] },
  { re: w('genshin(?: impact)?'), name: 'Genshin Impact', tags: [[T.OPEN_WORLD, 1], [T.ANIME, 0.8], [4231, 0.7], [1684, 0.6], [T.EXPLORATION, 0.6]] },
  { re: w('tetris'), name: 'Tetris', tags: [[37376, 1], [T.PUZZLE, 0.7], [T.ADDICTIVE, 0.6]] },
];

/** Mots indiquant une négation quand ils précèdent une expression. */
export const NEGATION = /(?:sans|pas d[e']|pas trop d[e']|pas de|aucune?|evite[rz]?|ni|surtout pas|zero|non)\s*$/i;

/** Expressions introduisant un jeu de référence. */
export const REFERENCE_INTRO = /(?:comme|similaires? a|semblables? a|proches? de|dans le (?:style|genre|meme esprit) d[eu']|facon|a la|type|style|genre|du meme genre que|qui ressemblent? a|qui rappellent?|inspires? de|like|similar to)\s+(.+?)(?=\s+(?:mais|avec|et|ou|en|sans|pour|qui|,|\.|$)|$)/i;
