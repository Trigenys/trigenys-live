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

## 2026-12-08 16:38 — Genres généraliste, divertissement, animés + CI GitHub

- Trois genres ajoutés de bout en bout (schéma, `Genre.kt`, icônes Lucide RadioTower/Sparkles/Zap, images CC0 dans `feature-onboarding`, crédits) : `generaliste` (General, Public), `divertissement` (Entertainment, Comedy, Lifestyle, Cooking), `animes` (sélection `animes` par le nom, 12 chaînes). Ils sont en fin de liste à l'onboarding.
- Import relancé : 12 fichiers candidats, tous conformes au schéma ; +463 chaînes grâce aux nouveaux genres.
- Build local impossible de façon fiable (JVM à court de RAM pendant lint/assemble) : CI ajoutée, `android-ci.yml` (tests, Roborazzi, lint, assemble) et `catalogue-import-ci.yml`, déclenchées par chemins. Dépôt public : minutes gratuites.
- Vérifié en local avant le crash : `testDebugUnitTest` + `verifyRoborazziDebug` verts. Lint et assemble : à lire dans la CI de la PR #4.
- Si Roborazzi échoue en CI (rendu Linux ≠ Windows) : réenregistrer les captures depuis la CI.

## 2026-12-09 09:08 — Film de démo 10 s (style living-screencast de lemo-opuscar)
- Branche `feat/film-demo-landing`, rien de commité. Projet HyperFrames dans `design/film-demo/` (`index.html` + `compositions/demo.html`), police Onest et 6 images de genres copiées depuis `web/public`.
- Trois temps : balayage des genres (0–3,4 s), fil vertical (3,4–6,5 s), lecteur qui tient en 3G avec une mascotte pixel qui étire le tampon (6,5–10 s). Sans son.
- `npx hyperframes check` : 0 erreur, 0 avertissement. Images clés relues. Rendu local `design/film-demo/trigenys-live-demo.mp4` (1920×1080, 4,5 Mo), ignoré par git.
- Pas branché sur la landing. Si on l'intègre : export WebM/MP4 compressé < 500 Ko, chargement au clic ou à l'apparition, image fixe à la place, jamais dans le héros (contrainte 3G de `PRODUCT.md`).
- Licence lemo-opuscar : seul le guide de style a été suivi (code réécrit) ; les films produits sont libres d'usage, commercial compris.

## 2026-12-09 09:17 — Démo intégrée à la landing (#interface)
- `web/public/demo/` : `demo-960.mp4` (187 Ko, H.264 960×540, sans son) et `demo-poster.webp` (18 Ko).
- `web/src/pages/index.astro` : bloc `figure.demo-film` après `.gest-grid` ; la vidéo n'est créée et téléchargée qu'au clic (vérifié : aucune requête avant le clic, lecture OK). Styles en fin de `web/src/styles/global.css`.
- `npm run build` OK. Rien de commité, branche `feat/film-demo-landing`. Prochaine étape : relecture visuelle par le propriétaire puis commit/PR.
