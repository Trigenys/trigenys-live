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

- `v<N>/<genre>-<page>.json` : pages de `pageSize` chaînes, chacune conforme à `channels.schema.json` ; une chaîne figure dans chacun de ses genres ;
- `current.json` : version, empreinte du contenu, et pour chaque genre son effectif et ses pages.

Ordre d'écriture : `v<N>/` complet (dossier temporaire puis renommage), puis le pointeur, puis le retrait des versions au-delà de `keep` (K = 2 précédentes). Une publication interrompue laisse le pointeur sur une version complète. Un contenu identique ne crée pas de version (« inchangé »). Un retour arrière est un `release` de l'ancien instantané : il crée une nouvelle version, refiltrée. Les en-têtes de cache sont dans [web/public/_headers](../../web/public/_headers) (`immutable` pour `v<N>/`, `no-cache` pour le pointeur). Code de sortie 2 si `rights.release` est invalide. À 50 000 chaînes et `pageSize` 200 : 385 fichiers par version, 77 Kio au plus par page, 0,6 s.

## Promouvoir une chaîne

Suivre [Enregistrer une autorisation de diffusion](../../docs/operations/droits-enregistrer-une-autorisation.md) : l'accord est inscrit au registre, puis la chaîne est publiée par `rights.py publish`. Tant que le catalogue public n'alimente pas l'application (étape 3 de la [feuille de route](../../docs/architecture/pipeline-iptv.md)), l'actif Android `channels.json` se met à jour à partir de cette sortie filtrée, et non du fichier candidat.

## Tests

```bash
pip install -r tools/catalogue-import/requirements.txt
python -m unittest discover -s tools/catalogue-import/tests
```
