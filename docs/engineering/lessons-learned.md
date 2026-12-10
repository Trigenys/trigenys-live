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
