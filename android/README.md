# Application Android

Kotlin, Jetpack Compose (Material 3), Media3 (ExoPlayer, HLS). Pensée pour des téléphones d'entrée de gamme sur une 3G/4G lente et des forfaits payés au Mo.

## Construire et tester

JDK 21 et le SDK Android (compileSdk 37) sont requis ; `local.properties` pointe vers le SDK.

```
./gradlew assembleDebug --max-workers=2
./gradlew testDebugUnitTest --max-workers=2
./gradlew recordRoborazziDebug --max-workers=2   # régénère les captures
./gradlew verifyRoborazziDebug --max-workers=2   # compare aux captures enregistrées
./gradlew lintDebug --max-workers=2
./gradlew --stop
```

`gradle.properties` borne la JVM (`-Xmx2g`) et limite à 2 workers : la machine de développement sature vite.

## Modules

| Module | Rôle |
|---|---|
| `app` | Activité, navigation, conteneur de dépendances manuel (`AppContainer`), écran Réglages |
| `core-ui` | Thème (palette, formes 8/20/pilule, police de titre Onest), icônes, composants, geste de glissement avec ressort |
| `data` | Catalogue (JSON + schéma), préférences (DataStore), connectivité, estimation Mo/h par mode d'économie |
| `player` | Interface `LivePlayer` et son implémentation ExoPlayer : ExoDefault par défaut, adaptateur v6 (sélection de qualité, vitesse, détection des coupures, mémoire réseau par réseau) derrière l'interrupteur du panneau caché |
| `elastique` | Cœur v6 en Kotlin JVM pur (sans lecteur), testé par les vecteurs de `rd/conformite/`, utilisé par l'adaptateur v6 de `player` |
| `feature-onboarding` | Bienvenue, genres à glisser (« J'aime » / « Bof »), langues, accord pour les mesures |
| `feature-feed` | Flux vertical plein cadre, onglets « Pour toi » / « Favoris », plein écran paysage |
| `feature-channels` | Liste des chaînes, recherche tolérante (casse, accents), filtre par genre |
| `core-testing` | Doublures partagées par les tests (lecteur, préférences, réseau, catalogue) |
| `netlogger` | Journal réseau de lecture en Kotlin JVM pur : fenêtres de 100 ms au format de `rd/traces_reelles`, stockage local borné (20 Mo, rotation) |

`netlogger` n'enregistre qu'après l'accord de l'utilisateur (REQ-09), avec ExoDefault comme avec v6. Le journal reste sur l'appareil (`files/netlog/`). On l'exporte à la main depuis la section avancée cachée : panneau de débogage activé, puis « Exporter les traces réseau ». Il ne contient ni identifiant d'appareil, ni position, ni URL. `telemetry` (l'envoi) est reporté : rien ne quitte l'appareil.

## Catalogue et flux

`data/src/main/assets/catalogue/channels.json` suit `data/schema/channels.schema.json`. Il ne contient que des flux de démonstration publics et libres de droits (REQ-10) : aucune chaîne réelle sans droits.

## Choix techniques (Adopt / Build)

| Besoin | Décision | Raison |
|---|---|---|
| Lecture HLS | **Adopt** Media3 ExoPlayer | Standard Android, adaptatif, plafonnement du débit natif |
| Préférences | **Adopt** DataStore | Asynchrone, transactionnel ; stockage Okio pour fonctionner aussi sous Windows en test |
| Flux vertical | **Build** sur `Animatable` + `spring(0.8, 380)` | Le pager standard ne donne ni le seuil 1000 dp/s ou 25 %, ni le retour haptique au seuil, ni la zone morte de 24 dp près des bords |
| Injection | **Build** conteneur manuel | Neuf modules aujourd'hui (dix prévus par l'ADR-001), une poignée de dépendances : Hilt coûterait plus qu'il ne rapporte |
| Icônes | **Adapt** tracés Lucide (ISC) en `ImageVector` | Une seule famille, pas de dépendance à material-icons-extended |
| Captures d'écran | **Adopt** Roborazzi sur Robolectric | Rapide, sans émulateur |

## Crédits

- Police de titre Onest, licence SIL OFL 1.1 : `core-ui/licenses/Onest-OFL.txt`.
- Icônes dérivées de Lucide, licence ISC.
- Images des genres, CC0 : `feature-onboarding/IMAGES-CREDITS.md`.

## Suite

**Statut du lot v6** : le cœur, l'adaptateur Media3, la mémoire réseau et le netlogger sont livrés derrière interrupteur (désactivé par défaut) et **ne sont pas acceptés**. La règle 5 (remplacement de segments) est reportée (`../docs/algorithme/SPIKE_REGLE5.md`). Spécification : `../docs/algorithme/ALGORITHME_V6.md`.

- Prochaine étape : traces terrain au Cameroun (`../docs/project/ESSAI_TERRAIN.md`), puis A/B ExoDefault contre v6.
- Module `telemetry` (envoi de mesures anonymes avec accord) : reporté.
