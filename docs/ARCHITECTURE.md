# Architecture d’Atlas

## Vue d'ensemble

```
Electron (processus principal, src/main/main.ts)
├── engineWorker  (src/main/engine)   index en mémoire + moteur de recommandation, appelé par RPC
├── indexWorker   (src/main/engine)   reconstruit l'index et sa copie sur disque, puis s'arrête
├── syncWorker    (src/main/sync)     synchronisation des sources, fusion, embeddings, lecture des avis
├── protocole limg://                  cache disque des images (liste blanche d'hôtes)
└── fenêtre React (src/renderer)       interface, via le pont « lanterne.call » du preload (nom interne hérité)
```

Le moteur et la synchronisation tournent dans des *worker threads* : l'interface ne se bloque jamais, même pendant une synchronisation complète.

## Données

Deux bases SQLite séparées (better-sqlite3, mode WAL) dans le dossier de données :

- `catalogue.db` : jeux (≈ 205 000), tags, embeddings int8 (table `emb`), concepts extraits des avis, détails mis en cache, méta-données de synchronisation. Entièrement reconstructible.
- `utilisateur.db` : favoris, notes, listes, historique, réglages. Sauvegardée chaque jour dans `backups/`.

Le dossier est résolu par `src/main/paths.ts` : variable `ATLAS_DATA_DIR` (ou l'ancien `LANTERNE_DATA_DIR`), puis `atlas.config.json` (ou `lanterne.config.json`) à côté de l'exécutable, puis `..\AtlasData` à côté du dossier d'installation. Un ancien dossier `..\LanterneData` est renommé automatiquement.

## Synchronisation (syncWorker)

Ordre d'un cycle : tags Steam → catalogue Steam (complet ou incrémental) → migrations (normalisation des titres, contenu adulte) → Game Pass / Microsoft Store → GOG → Wikidata → itch.io → fusion des doublons → SteamSpy (en parallèle) → embeddings.

- **Dédoublonnage** : titres normalisés (`normalizeTitle`, version 2), préférence pour la fiche Steam, titre anglais alternatif pour le Game Pass ; `mergeDuplicates` replie les fiches d'autres boutiques dans la fiche Steam correspondante.
- **Contenu adulte** : `isAdultContent` (descripteurs officiels d'abord, tags dominants sinon).
- **Dates imprécises** : la précision annoncée par Steam (« 2027 », « T1 2027 ») est conservée dans `release_text` ; les dates aberrantes sont ignorées.
- **Lecture des avis** : boucle d'enrichissement lente et polie (≈ 1 jeu / 3 s), prioritaire pour les fiches ouvertes par l'utilisateur ; `conceptExtract.ts` en tire des concepts (« installe un malaise durable », « redoutablement addictif »…).
- **Robustesse** : chaque source est isolée (une panne n'arrête pas les autres), reprises sur curseur, nouvelles tentatives espacées (SteamSpy).

## Moteur (engineWorker)

`index.ts` charge le catalogue en flux dans des tableaux typés (format CSR pour les tags, ≈ 280 Mo pour 194 000 jeux). `engine.ts` combine :

- **Similarité de tags** : cosinus pondéré (poids relatif × IDF × poids de dimension), avec un plancher de norme pour ne pas surévaluer les fiches pauvres en tags ;
- **Similarité sémantique** : embeddings `multilingual-e5-small` quantifiés en int8 ;
- **Concepts** issus des avis ;
- **Qualité et notoriété** : note bayésienne, a priori de notoriété modulé par le curseur « audace » ;
- **Diversité** : pénalité de série (`sameSeries`), plafond par studio et par racine de titre.

La recherche en langage naturel (`lexicon.ts`) reconnaît ambiances, émotions, mécaniques, durées, prix, références à d'autres jeux (« comme Zelda »), négations (« sans combat »), puis complète par la similarité sémantique de la requête.

**Démarrage rapide (copie de l'index)** : construire l'index depuis SQLite prend 4 à 6 s. Atlas en garde donc une copie binaire, `index-moteur.bin` (≈ 180 Mo), dans le dossier de données (`saveSnapshot` / `fromSnapshot` dans `index.ts`). Au lancement et au réveil, le moteur relit cette copie en ≈ 0,5 s ; les tableaux typés pointent directement dans le fichier lu. La copie date de la session précédente : 20 s plus tard, puis après chaque synchronisation, `indexWorker.ts` reconstruit l'index depuis le catalogue **sur un fil à part** et réécrit la copie, que le moteur relit ensuite. Le moteur reste donc disponible pendant les reconstructions (avant, il se figeait plusieurs secondes à chaque synchronisation). Si la copie manque, est illisible ou correspond à un autre réglage « contenu adulte », le moteur reconstruit depuis le catalogue, comme avant. **Si l'on ajoute un champ à `CatalogIndex` ou que l'on change son calcul, il faut l'ajouter à `SNAP_ARRAYS` (ou aux méta-données) et augmenter `SNAP_VERSION`.** Les chiffres de la barre latérale (nombre de jeux…) sont eux aussi gardés d'une session à l'autre (`counts_cache` dans `meta`) : « Connexion au catalogue… » ne dure plus le temps d'un comptage complet. Enfin, le module de mise à jour (`electron-updater`, lourd) n'est chargé que 5 s après l'ouverture.

**Performance** : les réponses du moteur sont mises en cache (LRU de 80 entrées, vidé à chaque rechargement du catalogue ou des données utilisateur) et les pages d'accueil sont pré-calculées en arrière-plan quand l'utilisateur ne sollicite pas le moteur. Les fiches de jeu sont préchargées au survol des cartes. Le calcul des embeddings ralentit (lots de 8, pauses) tant que la fenêtre est utilisée, et reprend à pleine vitesse quand l'utilisateur est inactif.

Chaque résultat porte ses raisons (« Même genre : … », « Parce que vous aimez Terraria ») : aucune recommandation n'est opaque.

## Lien avec Arcadia

`src/main/user/arcadia.ts` lit en lecture seule `%APPDATA%\Arcadia\library.json` (le lanceur de l'utilisateur) : temps de jeu, sessions des 30 derniers jours, dernière partie, favoris, statut (à faire, en cours, terminé, abandonné) et note. Le processus principal relit le fichier dès que sa date change (contrôle chaque minute). Les jeux sont rapprochés par identifiant Steam, sinon par titre normalisé ; les jeux émulés sont ignorés.

Ces signaux sont rangés dans des colonnes à part (`arc_fav`, `arc_status`, `arc_rating`, `recent_min`, `last_played`) pour ne jamais écraser les choix faits dans Atlas. Dans `profileWeights`, ils s'ajoutent à vos choix : temps de jeu comparé à la médiane SteamSpy, bonus aux jeux joués récemment, pénalité aux jeux abandonnés ou lancés puis délaissés. « Ce soir » privilégie les jeux « à faire » et « en cours » et écarte les jeux terminés ou abandonnés.

## Avis prioritaires

La lecture des avis Steam (≈ 1 jeu / 3 s) commence par les jeux qui comptent pour vous : le moteur (`enrichTargets`) dresse la liste des jeux de votre profil puis des ~3 000 meilleurs candidats à vous être recommandés, et le processus principal l'envoie au syncWorker (`profileQueue`) au démarrage, après chaque changement de vos préférences et toutes les 3 h. Les fiches que vous ouvrez restent prioritaires sur tout le reste.

## « Ça tourne sur mon PC ? »

- `src/main/user/hardware.ts` lit le matériel (pilotes graphiques dans le registre, CIM pour le processeur, mémoire de Node) à chaque démarrage ; le résultat est gardé dans les réglages (`hardware`).
- `src/shared/compat.ts` lit la configuration minimale et recommandée d'une fiche Steam (`pc_requirements`) et en tire des scores : tables de performance **estimées** des cartes graphiques (GTX 1060 = 100) et règles par génération pour les processeurs, RAM et mémoire vidéo. Quand une fiche cite plusieurs cartes au choix, la moins puissante fait foi. Un composant non identifié n'est pas évalué.
- La synthèse est rangée dans `games.req` (colonnes `req`, `req_at`) : écrite à l'ouverture d'une fiche et par la lecture des avis (une requête `appdetails` de plus par jeu, seule la synthèse est gardée).
- Le moteur calcule un niveau par jeu (`compat` : 0 inconnu, 1 trop exigeant, 2 minimum, 3 recommandée) ; le filtre `fitsPc` (Explorer) et le réglage « masquer partout » n'écartent que les jeux connus comme trop exigeants.

## Liste de souhaits et alertes

- **Liste de souhaits Steam** : `IWishlistService/GetWishlist` (public, sans clé). Le compte est celui de `config/loginusers.vdf` (aucun mot de passe lu) ou le profil indiqué. Les jeux sont ajoutés à « À découvrir » une seule fois (`wishlistSeen`), puis la liste est relue chaque jour.
- **Alertes** (`src/main/user/alerts.ts`) : toutes les 4 h, les jeux « À découvrir » non possédés sont relus sur Steam par le syncWorker (`checkItems`, qui met aussi le catalogue à jour). Une promo (remise ≥ seuil, plus forte que la précédente) ou une sortie (« à venir » → disponible) crée une alerte (tables `watch` et `alerts` de la base utilisateur) et une notification Windows ; au-delà de 3, une seule notification résume.
- **Arrière-plan** : fenêtre fermée, Atlas reste dans la zone de notification (`keepInTray`). Après 5 minutes sans fenêtre, le moteur et son index sont libérés (~350 Mo) puis rechargés à la première demande ; la synchronisation et la lecture des avis continuent. Option « lancer à l'ouverture de Windows » (`--hidden` : pas de fenêtre ni de moteur au démarrage).

## Interface (src/renderer)

React 19 + Vite, animations `motion`, icônes `lucide-react`, graphe `d3-force` (Constellation), vidéo HLS (`hls.js`). Polices Fraunces et Manrope embarquées. Les descriptions HTML des boutiques passent par `sanitize.ts` (liste blanche, liens ouverts dans le navigateur).

### Atlas+ (interface animée)

L'interface classique est la version légère. **Atlas+** s'y ajoute avec la classe `html.atlas-plus` (`src/renderer/styles/plus.css`) et quelques composants de `src/renderer/plus/` montés seulement dans ce mode :

- **Ciel** (`Cosmos.tsx`, `cosmos.worker.ts`) : nébuleuses teintées par l'image d'ambiance, étoiles sur trois profondeurs (parallaxe souris et défilement), scintillement, étoiles filantes. Dessiné par un *worker* sur un `OffscreenCanvas` : les images vont directement au compositeur, sans recalcul de la page. Cadence adaptative : 12 images/s au repos, 40 quand quelque chose bouge, arrêt quand la fenêtre est cachée, une image fixe si « Réduire les animations » est actif.
- **Effets du pointeur** (`effects.ts`, délégation unique sur la fenêtre, une mise à jour par image) : cartes inclinées en 3D avec reflet et liseré holographique, bords des panneaux qui s'allument sous le curseur, parallaxe des grandes images, lueur qui suit la souris, gerbe d'étincelles à l'ajout d'un favori, d'une note ou d'un jeu à découvrir.
- **Formes premium** : la barre latérale devient un panneau de verre flottant (pseudo-élément `.sidebar::before`, fond classique effacé par la variable animable `--sb-a`), la barre du haut une capsule flottante, les grandes images des scènes aux coins arrondis (`clip-path`), les cartes, boutons et puces sont soulevés (`translate` à `--lift`) avec une ombre portée.
- **Métamorphose** (`plus.ts`, section « métamorphose » de `plus.css`) : pendant la bascule, `html.plus-morph` active transitions et animations, et `choreograph()` pose sur chaque élément visible un retard `--d`. À l'aller (≈ 4 s) : le ciel apparaît en hyper-espace depuis l'interrupteur, la barre latérale se détache, les entrées du menu ondulent, la capsule du haut se forme, puis une onde de lumière (`.plus-front`, 1 px/ms) gagne le contenu et chaque élément décolle quand elle l'atteint ; le nom « Atlas+ » apparaît à la fin. Le retour (≈ 1,6 s) repose tout dans l'ordre inverse ; le ciel reste monté le temps de s'éteindre (`usePlusLeaving`). Les animations d'arrivée des pages reçoivent un retard négatif pendant la bascule pour ne pas rejouer.
- **Par défaut** : actif si la carte graphique détectée atteint le niveau d'une GTX 1060 (score 90), sinon classique ; le choix de l'utilisateur est gardé dans `atlasPlus`.
- **Règle de performance** : aucune animation CSS infinie sur une propriété qui oblige à repeindre (dégradés, SVG, filtres). Sur une page de 18 000 éléments, chacune coûtait un rendu complet par image. Les seules animations permanentes sont composées par le GPU (opacité, transformations).

## Sécurité et confidentialité

- `contextIsolation`, pas de `nodeIntegration` ; le preload n'expose que `call` et une liste fermée d'événements.
- Images servies par `limg://` avec liste blanche d'hôtes ; liens externes ouverts dans le navigateur système.
- Aucune clé d'API ni compte requis ; aucune donnée personnelle envoyée.
- Le port de débogage n'existe qu'en développement (`scripts/dev.mjs`).

## Empaquetage

`electron-builder` (configuration dans `package.json`) : installateur NSIS par utilisateur, dossier modifiable, sans réécriture des modules natifs (better-sqlite3 et onnxruntime-node sont en N-API). Les binaires inutiles (onnxruntime-web, macOS, Linux, ARM) sont exclus.

## Versions et mises à jour

- **Publication** : `npm run release` (`scripts/release.mjs`) monte la version, construit l'installateur, crée le commit et le tag `vX.Y.Z`, pousse sur GitHub et publie une Release sur le dépôt public `dorian86/atlas` avec `Atlas-Setup-X.Y.Z.exe`, son `.blockmap` et `latest.yml`. L'envoi passe par GitHub CLI : aucun jeton n'est écrit dans le projet ni dans l'application.
- **Côté application** (`src/main/updater.ts`, `electron-updater`) : `electron-builder` place `app-update.yml` (fournisseur GitHub) dans les ressources. Atlas vérifie 45 s après le démarrage puis toutes les 3 h, télécharge en arrière-plan et prévient l'interface (`update:status`). Le bouton de la barre latérale ou des Réglages appelle `quitAndInstall` en mode silencieux, puis Atlas redémarre. Sans action, la version s'installe à la fermeture d'Atlas (`autoInstallOnAppQuit`). L'installateur NSIS reprend le dossier d'installation noté dans le registre ; le dossier de données, à part, n'est jamais touché.
- L'instance de développement (`app.isPackaged` faux) ne cherche pas de mise à jour.
