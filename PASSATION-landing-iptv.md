# Passation

## 2026-12-09 11:30 — landing web : images de genres en montage

**Objectif en cours** — remplacer les 11 images de genres du site (`web/`) par des montages « key art » (plusieurs scènes fondues, profondeur, effets optiques) générés dans ChatGPT par l'utilisateur.

**Fait**
- Nav en pilule flottante au scroll : `web/src/scripts/nav.ts`, styles `.dock` dans `web/src/styles/global.css`.
- Fumée ralentie (`SPEED = 0.4` dans `web/src/scripts/smoke.ts`), braises crépitantes (`web/src/scripts/embers.ts`).
- Écran TV central (`.tv` + canvas `.noise` pixelisé, `PIX = 9`) : la neige n'apparaît que dans l'écran (`web/src/scripts/hero.ts`).
- Ruban et cadran circulaires sans fin (helpers `mod`/`wrap`/`nearest` dans `hero.ts`), images HD en `srcset` 800w/1600w.
- 6 montages intégrés : sport, info, films, series, musique, enfants → `web/public/genres/genre_<slug>.webp` (1600×1200) + `-800.webp` (800×600). Vérifié par capture Playwright, build OK, 0 erreur JS.
- Sources PNG dans `design/genre-images/raw/` (ignoré par git) ; `reserve_sport-quartier.png` = première image écartée.
- `design/genre-images/PROMPTS.md` (prompts photoréalistes, direction dépassée) et `generate.mjs` (API Higgsfield, jamais lancé : pas de clé).

**Décisions**
- Direction artistique : montage de plusieurs scènes du genre, étalonnage orange/sarcelle, bas gauche sombre pour le titre. Rejetées : photo unique, cadre de diffusion TV.
- HeyGen refusé (plan Pro requis). Génération manuelle dans ChatGPT par l'utilisateur.
- Conversion : Pillow `ImageOps.fit` (recadrage cover), webp q74 / q72. Lancer `python` sans `-I` (PIL est dans le site-packages utilisateur).

**Reste à faire**
1. Attendre les 5 montages restants (docs, religion, generaliste, divertissement, animes). Quand l'utilisateur dit « prêt », **regarder d'abord `design/genre-images/raw/`**. Fichiers ChatGPT nommés « Titre-N.png », N = ordre de la liste : 7 Docs, 8 Religion, 9 Généraliste, 10 Divertissement, 11 Animés. Renommer en `genre_<slug>.png`, convertir comme les 6 premiers.
2. Mettre à jour `design/genre-images/PROMPTS.md` avec les prompts « montage ».
3. Crédits : `android/feature-onboarding/IMAGES-CREDITS.md` et le pied de page du site (images générées, plus Commons CC0).
4. Option : décliner les images pour Android (`android/feature-onboarding/src/main/res/drawable-nodpi/`, actuellement 540×960 portrait).
5. Commit sur une branche dédiée (branche courante `feat/film-demo-landing`), sans aucune mention d'IA dans le message.
6. Vérifier la vue mobile de l'écran TV et la pilule au-dessus de la section orange.

**Pièges / contexte**
- Serveur de dev Astro sur :4321 (PID 34596 au 2026-12-09) ; l'arrêter par son PID uniquement (`netstat -ano | grep :4321 | grep LISTEN`).
- Scripts Playwright de capture dans le scratchpad de session (`hd.cjs`, `tv.cjs`) : capture écrite dans `.impeccable/review/hd.png`.
- Clé Higgsfield éventuelle : `~/.higgsfield.env`, jamais dans le dépôt ni dans le chat.

## 2026-12-09 11:35 — landing web : 11 montages intégrés, animés à refaire

**Fait**
- 5 derniers montages intégrés (docs, religion, generaliste, divertissement, animes), même conversion que les 6 premiers. Build OK, Playwright : 11 images en 200, 0 image cassée, 0 erreur JS.
- Pied de page : plus de mention CC0 pour le site ; `CREDITS_URL` (`web/src/data/site.ts`) pointe vers `design/genre-images/PROMPTS.md`.
- `PROMPTS.md` : section « Direction retenue : montage » (style commun + scènes par genre + règle « personnages inventés uniquement »).
- Commit `2c80a92` sur la branche `feat/landing-genre-montages` (créée depuis `feat/film-demo-landing`). Non poussé.

