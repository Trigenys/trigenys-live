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

## Promouvoir une chaîne

1. Obtenir l'accord de diffusion de la chaîne (REQ-10, RAID R-01).
2. Copier son entrée dans `android/data/src/main/assets/catalogue/channels.json`, compléter `languages` et `genres` si besoin, passer `active` à `true`.
3. Ouvrir une PR.

## Tests

```bash
python -m unittest discover -s tools/catalogue-import/tests
```

La validation par le schéma s'exécute si `jsonschema` est installé, sinon le test est ignoré.
