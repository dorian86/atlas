// Taxonomie d’Atlas : chaque tag Steam est rangé dans une « dimension »
// (genre, ambiance, narration…). Les dimensions pèsent différemment dans le calcul
// des ressemblances et servent à expliquer les recommandations.

export type DimensionKey =
  | 'genre'
  | 'ambiance'
  | 'emotion'
  | 'narration'
  | 'theme'
  | 'mecanique'
  | 'visuel'
  | 'mode'
  | 'difficulte'
  | 'rejouabilite'
  | 'meta'
  | 'adulte';

export const DIMENSIONS: Record<DimensionKey, { label: string; weight: number; reason: string }> = {
  genre: { label: 'Genre', weight: 1.0, reason: 'même genre' },
  ambiance: { label: 'Ambiance', weight: 1.25, reason: 'ambiance proche' },
  emotion: { label: 'Émotions', weight: 1.25, reason: 'émotions similaires' },
  narration: { label: 'Narration', weight: 1.25, reason: 'narration comparable' },
  theme: { label: 'Thématiques', weight: 0.9, reason: 'thèmes communs' },
  mecanique: { label: 'Mécaniques', weight: 1.0, reason: 'mécaniques de jeu proches' },
  visuel: { label: 'Style visuel', weight: 0.55, reason: 'style visuel voisin' },
  mode: { label: 'Modes de jeu', weight: 0.45, reason: 'même façon de jouer' },
  difficulte: { label: 'Difficulté', weight: 0.6, reason: 'difficulté comparable' },
  rejouabilite: { label: 'Durée & rejouabilité', weight: 0.7, reason: 'même rapport au temps de jeu' },
  meta: { label: 'Divers', weight: 0.12, reason: '' },
  adulte: { label: 'Contenu', weight: 0.15, reason: '' },
};

const ids = (s: string) => s.split(/[\s,]+/).filter(Boolean).map(Number);

const MAP: Record<DimensionKey, number[]> = {
  genre: ids(`9 19 21 122 128 597 599 699 701 1036 1621 1625 1628 1644 1645 1646 1662 1663 1664 1665 1666 1667 1670 1674 1676
    1698 1716 1718 1720 1721 1723 1730 1738 1741 1743 1746 1752 1753 1754 1770 1773 1774 3799 3810 3813 3814 3877 3954 3955 3959
    3978 4102 4106 4158 4184 4231 4255 4328 4364 4434 4474 4486 4637 4684 4736 4758 4777 4852 4885 5300 5379 5395 5537 5547 5727
    5900 5914 6506 6621 6835 7038 7178 7309 7328 8666 9204 9271 9551 10235 10437 10695 11014 12190 12472 13070 14139 15045 15564
    15868 16598 17305 17337 17927 19568 21725 22955 24003 26921 28444 29482 31275 31579 33572 35079 37376 37799 42804 47827 49213
    56690 87918 91114 158638 176981 198631 220585 252854 323922 324176 353880 363767 379975 454187 560542 615955 620519 723991
    745697 769306 791774 847164 916648 1023537 1084988 1091588 1100686 1100687 1100688 1100689 1199779 1220528 1254546 1254552
    1320952 96359 129761 198913 123332 92092 7622 16250 1616`),
  ambiance: ids(`1654 1710 1714 3934 3952 3965 4166 4342 4726 5411 6052 7432 97376 552282 14720 1756 13782 1734 30358 9803 21006 9157`),
  emotion: ids(`5608 4136 1719 5923 19995 4064 42089 1651 4878 10397 4947 5186`),
  narration: ids(`1742 3854 6426 6971 6869 7250 7702 9592 42152 15172 15277 5716 5613 8369 5372 3796 15954 7208 11333 4242`),
  theme: ids(`1637 1638 1647 1659 1671 1673 1678 1680 1681 1684 1688 1755 1776 1777 3835 3942 3987 4046 4057 4115 4137 4150 4168 4172
    4291 4295 4376 4535 4598 4604 4821 4845 4994 5030 5160 5179 5382 5673 5752 5794 6041 6054 6214 6378 6691 6702 6910 6915 6948
    7743 7918 7926 9541 9564 9626 10383 10617 10679 10808 11634 12686 13276 16094 17015 17894 19780 20486 25959 30927 44868 46348
    52406 760247 97070 102530 507423 180368 1352486 3920 4520 22602 23491 889937 1239876 150626 61357 189941 337964 117648 7948`),
  mecanique: ids(`1643 1702 1708 1677 1687 1759 3968 3993 4036 4161 4155 4202 4236 4325 4559 4608 4695 4747 5125 5154 5363 5390 5765 5796
    5981 6129 6276 6310 6625 7107 7332 7423 7556 7569 8093 8122 8253 8945 11095 11104 13382 14906 16689 32322 255534 5652 1717 5502
    5432 42329 13577 4835`),
  visuel: ids(`3871 4191 4975 3964 6815 4085 4195 4562 4094 4175 4252 4305 1732 4400 4004 3916 4145 18594 1751 5851 4791 3839 1697 3798`),
  mode: ids(`4182 1685 3841 3843 3859 1775 6730 4508 4840 7368 10816 5711 3878 17770 5055 7108 856791`),
  difficulte: ids(`4026 1733 5350 4162 12057`),
  rejouabilite: ids(`4234 4711 4190`),
  meta: ids(`113 492 493 1693 5230 5708 5941 5348 1669 7481 21978 8075 11123 25085 27758 776177 5407 84 87 784 809 872 1027 1445 8013
    13906 603297`),
  adulte: ids(`6650 9130 12095 40500 4345 4667 5228`),
};

