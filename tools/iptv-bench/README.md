# Bench chargement des chaînes (Prisme web)

Node ≥ 22, aucune dépendance.

```
node run.mjs                                   # baseline complète (~8 min)
node run.mjs --sizes 500,5000 --batches 16     # rapide
node run.mjs --impl ./impl-optim.mjs --out results-optim.json   # même harnais, autre implémentation
```

Options : `--sizes` · `--batches 16,8` · `--scale 0.05` (facteur appliqué au timeout de 4,5 s du check ET aux délais du mock) ·
`--real 500` (tailles rejouées à l'échelle 1, vrais 4,5 s, pour valider le facteur) · `--limit 500` (limite par source, comme `PRESET_SOURCES`, `0` = aucune) ·
`--no-reload` · `--down reset|hang` (panne de l'origine o13 : connexion coupée ou silence).

## Fichiers
- `fixtures.mjs` : générateur déterministe (PRNG seedé) : 5 playlists M3U, ~25 % de doublons inter-sources (même tvg-id, variantes de nom, 40 % même URL, 60 % miroir sur une autre origine), ~5 % de variantes régionales (pas des doublons), 2 % `[Geo-blocked]`, 20 origines (`/oNN/` dans le chemin). Le comportement d'un flux est une fonction pure du chemin (60 % ok, 10 % lent 2-6 s, 10 % timeout, 404/403/401/5xx flaky/HTML/non-HLS) ; l'origine `o13` est entièrement en panne.
- `server.mjs` : mock HLS (playlists avec ETag/Last-Modified/304, master/media/segments), compte requêtes, octets, statuts, 304, et le pic de requêtes simultanées par origine. Contrôle : `/__reset?scale=`, `/__stats`, `/__prepare/<N>`.
- `impl-baseline.mjs` : copie verbatim (types retirés) de la logique de `web/src/scripts/prisme.ts` (parseM3u, mapCategory, isStreamAlive, filterUniqueCandidates, mergeUniqueChannels, filterAliveCandidates, fetchTextWithTimeout, loadPackById, saveCustomChannels) ; chaque écart est marqué `BENCH:`.
- `one.mjs` : une mesure dans un processus neuf (RSS/CPU propres) : passe à froid + passe « reload » (même catalogue, pack rouvert).
- `run.mjs` : orchestre serveur + mesures, écrit `results-*.json` et `results-*.md`, arrête le serveur.

## Contrat d'une implémentation
`export function configure({ api, timeScale, batchSize, hooks })`, `export function reset()`, `export async function loadPack(presets)`.
Hooks : `mark('ingested'|'checked'|'merged')`, `onRender(count)` (TTFC = premier rendu avec ≥ 1 chaîne), `onCheck(url, alive, ms)`, `onParsed(channels)`, `onCandidates(collected, candidates)`, `onPersist(bytes)`.

## Mesuré vs extrapolé
- Les temps en secondes du tableau sont « équivalent réel » = mesuré / scale ; la ligne `scale 1` (500 chaînes) valide le facteur.
- `ingest ms` (téléchargement + parsing) est mesuré en vrai, non mis à l'échelle (loopback : pas de latence réseau).
- Avec `limit 500` par source, la phase de vérification plafonne à ~2 500 flux quel que soit N : c'est le comportement réel. La colonne « uncapped » est **extrapolée** (= lots nécessaires pour toutes les URL distinctes × durée moyenne mesurée d'un lot / scale).
- Non modélisés : rendu DOM, limite navigateur de 6 connexions par hôte (HTTP/1.1, critique si `/api/proxy` est actif), proxy, IndexedDB réel (approché par `structuredClone`).

## Scénarios complémentaires
```
node conc.mjs --size 5000 --throttle 4      # barrière batch 16/8 vs pool (G=8/16/32 × P=1/2/4/∞), mock en 429 si > 4 en vol/origine
node run.mjs --sizes 5000 --batches 16 --real "" --no-reload --down-source 2 --out results-source-down.json   # une playlist ne répond jamais
```
Le pool distribue dans l'ordre des playlists en sautant les origines saturées. Un 429 est compté « mort » par le check actuel (faux négatif).

## Banc navigateur (`browser.mjs`)
Mesure le build réel du lecteur dans Chromium headless : temps jusqu'à la première carte (TTFC), tas JS après GC, écouteurs, cartes, `<video>`, nœuds DOM, recherche, et l'ajout d'un pack (requêtes, pic en vol, pic par origine, octets reçus).
Tout le réseau externe est simulé par `page.route` (`https://mock.test/**`) : aucun fournisseur réel n'est appelé.

```
cd web && npm run build:interne && cd ../tools/iptv-bench
npm i --no-save playwright && npx playwright install chromium-headless-shell
node browser.mjs ../../web/dist-interne after 500,5000,20000,50000 500     # tailles en cache + pack de 500
```
`PLAYWRIGHT_FROM` (package.json qui installe Playwright) et `PW_CHROMIUM` (exécutable) permettent d'utiliser une installation existante.
Résultats : `browser-<label>.json`. Lecture des chiffres : `docs/architecture/pipeline-iptv.md`.
