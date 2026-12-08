# Atlas

**Le moteur de découverte de jeux vidéo PC.** Atlas ne lance pas vos jeux : il vous aide à trouver ceux que vous ne connaissez pas encore et qui vous plairont.

![Recherche magique d'Atlas](docs/screenshots/recherche.jpg)

## Installer Atlas

1. Téléchargez **`Atlas-Setup-x.y.z.exe`** depuis la [dernière version](https://github.com/dorian86/atlas/releases/latest).
2. Lancez-le. Windows peut afficher « Windows a protégé votre ordinateur », car le programme n'est pas signé : cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**.
3. Choisissez le dossier d'installation. Aucun droit administrateur n'est demandé.

Au premier lancement, Atlas télécharge le catalogue (≈ 200 000 jeux) et un petit modèle de langage (≈ 120 Mo). Les recommandations s'affinent ensuite en arrière-plan pendant quelques heures.

**Configuration** : Windows 10 ou 11 64 bits, environ 2 Go d'espace libre (plus le cache d'images, réglable). Sur un PC modeste, désactivez **Atlas+** (l'interface animée) dans la barre latérale.

### Mises à jour automatiques

Vous n'avez rien à faire. Atlas vérifie les nouvelles versions au démarrage puis toutes les 3 heures, et les télécharge en arrière-plan. Quand une version est prête, un bouton « Atlas x.y.z est prêt » apparaît dans la barre latérale : un clic redémarre Atlas sur la nouvelle version. Sinon, elle s'installe toute seule quand vous quittez Atlas. Vos favoris, notes et listes sont conservés.

L'état des mises à jour est visible dans **Réglages → Version et mises à jour**.

### Où sont mes données ?

Dans le dossier `AtlasData`, à côté du dossier d'installation (par défaut `%LOCALAPPDATA%\Programs\AtlasData`). Il contient le catalogue, le modèle de langage, le cache d'images et vos listes. Pour le placer ailleurs, créez `atlas.config.json` à côté de `Atlas.exe` avec `{ "dataDir": "D:\MesDonnees\Atlas" }`.

## Ce que fait Atlas

| Fonction | Où |
|---|---|
| Recherche en langage naturel (« un jeu d'horreur psychologique avec une histoire forte », « comme Hades mais en coop ») | Recherche magique, ou Ctrl + K partout |
| Jeux similaires à un ou plusieurs jeux, avec raisons et score de parenté | Jeux similaires, fiche jeu |
| Catalogue filtrable : genres, ambiances, mécaniques, durée, prix, notes, langues et doublage FR, modes, boutiques, Steam Deck… | Explorer |
| Collections dynamiques (pépites, émotionnellement marquants, courts mais mémorables…) | Collections |
| Fiche immersive : médias, ADN du jeu, configuration, langues, « Où jouer ? » (boutiques, abonnements, démo, promos) | Fiche jeu |
| Profil de goûts, favoris, notes, listes, jeux masqués, historique, import Steam / Epic / GOG | Ma ludothèque |
| Lien avec [Arcadia](https://github.com/dorian86/arcadia) (lanceur de jeux) : temps de jeu réel, sessions récentes, favoris, statuts et notes, suivis automatiquement | Mon ADN de joueur, Réglages |
| Liste de souhaits Steam importée dans « À découvrir » (compte du PC reconnu tout seul), relue chaque jour | Mon ADN de joueur |
| « Ça tourne sur mon PC ? » : verdict par fiche, filtre dans Explorer, option pour masquer les jeux trop exigeants | Fiche jeu, Explorer, Réglages |
| Alertes promos et sorties des jeux « À découvrir » (notifications Windows, Atlas discret dans la zone de notification) | Mes listes, Réglages |
| Modes ludiques : Ce soir, Swipe, Roulette, À l'aveugle, Constellation, Radar à pépites, Radar des sorties | Jouer à découvrir |
| Atlas+ : interface animée (ciel étoilé vivant, cartes en relief, reflets, lumières), désactivable pour les PC modestes | Interrupteur « Atlas+ » de la barre latérale, Réglages |

## Sources de données

Steam (catalogue complet, tags, avis), GOG, Xbox / PC Game Pass et Microsoft Store, Epic (jeux gratuits), itch.io, Wikidata (identifiants Ubisoft, EA, Battle.net, Humble, sites officiels), SteamSpy (temps de jeu), CheapShark (promotions). Les doublons entre boutiques sont fusionnés automatiquement. HowLongToBeat est uniquement proposé en lien.

**Aucune clé d'API, aucun compte, aucun abonnement.** Toute l'analyse (compréhension des descriptions, extraction des concepts dans les avis, recommandations) tourne sur votre PC avec un petit modèle multilingue local (`multilingual-e5-small`). Aucune donnée personnelle n'est envoyée.

Le catalogue se met à jour tout seul en arrière-plan (incrémental toutes les 6 h tant qu'Atlas est ouvert). L'état est visible en bas de la barre latérale et dans Réglages, où l'on peut aussi le mettre en pause.

## Développement

Prérequis : Node.js 22 ou plus récent.

```powershell
npm install
```

```powershell
npm run dev
```

```powershell
npm run typecheck
```

```powershell
npm run dist
```

`npm run dist` produit l'installateur dans `dist\`. Les données de développement vont dans `.data-dev\`.

### Publier une nouvelle version

Il faut [GitHub CLI](https://cli.github.com/) connecté (`gh auth login`) et un dépôt Git propre (tout est commité).

```powershell
npm run release
```

Le script augmente le numéro de version (`npm run release -- minor` ou `npm run release -- 2.0.0` pour choisir), vérifie les types, construit l'installateur, crée le commit et le tag `vX.Y.Z`, envoie le tout sur GitHub et publie la Release avec `Atlas-Setup-X.Y.Z.exe`, son `.blockmap` et `latest.yml`. Les notes de version reprennent les messages de commit depuis la version précédente (ou `--notes "…"`, `--notes-file notes.md`). Enfin, il installe la nouvelle version sur ce PC. Les Atlas de vos amis la récupèrent tout seuls.

Outils internes (dossier `scripts`) :

- `engine-cli.mjs` : interroge le moteur sans interface (`node scripts/engine-cli.mjs search '{"text":"…"}'`).
- `q.cjs` / `db-exec.cjs` : requêtes SQL sur le catalogue de développement.
- `ui-shot.mjs` : capture d'écran de l'interface en développement (protocole de débogage).
- `make-icon.cjs` : régénère l'icône (`npx electron scripts/make-icon.cjs`).

L'architecture est décrite dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
