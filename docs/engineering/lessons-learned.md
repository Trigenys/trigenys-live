# Leçons apprises

## 2026-12-08 — Maven Central répond 429 à la CI GitHub

- **Contexte** : première exécution d'`android-ci.yml` (PR #4).
- **Symptôme** : le plugin Kotlin Compose est introuvable, puis les tests Robolectric échouent dans `MavenArtifactFetcher` avec `HTTP 429` sur `repo1.maven.org`.
- **Cause racine** : Maven Central limite le débit des IP partagées des runners GitHub. Le cache Gradle est vide au premier passage, et Robolectric télécharge ses jars Android à l'exécution des tests.
- **Classification** : dépendance externe, non déterministe.
- **Résolution** : le script d'init `.github/ci/maven-central-mirror.init.gradle` interroge d'abord le miroir Google de Maven Central. La propriété `robolectricRepoUrl` envoie Robolectric vers ce miroir. Les jars Robolectric sont mis en cache (`actions/cache`).
- **Prévention** : `android-ci.yml` passe ces réglages à chaque commande Gradle. Une nouvelle commande Gradle en CI doit utiliser `$GRADLE_CI_ARGS`.
- **Leçon** : en CI, ne pas dépendre d'un seul dépôt public pour les téléchargements, ni pour ceux qui ont lieu à l'exécution des tests. Prévoir un miroir et un cache.

## 2026-12-08 — La JVM manque de RAM pendant un build local

- **Symptôme** : `hs_err_pid*.log`, « insufficient memory for the Java Runtime Environment », pendant `lintDebug`/`assembleDebug`.
- **Cause racine** : la machine de développement est saturée (souvent moins de 3 Go libres). Le démon Gradle avec 2 Go de tas, le démon Kotlin et lint ne tiennent pas.
- **Résolution / prévention** : la preuve de build se fait dans la CI GitHub (dépôt public, runners de 16 Go). En local, `--max-workers=2` puis `./gradlew --stop`. Les journaux de crash JVM sont ignorés par Git.

## 2026-12-11 — Pipeline IPTV du lecteur web : proxy ouvert, 429 comptés morts, troncature silencieuse

- **Contexte** : audit du lecteur Prisme web (`docs/architecture/pipeline-iptv.md`).
- **Symptômes et causes racines** :
  - `/api/proxy` relayait n'importe quelle URL avec CORS `*`, ce qui permettait une SSRF vers le réseau local et les métadonnées cloud. Cause : un outil de développement servi sans garde.
  - Un 429 ou un 5xx était compté comme flux mort. Cause : un booléen « vivant/mort » au lieu d'états. Effet : 70 flux sains perdus sur 5 000 dès que la concurrence augmente.
  - `limit: 500` par source, appliqué sans message. Effet : 96 % du catalogue perdu à 50 000 entrées.
  - Pendant le premier banc « après », la 1re carte n'apparaissait pas avant 120 s à 5 000 chaînes. Cause : un `astro build` réécrivait le `dist` servi par le banc. 11 passages sur 11 réussis sur une copie figée.
- **Classification** : sécurité (SSRF), correction (états de santé), perte de données silencieuse, méthode de mesure.
- **Résolution** :
  - garde `web/safe-upstream.mjs` (adresses publiques vérifiées à la connexion, redirections revalidées, plafond de 2 Mo, API locale seulement) ;
  - état `transient` ;
  - pas de troncature silencieuse ;
  - bancs sur une copie figée du build.
- **Prévention** : `npm test` (8 tests SSRF) et la garde « aucune source dans le build public » dans `web-ci.yml`.
- **Leçon** :
  - Un outil local qui relaie des URL est une surface d'attaque : il refuse par défaut et ne s'expose jamais.
  - Une erreur passagère n'est pas une absence.
  - Ne jamais ignorer un échec de banc : chercher la cause (horodatages) avant de conclure.

## 2026-12-30 — Logos imgur absents dans Prisme web

- **Contexte** : la recherche de logos manquants était annoncée corrigée après un test de l'endpoint seul ; dans le navigateur, les logos imgur ne s'affichaient pas (carte avec initiales).
- **Cause racine** : `i.imgur.com` refuse (403) les requêtes d'image portant le Referer de la page.
- **Résolution** : `referrerpolicy="no-referrer"` sur les deux `<img>` de logo de `web/src/scripts/prisme.ts`.
- **Prévention** : vérifier un correctif d'affichage dans le navigateur (images chargées, `naturalWidth > 0`), pas seulement la réponse de l'API.

## 2026-12-30 — Chaînes mortes jamais masquées : groupe de tâches qui ne se terminait pas

- **Contexte** : la vérification des chaînes affichées tournait, mais aucune chaîne morte n'était masquée ; les tests unitaires du verdict étaient verts.
- **Cause racine** : `onDone?.(++done)` n'évalue pas son argument quand `onDone` est absent. Le compteur restait à zéro et la promesse de `runPool` ne se résolvait jamais.
- **Classification** : effet de bord placé dans l'argument d'un appel optionnel.
- **Résolution** : `done++; onDone?.(done);`, et `runPool` extrait dans `web/src/lib/lecteur/pool.ts`.
- **Prévention** : `lecteur.test.ts` couvre `runPool` avec et sans `onDone`, exécuté par `web-ci.yml`.
- **Leçon** : ne jamais mettre un effet de bord dans l'argument d'un appel optionnel ; tester le parcours complet dans le navigateur, pas seulement la règle de décision.