**Décision**
- Montage animés « Montage anime au coucher du soleil » écarté : il reprend des personnages protégés (Demon Slayer, Jujutsu Kaisen, L'Attaque des Titans, Ranma, Oshi no Ko). Rangé en `raw/reserve_animes-personnages-proteges.png`. En place provisoirement : `genre_animes` = « Rêves africains en aventure » (proche de enfants).

**Reste à faire**
1. Nouveau montage animés avec personnages inventés (prompt donné à l'utilisateur), puis reconvertir et amender le commit.
2. Vue mobile de l'écran TV et pilule au-dessus de la section orange.
3. Option : images Android (540×960 portrait) et `IMAGES-CREDITS.md` si remplacées.
4. Pousser la branche + PR avec section « RAIDER review ».

## 2026-12-09 13:39 — montage animés final + renommage en Prisme

**Fait**
- Montage animés final intégré (« Épopée futuriste aux mille lueurs », personnages inventés) : commit `8829ae5`. Réserves dans `raw/` : `reserve_animes-reves.png`, `reserve_animes-personnages-proteges.png` (à ne jamais publier).
- Produit renommé **Prisme** (« Vision Live » écarté, trop générique) : commit `ce091c0`, ADR-003. Textes visibles seulement ; `com.trigenys.live`, thèmes et dépôt inchangés. Build web OK, tests unitaires core-ui / feature-onboarding / feature-feed verts.

**Reste à faire**
1. Rendre de nouveau le film de démo (`design/film-demo/` → `web/public/demo/demo-960.mp4` + poster) : l'ancien affiche encore « Trigenys Live ».
2. Captures Roborazzi : `recordRoborazziDebug` (écran d'accueil et chargement ont changé de texte), `--max-workers=2`, puis `./gradlew --stop`.
3. Recherche d'antériorité de la marque Prisme (OAPI, INPI, Play Store, domaines) avant publication.
4. Vue mobile de l'écran TV et de la pilule ; images Android (option).
5. Pousser `feat/landing-genre-montages` + PR avec « RAIDER review ».

## 2026-12-09 13:42 — film de démo Prisme

- Film rendu de nouveau (`design/film-demo/prisme-demo.mp4`, 1920×1080, non versionné), décliné en `web/public/demo/demo-960.mp4` (x264 CRF 30, 189 Ko) et `demo-poster.webp` (image à 9,6 s). Commit sur `feat/landing-genre-montages`. Lecture vérifiée sur la page (Playwright, 0 erreur).
- `hyperframes check` : mêmes signalements qu'au premier rendu (chevauchements, contraste 4,3:1, textes courts), aucun nouveau.
- Le point 1 du « Reste à faire » précédent est fait ; les autres restent ouverts.

## 2026-12-09 13:47 — landing : Ken Burns cadran + fond

**État** : branche `feat/landing-genre-montages` (5 commits depuis `feat/film-demo-landing`, dernier = ce travail), non poussée, pas de PR. Serveur dev Astro :4321 (PID 34596) toujours lancé.

**Fait**
- `web/src/scripts/hero.ts` : au changement de genre, le cadran montre l'image ; le fond (`.ambient`) reprend la même image (résolution du cadran), entre en grandissant (scale 1.24 → 1.1, flou 40 → 10 px, 1,4 s) ; puis zoom-dérive synchronisé cadran + fond (`scale`/`translate` individuels, 9 s alterné, 1 → 1.14, direction par genre via angle d'or, départ à 1,1 s). Sortie du cadran : retour en douceur (700 ms). Rien si `prefers-reduced-motion`.
- Autodéfilement passé de 3,8 s à 6 s par genre (pour laisser voir l'animation).
- `global.css` : fond moins flou (10 px), masque élargi (95 % × 85 %), opacité 0,7 avec fumée.
- Vérifié : build OK, Playwright 0 erreur, valeurs scale/translate cadran ≈ fond, captures.

**Connu, hors périmètre** : `tsc --noEmit` signale des erreurs préexistantes dans `nav.ts` et `smoke.ts` (pas dans `hero.ts`).

**Prochaine étape** : retour utilisateur sur l'intensité ; puis vue mobile, Roborazzi, recherche marque Prisme, push + PR (« RAIDER review »).

## 2026-12-09 14:23 — Exemple Higgsfield Seedance 2.5

- État : tools/higgsfield/ (package.json, index.ts, set-key.ps1) prêt, @higgsfield/client 0.2.6 installé ; .gitignore couvre .env, .env.local, .env.*.local et tools/**/node_modules. Non commité.
- Verrou : la clé. L'utilisateur la saisit via tools/higgsfield/set-key.ps1 (saisie masquée, écrit .env.local) ; ne jamais lire/afficher .env.local.
- Prochaine étape : une fois la clé saisie, `cd tools/higgsfield && npm start` (requête facturée), rapporter l'URL vidéo ou l'erreur ; puis commit (sans .env.local).
- Toujours en attente : Roborazzi recordRoborazziDebug, vérification de marque Prisme, push + PR feat/landing-genre-montages.

## 2026-12-09 14:33 — CLI Higgsfield

- higgsfield CLI 1.2.2 installé en global, connecté (OAuth), workspace « Private » (ultra, 155 crédits) sélectionné ; 9 skills higgsfield-* installés dans ~/.claude/skills.
- Seedance 2.5, 5 s 720p 16:9 = 35 crédits (higgsfield generate cost). L'exemple SDK (clé API, tools/higgsfield) reste bloqué par « Not enough credits » : le solde API semble distinct de celui de l'abonnement.

## 2026-12-09 15:11 — Animation des montages de genres (Higgsfield MCP)

- MCP higgsfield connecté (user scope). La CLI et la clé API sont refusées pendant l'essai, le MCP passe. Solde 120 crédits après le test texte → vidéo inutile (35 crédits).
- Choix : seedance_2_0_mini, 4 s, 720p, 4:3, sans audio = 4 crédits/clip (Seedance 2.5 = 28, hors budget pour 11). Pilote : genre_sport (media 97ba7d60…, job 4c929cb0-7c54-433e-8ddc-f88e2d599b39).
- Ensuite : si le pilote est bon, les 10 autres (~40 crédits), téléchargement dans web/public/genres/*.mp4 (ffmpeg, léger), lecture dans le cadran à la place du Ken Burns (hero.ts), image fixe en repli (reduced motion, data saver).

## 2026-12-09 15:25 — clips animés des genres (Higgsfield) sur la landing
- 11 photos de genres animées avec Higgsfield (seedance_2_0_mini, 4 s, 720p, caméra fixe, sans audio) : ~44 crédits.
- Boucles sans couture encodées en H.264 (960x720, crf 27, sans audio) dans web/public/genres/genre_<slug>.mp4 : fondu enchaîné 3 s ; sport en aller-retour 5 s. 245-720 Ko chacune.
- Intégration : web/src/scripts/hero.ts (startClip/stopClip, clip créé à la demande pour le seul genre actif, ignoré si reduced-motion ou saveData), index.astro (data-slug), global.css (video.clip superposé à l'image, mêmes filtres/transform). L'image reste le repli.
- Vérifié : build Astro OK ; Edge/Playwright : un seul clip actif à la fois, pas d'erreur console. Correctif : un clip encore en chargement ne se rallume plus après avoir quitté son genre.
- Reste : Roborazzi, vérification de la marque Prisme, push + PR (section « RAIDER review »).

## 2026-12-09 15:37 — clips allongés à 8 s, état et suite
- Retour utilisateur : 3 s trop court (défilement auto toutes les 6 s). Les 11 clips sont ré-encodés en aller-retour complet de la source de 4 s : 8 s, sans raccord, 0,47-1,5 Mo. Aucun crédit dépensé (reste ~72).
- Option si encore trop court : régénérer plus long (≈1 crédit/s en mini), mais ~66 crédits pour 6 s x 11.
- Commit 3e7c893 local (clips 3 s) ; les clips 8 s sont à recommitter. Rien n'est poussé, pas de PR. Une vérif de la branche distante a été interrompue par l'utilisateur : ne pas pousser sans accord.
- Reste : revérifier dans Edge, commit, Roborazzi, marque Prisme, push + PR (section « RAIDER review »).

## 2026-12-09 16:07 — Clips de genres prolongés (8 s, scène qui continue)
- 11 clips = clip original 4 s + continuation Higgsfield 4 s (départ = dernière image), fondu enchaîné de 1 s intégré pour la boucle ; encodés 960x720, 24 fps, sans audio, 11 Mo au total, dans web/public/genres.
- Plus de ping-pong. Relecture des planches : scènes cohérentes sur toute la durée. Vérifié sous Edge : un seul clip actif, 0 erreur console.
- Flou du fond ambiant réduit (blur 10px → 2px) dans global.css.
- Reste : push + PR (accord utilisateur requis), vérif marque Prisme, Roborazzi. Crédits Higgsfield restants ≈ 32.

## 2026-12-09 16:25 — Correctifs de l'audit (points 1 à 5)
- 1 : flux de secours. LiveSource.fallbackUrls, ExoLivePlayer passe au flux suivant sur erreur (« reprendre » repart du premier), FeedViewModel les fournit. Test FeedViewModelTest ajouté.
- 2 : ChannelsUiState.error + message dédié sur l'écran Chaînes ; test ajouté.
- 3 : CatalogueParser.parseLenient (écarte et signale les chaînes invalides, structure du fichier toujours stricte) ; non branché, pour la future source réseau. Tests ajoutés.
- 4 : .github/workflows/web-ci.yml (npm ci + build, limité à web/**, action épinglée par SHA).
- 5 : hero.ts coupe les clips en 2g/3g (effectiveType) en plus de saveData.
- VERROU : les tests Android n'ont PAS pu tourner (la JVM Gradle plante, mémoire virtuelle libre ≈ 1,6 Go). À relancer quand la machine a de la marge : ./gradlew --max-workers=2 :data:testDebugUnitTest :player:testDebugUnitTest :feature-feed:testDebugUnitTest :feature-channels:testDebugUnitTest
- Des serveurs « astro preview » (ports 4321 et un autre) tournent encore et verrouillent web/node_modules ; non arrêtés (action refusée).

## 2026-12-09 19:00 — Fumée du hero (non commité)
- global.css : isolation retirée de .hero (l'image .ambient passe sous la fumée). smoke.ts : intensité 1.7 dans le hero, fumée plus dense et plus blanche (seuils abaissés, mélange vers le blanc). Build OK, capture Playwright (Edge headless) : fumée bien visible.
- Chez l'utilisateur (localhost:4321, Edge) : trame de points visible, donc classe smoke-on absente, donc WebGL n'a pas démarré dans son navigateur (contexte refusé ou GPU bloqué). À diagnostiquer avec lui (edge://gpu, console).
- Prochaine étape : confirmer le diagnostic WebGL, puis commiter global.css + smoke.ts.

## 2026-12-09 19:03 — Fumée de secours sans WebGL (non commité)
- global.css .hero::after : la trame de points est remplacée par une fumée SVG feTurbulence (data URI, sans fichier), qui dérive avec transform pendant 40 s. Opacité 0,32 après le retour « trop épaisse ». Testé dans Playwright avec WebGL coupé, et chez l'utilisateur (son Chrome n'a pas WebGL).
- Prochaine étape : valider le rendu avec l'utilisateur, puis commiter global.css + smoke.ts. Arrêter l'astro preview sur le port 4399 en fin de tâche.

## 2026-12-09 19:12 — Effet au survol de la souris : propositions
- L'utilisateur veut remplacer la déformation de la fumée au pointeur (smoke.ts : P[]/L[]) par un effet dans le thème « télé en direct ». Propositions envoyées, en attente de son choix. global.css + smoke.ts toujours non commités.

## 2026-12-09 19:16 — Survol : faisceau + braises (non commité)
- smoke.ts : déformation de la fumée au pointeur supprimée (le remous au changement de genre est gardé).
- embers.ts : un faisceau de poursuite chaud suit le pointeur avec retard (dégradé radial en « lighter », plus discret sous le hero) ; les braises sont aspirées et tournent autour du pointeur ; un geste vif fait jaillir des étincelles (au plus une gerbe toutes les 140 ms).
- Build OK, aucune erreur JS ; le faisceau est vérifié par lecture de pixels (les captures headless ne le montrent pas). À valider dans le navigateur de l'utilisateur, puis commiter global.css + smoke.ts + embers.ts.

## 2026-12-09 19:44 — Neige TV plus lente, lettrage des panneaux (non commité)
- hero.ts : neige à ~7 i/s (140 ms au lieu de 80), barre de roulement 2,5× plus lente, grain mêlé à l'image précédente (coule au lieu de clignoter).
- global.css : noms verticaux plus fins et espacés (500, 0.26em, 0.68rem, ombre portée, nowrap) ; numéros en orange, chiffres tabulaires ; titre ouvert en 720 / -0.025em avec ombre.
- Build OK. À valider dans le navigateur (rechargement forcé), puis commiter global.css + smoke.ts + embers.ts + hero.ts.

## 2026-12-09 20:10 — Section réseau refaite en démo interactive (non commité)
- Hero validé par l'utilisateur et commité (fff2cc1).
- Section #reseau : deux télés (lecture classique / Prisme) alimentées par le clip sport ; la courbe de débit simulée a une tête de lecture qui avance seule (16 s) ou qu'on fait glisser (input range transparent, clavier OK).
- Sous le seuil (NET.stall dans data/site.ts), le classique se fige (« Figé », spinner) puis affiche son retard sur le direct ; Prisme descend de palier (1080p/480p/240p : rendu flou à basse résolution) et reste en direct. Les pistes sous la courbe sont calculées depuis la même courbe et les mêmes seuils.
- Pas de clip en 2g/3g, en économie de données ou en mouvement réduit (image fixe) ; boucle de rendu seulement quand la section est visible.
- Piège : .screen existe déjà (téléphones, avec encoche) → classe .tube pour les télés.
- Build OK, aucune erreur JS, vérifié en 1440 et 390 px. À valider, puis commiter site.ts + index.astro + global.css + net.ts.

## 2026-12-09 20:26 — section « Deux gestes » (#interface) reliée

- Les deux téléphones sont reliés : un like envoie la carte en vol (fantôme WAAPI 650 ms) dans le fil du second téléphone, où elle est ajoutée en tête (« Ajouté à l'instant ») ; les points du fil se recalculent. Recommencer retire les ajouts.
- Le fil démarre sur d'autres genres (GENRES 6–10) au lieu de dupliquer le paquet ; connecteur orange en pointillés animés entre les téléphones (masqué sous 760 px) ; grille resserrée (max 980 px) ; badge « Voir la démo » déplacé en bas à gauche.
- Vérifié (build + Playwright 1440/390) : like → fil 4→5→6, points synchronisés, reset → 4, aucune erreur de page. Mouvement réduit : vol sauté.
- Non commité, en attente de validation de l'utilisateur.

## 2026-12-09 21:33 — Section « Deux gestes » en vraie 3D (non commité)
- Scène : `.scene` (perspective 1000px) > `.gest-grid` (preserve-3d, orbite caméra `--tx/--ty` pilotée par la souris + entrée au scroll, rAF seulement si la section est visible).
- Téléphones en diptyque (rotateY ±24°), dos à translateZ(-22px), reflet qui suit la souris (`--gx`), sol en grille orange, 7 affiches de genres floutées en profondeur (`DEPTH` dans index.astro).
- Cartes du deck empilées en Z, vol 3D de la carte aimée vers le fil (WAAPI).
- Piège : une animation `transform` remplie (`rise … both`) sur un ancêtre aplatit la 3D dans Chromium → `.reveal.in.done { animation: none }` posé sur `animationend` (swipe.ts).
- Mobile : sol, lien et affiches 6+ masqués, téléphones à plat. Build OK, 0 erreur page (Playwright msedge).
- Reste : validation utilisateur puis commit.

## 2026-12-09 22:31 — Démo pilotée par le scroll (non commité)
- Le bouton « Voir la démo » est remplacé par une scène épinglée (`.demo-scroll` 320vh, `.demo-pin` sticky) : à l'entrée l'écran se redresse en 3D, puis le défilement fait avancer le film (`src/scripts/demo.ts`), avec trois chapitres cliquables qui se remplissent (01 genres, 02 fil, 03 3G).
- `public/demo/demo-960.mp4` ré-encodé depuis `design/film-demo/prisme-demo.mp4` avec une image clé toutes les 10 images (seek fluide) : 398 Ko au lieu de 190 Ko, chargé seulement à l'approche de la section.
- Animations réduites ou sans JS : lecteur vidéo classique avec contrôles. Vérifié Playwright (msedge) : temps vidéo suit le scroll (0 → 1,5 → 5 → 8,5 s), 0 erreur.

## 2026-12-09 23:39 — Interface : défilement horizontal téléphones → démo (non commité)
- Correction de l'entrée précédente : la démo n'est plus une scène verticale à part. Téléphones et démo forment un seul rail horizontal épinglé (`.hscroll` 480vh > `.demo-pin` sticky > `.htrack` 200vw, deux `.hpanel`).
- Phases (`src/scripts/demo.ts`) : pause sur les téléphones (0–15 %), glissement vers la gauche avec rotation 3D (15–42 %), puis le film avance avec le scroll (47–95 %), démarrage à 0,5 s pour sauter le fondu au noir.
- Mobile (< 761px) et animations réduites : tout reste empilé, vidéo avec contrôles. Vérifié Playwright (msedge) : like → fil OK dans le panneau épinglé, temps vidéo suit le scroll, 0 erreur.

## 2026-12-10 05:09 — État de reprise
- Branche feat/landing-genre-montages. Commités : hero, section réseau. NON commités (à valider par l'utilisateur) : section Interface en 3D + rail horizontal téléphones → démo scroll-scrubbée (index.astro, global.css, swipe.ts, scripts/demo.ts, public/demo/demo-960.mp4 ré-encodé).
- Serveur de dev lancé sur localhost:4321 (PID 15936) pour la relecture ; ne pas commiter .claude/, tools/higgsfield/package-lock.json, web/nogl.png.
- Prochaine étape : l'utilisateur valide Interface/démo → commit, puis section de fermeture « Allumez la télé. » (+ footer).

## 2026-12-10 05:21 — Fermeture : télé qui s'allume + QR (non commité)
- Section `.close` refaite : cadre de télé (`.crt`, pas `.tv` qui est déjà pris par la section réseau) avec écran orange ; éteinte puis allumée en tube cathodique quand elle atteint 50 % de l'écran (`src/scripts/crt.ts`, état `armed`/`on`). Bouton APK qui pulse.
- QR vers APK_URL généré à la compilation (dépendance `qrcode`, SVG injecté, aucun JS visiteur). Masqué sur écrans tactiles / < 761px. Décodé avec jsQR : renvoie bien APK_URL.
- Piège : classes `.tv*` déjà utilisées plus haut (display:none) → préfixe `crt-`.
- Animations réduites : télé directement allumée. Serveur de dev sur 4321 (PID 15936) toujours actif.

## 2026-12-10 05:49 — télé de clôture en 3D + fond parallaxe
- Section `.close` : fond transparent (fumée visible) + dégradé, scène `.crt-stage` (perspective), sol + affiches de genres en profondeur (parallaxe au scroll via `--p`), télé épaisse (4 faces + plaque arrière), orbite souris et entrée en rotateX (`crt.ts`, rAF borné par IntersectionObserver).
- Mobile : épaisseur réduite, sol et affiches 4+ masqués, QR masqué. Build OK, 0 erreur page, QR décodé = APK_URL.
- Non commité : en attente de validation utilisateur (interface 3D, rail horizontal, télé + QR).

## 2026-12-10 06:03 — APK : release signée, workflow, mise à jour dans Réglages (EN COURS)
- Branche `feat/android-release-update` (depuis feat/landing-genre-montages, site déjà commité 7671bc5). Fait : signingConfig release par variables PRISME_*, R8, versions via -PappVersionName/-PappVersionCode, module `update/` (manifeste latest.json, téléchargement + SHA-256, FileProvider), section Mise à jour dans Réglages, `.github/workflows/release.yml` (Release Please AppFactory + job android local, contournement documenté), tests UpdateTest.
- Reste : build release avec clé jetable + apksigner verify, docs/android-release.md, vérifier lint/verifyRoborazzi, commit. Secrets à créer par l’utilisateur : PRISME_KEYSTORE_B64, PRISME_KEYSTORE_PASSWORD, PRISME_KEY_ALIAS, PRISME_KEY_PASSWORD. Dépôt futur privé : héberger latest.json + APK publiquement (updateManifestUrl).

## 2026-12-10 06:28 — APK : installation par session + miroirs (points 1 et 2, côté app)
- Fait sur `feat/android-release-update` : `update/SessionInstaller.kt` (session PackageInstaller reprise de Flux, `UpdateInstallReceiver` non exporté, messages d'échec), FileProvider retiré. `UPDATE_MIRRORS` (`-PupdateMirrors`, ';') remplace `UPDATE_MANIFEST_URL` ; `HttpUpdateSource` essaie les manifestes dans l'ordre et l'APK sur chaque miroir (même nom de fichier), SHA-256 obligatoire.
- Workflow : miroir VPS facultatif (variables PRISME_MIRROR_URL / _TARGET / _KNOWN_HOSTS, secret PRISME_MIRROR_SSH_KEY), APK puis manifeste avec renommage atomique, contrôle curl. Doc : docs/android-release.md § Miroirs.
- Preuves : 11 tests app OK (dont repli sur miroir mort via serveur HTTP local), lint OK, release signée (clé jetable) vérifiée par apksigner, receiver présent après R8.
- Reste : VPS (en attente d'accord) : domaine du miroir, utilisateur dédié `prisme-release`, dossier /srv/prisme-releases, bloc Caddy ; puis variables/secret du dépôt. Pas testé sur appareil réel. Lock-Pay sert déjà ses APK depuis /srv/flux-releases/lockpay (dépôt manuel, utilisateur ubuntu).

## 2026-12-10 06:34 — Miroir VPS Prisme en place
- VPS : utilisateur système `prisme-release` (sans sudo, clé `restrict`), dossier `/srv/flux-releases/prisme` servi par le bloc Caddy existant à `https://sync.flux.trigenys.com/releases/prisme/` (Caddy/DNS inchangés). Test : scp + mv + curl 200 (no-cache), écriture hors dossier refusée, fichier test supprimé.
- Clé CI générée dans le scratchpad de session (`prisme_mirror`), à mettre en secret puis supprimer localement.
- Reste à l'utilisateur : `gh secret set PRISME_MIRROR_SSH_KEY` + variables PRISME_MIRROR_URL / _TARGET / _KNOWN_HOSTS ; secrets de signature PRISME_KEYSTORE_* ; puis première release (`release_as=0.1.0`). Branche `feat/android-release-update` non poussée (commits 749b396, 8f3f855).

## 2026-12-10 06:41 — Miroir configuré dans le dépôt
- Secret PRISME_MIRROR_SSH_KEY et variables PRISME_MIRROR_URL / _TARGET / _KNOWN_HOSTS posés sur Trigenys/trigenys-live ; clé locale supprimée (seule copie : le secret GitHub, la clé publique reste sur le VPS).
- Reste : secrets de signature PRISME_KEYSTORE_B64 / _PASSWORD / PRISME_KEY_ALIAS / PRISME_KEY_PASSWORD, pousser feat/android-release-update (accord requis), première release release_as=0.1.0.

## 2026-12-10 06:46 — Script de clé de signature
- `tools/android/new-release-key.ps1` : crée la clé release hors dépôt (jamais régénérée si présente), pose les 4 secrets PRISME_KEYSTORE_* via `gh secret set -f` (fichier temporaire supprimé), affiche l empreinte SHA-256. Testé en local avec -NoUpload (clé jetable supprimée).
- Reste : l utilisateur lance le script, sauvegarde mot de passe + .jks ; puis push de la branche (accord requis) et release_as=0.1.0.

## 2026-12-10 06:49 — Secrets de signature posés
- L utilisateur a lancé new-release-key.ps1 : PRISME_KEYSTORE_B64 / _PASSWORD / PRISME_KEY_ALIAS / PRISME_KEY_PASSWORD posés (8 secrets/variables release + miroir en place).
- Prochaine étape : push de feat/android-release-update + PR vers main (accord demandé), puis workflow Release avec release_as=0.1.0 et vérification du miroir (curl sync.flux.trigenys.com/releases/prisme/latest.json). Empreinte du certificat à consigner dans docs/android-release.md quand l utilisateur la fournit.

## 2026-12-10 07:38 — Empreinte du certificat consignée
- SHA-256 FA:47:DE:…:71:03 dans docs/android-release.md ; le workflow vérifie cette empreinte (apksigner) avant publication.
- En attente : accord pour pousser feat/landing-genre-montages et feat/android-release-update + 2 PR empilées (montages → feat/film-demo-landing, APK → montages). Puis fusion dans main dans l ordre (#4, #5, …) et Release release_as=0.1.0.

## 2026-12-10 09:54 — Branches poussées, PR ouvertes
- #6 feat/landing-genre-montages → feat/film-demo-landing ; #7 feat/android-release-update → feat/landing-genre-montages.
- Suite (utilisateur) : fusion dans l ordre #4 → #5 → #6 → #7, puis workflow Release avec release_as=0.1.0, puis vérifier curl https://sync.flux.trigenys.com/releases/prisme/latest.json.

## 2026-12-10 11:45 — Release 0.1.0 publiée
- PR #4, #5, #6, #7 fusionnées (commits de fusion). Correctif : captures Roborazzi régénérées au nom Prisme (281a171).
- Release Please avait proposé 1.0.0 ; relancé avec release_as=0.1.0, PR #8 fusionnée, tag v0.1.0.
- Vérifié : latest.json servi par le miroir VPS et par GitHub, SHA-256 de l APK du miroir conforme, certificat fa47de7d…7103.
- Non testé : installation et mise à jour sur un appareil réel. Entrée non commitée (push direct sur main refusé).

## 2026-12-10 12:24 — README produit
- README réécrit sur le modèle de trigenys-commerce-factory (hero, parcours, architecture, maturité, démarrage, feuille de route). Branche docs/readme, PR puis fusion dans main.
- À faire : mettre à jour docs/project/ROADMAP.md (WP-04 à WP-06 encore PLANNED alors que l app existe).

## 2026-12-10 12:33 — Landing déployée (Cloudflare Pages)
- PR #10 : .appfactory/pages.json + workflow appfactory-infrastructure.yml (OIDC, chemin canonique AppFactory). Provisionné : projet trigenys-live, https://trigenys-live.pages.dev (200, titre Prisme, vidéo OK).
- En attente (utilisateur) : CNAME prisme.trigenys.com -> trigenys-live.pages.dev chez Spaceship (DNS externe, non géré par AppFactory). Le domaine est en statut initializing côté Pages.
- Ensuite : vérifier https://prisme.trigenys.com ; envisager de pointer APK_URL du site vers le miroir.

## 2026-12-10 12:42 — QR code : téléchargement direct
- APK_URL du site = releases/latest/download/Prisme.apk (au lieu de la page des releases). Le workflow Release ajoute une copie Prisme.apk à chaque release ; ajoutée à la main sur v0.1.0 (lien testé : 200, application/vnd.android.package-archive).

## 2026-12-10 12:57 — Onboarding animé + vidéos du site
- Branche fix/onboarding-icones-images (non poussée au moment de l'entrée).
- Android : icônes ♥/✕ sur J'aime/Bof (PrimaryButton accepte icon), tampons avec icônes, ReactionBurst.kt (pluie de cœurs / croix projetées, rien si animations système coupées), invite « Glisse » + esquisse d'aller-retour sur la 1re carte (garde holder.interacted : sinon l'esquisse annulait un glissement rapide). Images genre_*.webp régénérées depuis web/public/genres (720x960, recadrage centré 3:4). Baselines Roborazzi onboarding_genre/welcome réenregistrées.
- Site : Cloudflare Pages ne sert pas le 206 (Range) → démo figée sur l'image noire, vidéos bloquées sur Safari. web/src/scripts/media.ts loadVideo() charge en blob ; utilisé par hero.ts, net.ts, demo.ts (bureau + mobile).
- Prochaine étape : vérif Gradle complète, commit, PR, merge, vérifier seekable sur le site en ligne, release 0.1.1 (Release Please).

## 2026-12-10 13:06 — Vérif site en ligne + release 0.1.1

- Site en ligne (main deb0bc7) : démo chargée en blob, `seekable 0-10`, clips de genres OK (Chrome).
- PR #13 (release 0.1.1) fusionnée avec l'accord de l'utilisateur.
- Non vérifié : Safari/iOS, animations sur appareil réel.

## 2026-12-10 16:17 — Barre de navigation en bas (Android)

- Branche feat/barre-navigation-bas. LiveBottomBar (core-ui, NavigationBar M3 aux couleurs Prisme) : onglets Direct / Chaînes / Réglages, montée dans LiveNavHost, masquée en plein écran et pendant l'onboarding.
- Boutons devenus redondants retirés : liste des chaînes dans le Direct, Retour et Réglages dans Chaînes, Retour dans Réglages. Retour système depuis un onglet ramène au Direct.
- Vérifié : testDebugUnitTest, verifyRoborazziDebug, lintDebug, assembleDebug au vert ; baselines réenregistrées + bottom_bar.png.
- Non vérifié sur appareil : léger saut de mise en page possible quand le Direct masque les barres système (contrôles cachés).

## 2026-12-10 16:23 — Plein écran à la rotation (Android)

- Même branche/PR #15. OrientationEffect (feature-feed/SystemUi.kt) remplace LandscapeEffect : Direct verrouillé en portrait, plein écran en paysage ; tourner le téléphone entre/sort du plein écran si la rotation auto est active (OrientationEventListener, réaction au geste, pas à la tenue). Test heldLandscape.
- Vérifié : tests, Roborazzi, lint feature-feed, assemble app au vert. Non vérifié sur appareil.
- Prochaine étape : fusion PR #15 (accord utilisateur requis), puis release 0.2.0 via Release Please.

## 2026-12-10 16:44 — Release 0.2.0

- PR #15 et #16 fusionnées ; v0.2.0 publiée (APK, sha256, latest.json, Prisme.apk), signature fa47de7d…7103 vérifiée.
- Cette entrée n'est pas encore commitée (pas de push direct sur main) : à joindre à la prochaine PR.
- Reste : test sur appareil (barre du bas, rotation) ; police système qui remplace celle de l'app sur certains téléphones.

## 2026-12-10 17:44 — Vidéo entière dans le Direct

- Constat sur téléphone : en portrait le lecteur rognait (Crop) les chaînes 16:9, on ne voyait que le milieu de l'image.
- Correctif (branche fix/lecteur-video-entiere) : le Direct affiche la vidéo entière (Fit), comme TikTok pour les vidéos horizontales ; plein écran (bouton ou rotation si rotation auto active) pour la voir en grand.
- Vérifié : tests + Roborazzi feature-feed, assemble app. Prochaine étape : PR, fusion, release 0.2.1.

## 2026-12-10 17:52 — Direct vertical : lecteur en haut, chaînes en dessous

- PR #17 (vidéo entière, Fit) fusionnée dans main ; release 0.2.1 PAS encore faite (Release Please doit avoir ouvert la PR de release).
- L'utilisateur a validé la maquette (artefact « Prisme — Direct en vertical », version de droite) : en portrait, lecteur 16:9 en haut pleine largeur, nom de la chaîne, puis liste des autres chaînes à toucher ; plein écran par rotation ou bouton.
- Branche feat/direct-vertical-lecteur-haut. Prochaine étape : implémenter dans feature-feed (FeedScreen), tests + Roborazzi, PR, montrer, puis fusion + release sur accord.
## 2026-12-10 19:31 — Landing institutionnelle et partenariats (PR feat/landing-institutionnelle)

- Worktree séparé `../trigenys-live-inst`, branche `feat/landing-institutionnelle` depuis main (pour ne pas toucher aux fichiers non suivis de l'autre session).
- Ajouté : pages /partenaires/, /en/partners/, /informations-legales/, /en/legal/ (mentions, confidentialité, CGU bêta, droits audiovisuels), pied de page commun, SEO (canonical, OG, hreflang, JSON-LD), sitemap.xml, robots.txt. Données dans web/src/data/institutional.ts.
- Corrigé : affirmation fausse « un segment faible se remplace » (remplacée par le flux de secours réel) ; dock qui recouvrait le pied de page.
- Bloquants : identité légale (raison sociale, forme, RCCM, NIU, directeur de publication) absente partout, champs null masqués ; pas d'adresse partners@ ; CGU sans droit applicable (revue juridique) ; source d'import dearbulut sans preuve de droits (à désactiver ou conditionner).
- Pas de fusion ni de déploiement prod avant validation de l'utilisateur. PR #19 (Direct vertical) attend toujours son accord pour fusion + release 0.2.1.

## 2026-12-10 19:46 — PR #20 fusionnée, checkout local sur main

- PR #20 (pages partenaires / informations légales FR+EN, SEO) fusionnée (2b79c92) et en ligne sur trigenys-live.pages.dev (vérifié : /, /partenaires/, /en/legal/, robots.txt, sitemap.xml en 200).
- Checkout local repassé sur main ; fichiers non commités de l'autre session (prisme.*, nogl.png, server.mjs, package*.json) laissés intacts.
- En attente : PR #19 (Direct vertical, branche feat/direct-vertical-lecteur-haut) → fusion + release 0.2.1 sur accord de l'utilisateur.
- Bloquants légaux : identité Trigenys Group (raison sociale, RCCM, NIU, directeur de publication) à saisir dans web/src/data/institutional.ts (LEGAL_FIELDS) ; source d'import dearbulut à désactiver ou conditionner.
