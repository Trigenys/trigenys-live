# Import de chaînes candidates

Génère, à partir de listes M3U publiques, des fichiers de **chaînes candidates** au format du catalogue (`android/data/schema/channels.schema.json`). Il ne touche jamais au catalogue publié. Décision : [ADR-002](../../docs/architecture/adr/ADR-002-source-chaines-candidates.md).

```bash
python tools/catalogue-import/import_catalogue.py --list            # sélections disponibles
python tools/catalogue-import/import_catalogue.py cameroun dramas   # plan : ce qui changerait, sans écrire
python tools/catalogue-import/import_catalogue.py --apply cameroun  # écrit catalogue/candidates/cameroun.json
python tools/catalogue-import/import_catalogue.py --input liste.m3u # liste locale au lieu des sources
```

Python 3.10 ou plus, bibliothèque standard uniquement.

## Fonctionnement

- **Source** : `sources` dans [config.json](config.json). Par défaut, `online.m3u` de [dearbulut/iptv](https://github.com/dearbulut/iptv) : flux contrôlés chaque nuit, licence Unlicense. Toute liste M3U étendue convient.
- **Sélections** : un pays se filtre sur le pays d'enregistrement de la chaîne (`tvg-country`), pas sur le lieu où elle est visible. Une sélection combine `countries`, `languages` (codes après mapping), `groups` (catégorie de la source) et `nameMatches` (expression régulière sur le nom). `genres` force le genre ; `defaultGenres` sert quand la catégorie n'a pas d'équivalent.
- **Sortie** : `catalogue/candidates/<sélection>.json`, ignoré par Git. Chaque chaîne est à `active: false`. Chaque flux garde sa provenance dans `source`.
- **Écartés, avec le motif affiché** : flux en http, flux non HLS, flux qui exigent des en-têtes, chaînes sans langue, chaînes déjà publiées, et catégories sans genre Trigenys (listées « à classer à la main »).
- **Idempotent** : sortie triée et sans horodatage. Un second `--apply` sans changement en amont n'écrit rien.
- **Ingestion incrémentale** : avec `--apply`, chaque source est gardée dans `catalogue/candidates/.sync/<id>.m3u`, avec son `ETag`, son `Last-Modified` et son empreinte SHA-256 dans `state.json`. La lecture suivante envoie `If-None-Match` et `If-Modified-Since` ; une réponse 304 ou une empreinte identique compte comme « inchangée ». Les sources sont lues en parallèle (4 au plus), avec un délai de 60 s et deux nouvelles tentatives espacées (2 s puis 4 s) sur erreur réseau, 429 ou 5xx ; un 4xx n'est pas réessayé. Une source indisponible ou vide garde son dernier instantané valide. Sans instantané, rien n'est réécrit et le code de sortie vaut 1.
- **Qualification des flux** (ADR-006) : `rights.py qualify <catalogue> --monetization <m> [--apply]` vérifie la santé des seuls flux autorisés (états `ok`, `dead`, `geo`, `auth`, `incompatible`, `transient`), 32 requêtes au plus et 4 par hôte, et range les observations avec leur validité dans `catalogue/candidates/.sync/health.json` (empreintes d'URL, pas d'URL). Sans `--apply`, aucun appel réseau. `release --health` écarte les flux observés `dead` ou `incompatible` et encore valides ; 429, 5xx, délais, `geo` et `auth` ne retirent jamais rien.
- **Rapport** : `--report sync.json` (avec `--apply`) écrit, par source, le statut, le code HTTP, les octets, l'empreinte, les tentatives et la durée, et par sélection les ajouts, retraits et modifications.

## Registre des droits et catalogue public

`rights.py` filtre un catalogue de qualification par le [registre des droits](../../catalogue/rights/registry.json) ([ADR-005](../../docs/architecture/adr/ADR-005-registre-des-droits.md)). Une chaîne n'est publiée que si une autorisation couvre son flux, le territoire, la plateforme, le mode, la monétisation et la date. Tout le reste est refusé.

```bash
pip install -r tools/catalogue-import/requirements.txt              # jsonschema, obligatoire ici
python tools/catalogue-import/rights.py validate                    # registre conforme ? (aussi en CI)
python tools/catalogue-import/rights.py decide <chaîne> <url> --monetization free
python tools/catalogue-import/rights.py publish catalogue/candidates/cameroun.json --monetization free          # plan
python tools/catalogue-import/rights.py publish catalogue/candidates/cameroun.json --monetization free --apply  # écrit catalogue/public/
```

Cible par défaut : `rights.target` dans [config.json](config.json) (`CM`, `web`, `live`). `--date` fixe la date d'évaluation. Sans `--apply`, `publish` n'écrit rien, rapport compris ; avec `--apply`, il écrit le catalogue et, si `--report` est donné, les décisions sans URL. Codes de sortie : 1 si le registre est invalide ou si une fuite est détectée, 2 si la cible est hors liste (option ou `config.json`) ; rien n'est alors écrit. `rights.sharedCdnDomains` liste les CDN partagés, sur lesquels seul un flux épinglé dans `streams` est publiable. Banc : `python tools/catalogue-import/bench_rights.py`.

### Catalogue versionné servi par Pages (ADR-004)

```bash
python tools/catalogue-import/rights.py release <instantané.json> --monetization free          # plan
python tools/catalogue-import/rights.py release <instantané.json> --monetization free --apply  # écrit
```

`release` refiltre l'instantané par le registre en vigueur, puis écrit dans `rights.release.dir` (`web/public/catalogue/`) :

- `v<empreinte>/<genre>-<page>.json` : pages de `pageSize` chaînes, chacune conforme à `channels.schema.json` ; une chaîne figure dans chacun de ses genres. La version est `v` suivi des 16 premiers caractères hexadécimaux du SHA-256 des pages et de la mention de cible : même contenu, même adresse ; contenu différent, adresse différente, même depuis un checkout propre ;
- `current.json` : version, empreinte complète, versions précédentes conservées, et pour chaque genre son effectif et ses pages.

Ordre d'écriture : `v…/` complet (dossier temporaire puis renommage), puis le pointeur, puis le retrait des versions qui ne sont plus retenues. Une version précédente n'est retenue que si elle est présente, intacte, dans les `keep` (2) plus récentes, et si tous ses flux restent autorisés : une révocation retire aussi les anciennes versions à la publication suivante. Les dossiers orphelins sont retirés. Une publication interrompue laisse le pointeur sur une version complète et la suivante reprend. Un verrou `.release.lock` refuse une publication concurrente (code 3). Un contenu identique n'écrit rien (« inchangé »). Un retour arrière est un `release` de l'ancien instantané, refiltré par le registre en vigueur.

Garanties techniques exigées (R9) : un flux doit rester autorisé `horizonDays` (2) jours après la date d'évaluation, et son entrée doit couvrir le monde entier sans restriction territoriale, car Pages sert chaque fichier à tout visiteur. Cache : [web/public/_headers](../../web/public/_headers) (`max-age=300` pour les versions, `no-cache` pour le pointeur). Code de sortie 2 si `rights.release` est invalide. À 50 000 chaînes et `pageSize` 200 : 385 fichiers par version, 77 Kio au plus par page, 0,6 s.

Publication planifiée : [catalogue-sync.yml](../../.github/workflows/catalogue-sync.yml) (voir ADR-004, « Publication automatisée »).

## Promouvoir une chaîne

Suivre [Enregistrer une autorisation de diffusion](../../docs/operations/droits-enregistrer-une-autorisation.md) : l'accord est inscrit au registre, puis la chaîne est publiée par `rights.py publish`. Tant que le catalogue public n'alimente pas l'application (étape 3 de la [feuille de route](../../docs/architecture/pipeline-iptv.md)), l'actif Android `channels.json` se met à jour à partir de cette sortie filtrée, et non du fichier candidat.

## Tests

```bash
pip install -r tools/catalogue-import/requirements.txt
python -m unittest discover -s tools/catalogue-import/tests
```