export const TAG_DIMENSION = new Map<number, DimensionKey>();
for (const [dim, list] of Object.entries(MAP) as [DimensionKey, number[]][]) {
  for (const id of list) if (!TAG_DIMENSION.has(id)) TAG_DIMENSION.set(id, dim);
}
export function dimensionOf(tagId: number): DimensionKey {
  return TAG_DIMENSION.get(tagId) ?? 'meta';
}

/** Traductions plus naturelles que celles de Steam. */
export const TAG_LABEL_FR: Record<number, string> = {
  1733: 'Sans pitié',
  1693: 'Classique',
  1734: 'Rythme effréné',
  7108: 'Jeu en groupe',
  7178: 'Party game',
  4026: 'Difficile',
  1756: 'Superbe bande-son',
  4166: 'Atmosphérique',
  5608: 'Émouvant',
  4342: 'Sombre',
  3799: 'Visual novel',
  1742: 'Riche en histoire',
  1654: 'Relaxant',
  97376: 'Cosy',
  552282: 'Bienveillant',
  1638: 'Chien',
  7918: 'Nains',
  102530: 'Elfes',
  30927: 'Renards',
  9130: 'Hentai',
  5228: 'Sang',
  40500: 'Thèmes sexuels',
  42329: 'Programmation',
  4162: 'Enfants',
  7481: 'Manette',
  92092: 'Jets',
  129761: 'Quad',
  4202: 'Commerce',
  3878: 'Compétitif',
  5411: 'Magnifique',
  6426: 'Choix déterminants',
  4486: 'Aventure dont vous êtes le héros',
  6971: 'Fins multiples',
  4234: 'Court',
  4190: 'Addictif',
  4711: 'Rejouable',
  13782: 'Expérimental',
  5186: 'Psychologique',
  4085: 'Anime',
  3934: 'Immersif',
  42804: 'Roguelike d’action',
  1091588: 'Roguelike deckbuilder',
  29482: 'Souls-like',
};

/** Tags « adultes » : masqués par défaut. */
export const ADULT_TAGS = new Set([6650, 9130, 12095, 40500]);
/** Content descriptors Steam : 3 = contenu sexuel réservé aux adultes, 4 = nudité/sexe fréquents. */
export const ADULT_DESCRIPTORS = new Set([3, 4]);
/**
 * Contenu pour adultes ? Les descripteurs officiels priment ; les tags communautaires
 * (parfois votés par plaisanterie) ne comptent que s'ils dominent la fiche.
 */
export function isAdultContent(descriptors: number[], tags: { id: number; w: number }[]): boolean {
  if (descriptors.some((d) => ADULT_DESCRIPTORS.has(d))) return true;
  const top = tags[0]?.w ?? 0;
  const strong = tags.slice(0, 5).filter((t) => ADULT_TAGS.has(t.id) && t.w >= top * 0.6);
  if (strong.some((t) => t.id === 9130)) return true;
  if (descriptors.length) return false;
  return strong.length > 0;
}
/** Tags qui désignent un logiciel et non un jeu. */
export const SOFTWARE_TAGS = new Set([84, 87, 784, 809, 872, 1027, 1445, 8013, 5407, 603297, 776177]);

