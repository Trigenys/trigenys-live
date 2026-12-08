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

## 2026-12-08 16:10 — Import de chaînes candidates

- Branche `feat/catalogue-import` (depuis `main`, PR #3 fusionnée). Outil `tools/catalogue-import/` (Python stdlib) avec config, tests et README, plus ADR-002 (source : dearbulut/iptv `online.m3u`).
- Écrit `catalogue/candidates/<sélection>.json` (ignoré par Git, dépôt PUBLIC), toutes les chaînes à `active: false`. Le catalogue publié n'est jamais modifié.
- Passage réel du 8 déc. : cameroun 6, afrique-centrale 4, afrique-ouest-francophone 20, nigeria-ghana 20, france 81, etats-unis 959, royaume-uni 72, chine 30, japon 2, telenovelas 9, dramas 29. Schéma valide sur les 11 fichiers ; un second `--apply` n'écrit rien.
- Décision produit ouverte : pas de genre « généraliste » ni « divertissement » dans le schéma, d'où les chaînes « General » et « Entertainment » écartées (CRTV hors News, CAM 10, BBC One, Canal+, NHK…).
- Droits (REQ-10) non établis pour aucun candidat.
