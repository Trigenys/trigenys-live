## 2026-12-07 22:58 — Frontend Android (Compose), état intermédiaire

- Branche `feat/android-frontend`, rien de commité encore ; tout le code est sous `android/` (modules app, core-ui, core-testing, data, player, feature-onboarding, feature-feed, feature-channels).
- Images de genres CC0 en place (`feature-onboarding/src/main/res/drawable-nodpi`, crédits dans `feature-onboarding/IMAGES-CREDITS.md`).
- Tests écrits : ViewModels (flux, chaînes, accueil, réglages), UI Robolectric (glissement du flux, actions TalkBack, parcours d'accueil, recherche de chaînes, réglages), captures Roborazzi dans `*/src/test/screenshots`.
- Reste : faire passer `testDebugUnitTest`, `recordRoborazziDebug`, `lintDebug`, `assembleDebug` (toujours `--max-workers=2`, puis `./gradlew --stop`), README/docs (décisions Adopt/Build, report de telemetry/netlogger, crédits), commit sans mention d'IA, PR vers `main` avec « RAIDER review ».

## 2026-12-07 23:23 — Frontend Android : vérifications finales

- Tests unitaires et UI : tous verts sauf 6 tests FeedViewModel, corrigés (plus de `pause()` avant la première lecture). Captures Roborazzi à plat dans `<module>/src/test/screenshots/` (10 PNG).
- Lint : 2 erreurs corrigées (flux `map` mémorisé dans `AppRoot`, `local.properties` local échappé). Bouton « Bof » sans icône X.
- En cours : ré-enregistrement des captures d'onboarding, puis `lintDebug assembleDebug verifyRoborazziDebug` (journal `C:\tmp\tl-final.log`).
- Ensuite : commit sur `feat/android-frontend` (fichiers android/, PASSATION.md, README.md, .gitattributes ; `gradlew` exécutable), push, PR vers `main` avec « RAIDER review ».

## 2026-12-07 23:25 — Frontend Android : PR ouverte

- PR https://github.com/Trigenys/trigenys-live/pull/3 (`feat/android-frontend` → `main`), commit 18e64de, fusionnable.
- Preuves locales : 50 tests, 0 échec ; `verifyRoborazziDebug` vert (10 captures) ; `lintDebug` 0 erreur ; `assembleDebug` vert. Démon Gradle arrêté.
- Suite : CI ciblée `android/**`, modules netlogger et telemetry, lecteur v6.