// Tags clés utilisés par les collections et le moteur
export const T = {
  STRATEGY: 9, ACTION: 19, ADVENTURE: 21, F2P: 113, RPG: 122, MMO: 128, INDIE: 492, EARLY_ACCESS: 493, CASUAL: 597,
  SIMULATION: 599, RACING: 699, SPORTS: 701, PLATFORMER: 1625, METROIDVANIA: 1628, BUILDING: 1643, RELAXING: 1654,
  SURVIVAL: 1662, FPS: 1663, PUZZLE: 1664, CARD: 1666, HORROR: 1667, COOP: 1685, STEALTH: 1687, CLASSIC: 1693,
  OPEN_WORLD: 1695, THIRD_PERSON: 1697, POINT_CLICK: 1698, CRAFTING: 1702, SURREAL: 1710, PSYCHEDELIC: 1714,
  ROGUELIKE: 1716, COMEDY: 1719, PSY_HORROR: 1721, UNFORGIVING: 1733, FAST: 1734, STORY_RICH: 1742, GREAT_OST: 1756,
  PERMADEATH: 1759, VISUAL_NOVEL: 3799, SANDBOX: 3810, EXPLORATION: 3834, FIRST_PERSON: 3839, LOCAL_COOP: 3841,
  ONLINE_COOP: 3843, LORE: 3854, MULTI: 3859, TWO_D: 3871, OLD_SCHOOL: 3916, IMMERSIVE: 3934, SCIFI: 3942,
  ROGUELITE: 3959, PIXEL: 3964, PHYSICS: 3968, SURVIVAL_HORROR: 3978, RETRO: 4004, DIFFICULT: 4026, THRILLER: 4064,
  ANIME: 4085, MINIMALIST: 4094, FUNNY: 4136, CINEMATIC: 4145, ATMOSPHERIC: 4166, REALISTIC: 4175, SINGLE: 4182,
  ADDICTIVE: 4190, SHORT: 4234, EPISODIC: 4242, STYLIZED: 4252, COLORFUL: 4305, CITY_BUILDER: 4328, DARK: 4342,
  ABSTRACT: 4400, CYOA: 4486, COOP_CAMPAIGN: 4508, DARK_FANTASY: 4604, REPLAY: 4711, CUTE: 4726, ROMANCE: 4947,
  PROCGEN: 5125, PSYCHOLOGICAL: 5186, FAMILY: 5350, BEAUTIFUL: 5411, EMOTIONAL: 5608, DETECTIVE: 5613, MYSTERY: 5716,
  WALKING_SIM: 5900, DARK_HUMOR: 5923, LOGIC: 6129, CHOICES: 6426, TIME_MANIP: 6625, HAND_DRAWN: 6815, NONLINEAR: 6869,
  MULTIPLE_ENDINGS: 6971, PARTY_GAME: 7178, BASE_BUILDING: 7332, LOCAL_MULTI: 7368, LOVECRAFT: 7432, CONTROLLER: 7481,
  NARRATIVE: 7702, INVESTIGATION: 8369, RESOURCE_MGMT: 8945, IMMERSIVE_SIM: 9204, DYNAMIC_NARRATION: 9592,
  LIFE_SIM: 10235, TIME_TRAVEL: 10679, SUPERNATURAL: 10808, SPLIT_SCREEN: 10816, INTERACTIVE_FICTION: 11014,
  MANAGEMENT: 12472, EXPERIMENTAL: 13782, PHILOSOPHICAL: 15277, SOULSLIKE: 29482, TEXT_BASED: 31275,
  DECKBUILDING: 32322, JUMP_SCARE: 42089, DIALOGUE: 42152, ACTION_ROGUELIKE: 42804, COZY: 97376, BATTLE_ROYALE: 176981,
  COLONY_SIM: 220585, AUTOMATION: 255534, WHOLESOME: 552282, INCREMENTAL: 560542, IDLER: 615955, SOCIAL_DEDUCTION: 745697,
  ROGUELIKE_DECK: 1091588, OWSC: 1100689, CLICKER: 379975, GRAND_STRATEGY: 4364, FOURX: 1670, PVP: 1775, COMPETITIVE: 3878,
  NOSTALGIA: 14720, EPIC: 3965, NOIR: 6052, GOTHIC: 3952, VR: 21978, SOFTWARE: 8013,
};
