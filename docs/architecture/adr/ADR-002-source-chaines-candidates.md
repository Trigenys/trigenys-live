# ADR-002 : Source des chaînes candidates

- Statut : **proposée** (en attente de validation du product owner)
- Décideur : product owner
- Contexte : le catalogue (ADR-001, point 3) est tenu à la main ; il faut une liste de chaînes et de flux réels à évaluer

## Contexte

Il faut trouver des chaînes à proposer (Cameroun et Afrique centrale d'abord, puis d'autres pays et des genres comme les télénovelas ou les dramas), sans serveur et sans publier de flux dont les droits ne sont pas établis (REQ-10).

## Décision

1. **Adopt** [dearbulut/iptv](https://github.com/dearbulut/iptv) (`online.m3u`, Unlicense) comme source par défaut. Ses flux sont lus chaque nuit et seuls ceux qui répondent sont gardés. Un outil maison, `tools/catalogue-import`, le transforme au format du catalogue.
2. L'outil écrit des **candidats** (`catalogue/candidates/`, hors Git, `active: false`). Il ne touche pas au catalogue publié. La promotion se fait à la main, par PR, après accord de la chaîne.
3. Les sources, pays, langues et correspondances de genres sont dans un fichier de configuration. Ajouter un pays ou une source ne demande pas de modifier le code.

## Options écartées

| Option | Pourquoi pas |
|---|---|
| iptv-org/api directement | Mêmes données d'origine, mais les flux n'y sont pas contrôlés (20 flux listés pour 120 chaînes camerounaises, sans état de fonctionnement) |
| Addons Stremio (NexoTV / joaosavi) | Ils n'ont pas de données propres : ils relaient iptv-org à l'exécution et demandent un serveur |
| Romaxa55/world_ip_tv | Contrôle quotidien comparable, mais aucune licence. Il sert seulement à recouper |
| Free-TV/IPTV | Ne garde que des chaînes gratuites et légales, mais n'a rien pour l'Afrique centrale |

## Conséquences

- Un flux « vérifié » répond depuis l'étranger. Ni sa disponibilité au Cameroun ni le droit de le diffuser ne sont garantis.
- Deux genres ont été ajoutés au schéma pour ne pas perdre les grandes chaînes : `generaliste` (catégories « General » et « Public ») et `divertissement` (« Entertainment », « Comedy », « Lifestyle », « Cooking »). Un genre `animes` regroupe l'anime japonais : la source le mélange aux dessins animés (« Animation », rangée dans `enfants`), la sélection `animes` le repère donc par le nom. Les catégories restantes sans équivalent (« Undefined », « Shop », « Auto », « Relax ») sont écartées et listées « à classer à la main ».
- Les flux en http ou qui exigent des en-têtes sont écartés, parce que le schéma impose https et que le lecteur n'envoie pas d'en-têtes particuliers.
