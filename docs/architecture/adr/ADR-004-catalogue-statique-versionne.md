# ADR-004 : Catalogue statique, versionné et découpé, publié par Cloudflare Pages

- Statut : **acceptée** (2026-12-11, arbitrage DEC-01)
- Décideur : product owner
- Contexte : audit du pipeline IPTV (`docs/architecture/pipeline-iptv.md`), architecture B

## Contexte

Le lecteur web télécharge et vérifie lui-même toutes les sources à chaque visite. À 50 000 entrées, cela coûte des minutes et sollicite chaque fournisseur une fois par utilisateur. Aucun contrôle des droits n'a lieu avant l'affichage, et un retour arrière est impossible.

## Décision

1. **Import.** Le catalogue est produit hors ligne par `tools/catalogue-import`, qui est réutilisé et non remplacé.
   - Il suit un cycle `plan` puis `--apply`, idempotent : un second `apply` sans changement n'écrit rien.
   - L'ingestion est incrémentale (ETag / Last-Modified par source). Une source en échec garde sa dernière version valide et le signale ; elle ne vide pas le catalogue.
2. **Modèle.** Quatre notions séparées :
   - `Channel` : l'identité éditoriale ;
   - `Stream` : un point de lecture, une chaîne pouvant en avoir plusieurs ;
   - `HealthObservation` : la santé observée, datée, jamais dans le catalogue publié ;
   - `DistributionRights` : voir ADR-005.
3. **Publication.**
   - Seul le résultat filtré par le registre des droits est publié, versionné dans Git.
   - Le build Pages le sert sous `/catalogue/v<N>/<catégorie>-<page>.json`, fichiers immuables (`Cache-Control: immutable` ; révisé : versions adressées par leur contenu et `max-age=300`, voir « Publication automatisée »), avec un pointeur `/catalogue/current.json` servi `no-cache`.
   - Un déploiement Pages est atomique : le pointeur et les fichiers changent ensemble.
4. **Clients.**
   - Ils lisent `current.json`, puis seulement la catégorie affichée (chargement progressif).
   - Le build garde les K versions précédentes (K = 2) pour les clients encore ouverts. Sur un 404, le client relit `current.json`.
5. **Retour arrière.** C'est une **republication** (roll-forward) : un ancien instantané est repassé par le registre des droits **en vigueur**, puis publié comme nouvelle version.
   - Le retour arrière natif de Pages est interdit pour le catalogue, car il restaurerait tel quel un contenu révoqué depuis.
   - Il ne reste permis que pour le code du site, et seulement si le registre n'a pas changé depuis le déploiement visé.
6. **Pas de nouvelle infrastructure.** Ni base de données, ni microservice, ni file de messages.

## Faits vérifiés sur Cloudflare Pages

Source : documentation officielle, consultée le 2026-12-11.

- Les déploiements sont atomiques.
- Le retour arrière vise n'importe quel déploiement de production non supprimé. Les 100 plus récents et ceux de moins de 30 jours sont conservés ; les déploiements de prévisualisation ne sont pas des cibles.
- Limites : 20 000 fichiers par déploiement, 25 Mio par fichier, 100 règles dans `_headers`.
- Un retour arrière restaure le déploiement entier, contenus compris. D'où le point 5.

## Mise en œuvre (2026-12-12)

- Commande `rights.py release` ([release.py](../../../tools/catalogue-import/release.py), tests [test_release.py](../../../tools/catalogue-import/tests/test_release.py)). Elle reprend le filtrage d'ADR-005 (`build_public` : registre, cible stricte, contrôle des fuites, schéma) puis écrit `web/public/catalogue/`.
- Découpage par genre (`genres` du schéma), en pages de `pageSize` chaînes (200). Chaque page est un document `channels.schema.json` complet.
- `current.json` porte la version, une empreinte SHA-256 du contenu et la liste des pages par genre. Même empreinte : aucune écriture.
- Ordre d'écriture : `v<N>/` dans `.v<N>.tmp/` puis renommage, puis pointeur atomique, puis retrait des versions au-delà de K = 2. Les deux publications interrompues (pendant l'écriture des pages, avant le pointeur) sont testées : le pointeur vise toujours une version complète.
- Cache (révisé au second lot : `max-age=300`, versions adressées par leur contenu) : `web/public/_headers` (`immutable` sur `/catalogue/*`, détaché puis `no-cache` sur `current.json`, conformément à la documentation Pages sur les règles cumulées).
- Volume : 50 000 chaînes donnent 385 fichiers par version, soit environ 1 200 avec les deux versions conservées, pour une limite de 20 000.

Restent hors de cette étape :
- le lecteur web et Android qui lisent `current.json` (le lecteur `prisme.ts` n'est pas modifié tant que la coordination en cours n'est pas close) ;
- le build quotidien planifié ;
- l'ingestion par ETag (étape 4) ;
- le contrôle géographique des visiteurs et la purge des caches ;
- le retrait immédiat d'une révocation. Le pointeur ne vise plus la chaîne dès la publication suivante, mais les K versions conservées restent accessibles par leur URL jusqu'à ce que K autres publications les retirent. En cas d'urgence, il faut supprimer ces dossiers avant le déploiement.

Tant que ces points ne sont pas faits, aucune publication commerciale ne repose sur cette sortie.

Les points 2 à 5 de cette liste sont traités ou requalifiés dans la section suivante.

## Publication automatisée (2026-12-12, second lot)

### Identité des versions : adressage par contenu

Le numéro `v<N>` lu dans le pointeur ne tient pas dans un checkout propre : si le pointeur et les dossiers ne sont pas dans Git, la CI repart de `v1`, et la même URL immuable sert un autre contenu. Deux options comparées :

| | Compteur persisté | Adressage par contenu (retenu) |
| --- | --- | --- |
| État à garder | le compteur, hors CI (fichier commité, variable, stockage) | aucun |
| Checkout propre | sûr seulement si l'état persisté est à jour | sûr par construction |
| Publications concurrentes | deux exécutions peuvent prendre le même numéro | même contenu, même adresse ; contenus différents, adresses différentes |
| Retour arrière, mêmes droits | nouveau numéro, mêmes octets | même adresse, aucune écriture |
| Coût | une écriture et un verrou par publication | un SHA-256 des pages |

La version est `v` + 16 caractères hexadécimaux du SHA-256 des pages et de la mention de cible (`notice`). La mention entre dans l'identité : un catalogue vide pour `CM` et un catalogue vide pour `SN` n'ont pas la même adresse. 64 bits suffisent : la collision entre deux versions retenues est négligeable, et une collision ne pourrait de toute façon réutiliser qu'une adresse déjà retirée.

### Cas qualifiés (tests [test_release.py](../../../tools/catalogue-import/tests/test_release.py))

| Cas | Comportement |
| --- | --- |
| Checkout propre | aucune donnée persistée nécessaire ; un contenu différent n'a jamais la même URL |
| Publications concurrentes | verrou `.release.lock` (création exclusive), code de sortie 3, et groupe de concurrence `catalogue-publication` en CI ; le plan ne prend pas le verrou |
| Interruption pendant l'écriture ou avant le pointeur | le pointeur vise l'ancienne version complète ; la reprise réutilise le dossier, les restes `.v*.tmp` sont nettoyés, le verrou est relâché |
| Interruption après le pointeur | la version précédente reste sur disque ; la publication suivante la retire comme orpheline |
| Fichiers manquants ou altérés | une page modifiée ou absente invalide la version (empreinte recalculée) : version courante réécrite, version précédente retirée ; un `current.json` illisible entraîne une republication complète |
| Rétention | seules les versions réellement publiées (historique du pointeur) occupent les `keep` places ; les dossiers orphelins, y compris l'ancien format `v<N>`, sont retirés |
| Retour arrière | `release` de l'ancien instantané, refiltré par le registre en vigueur : un flux révoqué depuis n'y revient pas |
| Révocation | une version précédente qui porte un flux qui n'est plus autorisé est retirée à la publication suivante, pas seulement du pointeur |

### Révocation : ce que chaque niveau garantit

Retirer une chaîne du pointeur ne la révoque pas : ses pages restent servies par leur URL. Chaque niveau est qualifié séparément.

| Niveau | Mécanisme | Délai maximal | Automatique ? |
| --- | --- | --- | --- |
| Pointeur | version suivante sans le flux | publication suivante | oui |
| Anciennes versions dans le déploiement courant | retirées dès qu'elles portent un flux révoqué | même publication | oui |
| Anciens déploiements Pages | chaque déploiement garde une URL propre (`<hash>.<projet>.pages.dev`) jusqu'à sa suppression ; Pages en conserve au moins 30 jours et les 100 plus récents | jusqu'à suppression | **non** : suppression par l'API Cloudflare ou le tableau de bord, voir le [runbook](../../operations/revocation-catalogue.md) |
| Cache CDN | non documenté pour Pages (la documentation ne décrit l'invalidation par déploiement que pour Workers) ; un fichier retiré n'est plus servi par le déploiement courant | non vérifié : à mesurer sur le premier déploiement réel | non ; purge de zone manuelle si un domaine personnalisé est en place (runbook) |
| Cache navigateur | `max-age=300` sur `/catalogue/*`, `no-cache` sur le pointeur | 5 minutes après le déploiement | oui |
| Expiration contractuelle | R9 : un flux doit rester autorisé `horizonDays` (2) jours après l'évaluation ; publication quotidienne | absorbé par l'horizon tant qu'une publication réussit chaque jour | oui, si la PR quotidienne est fusionnée |
| Contrôle territorial | impossible sur Pages statique : chaque fichier est servi au monde entier | — | R9 refuse toute entrée qui n'est pas `*` sans restriction territoriale (`TERRITORY_NOT_ENFORCEABLE`) |
| Restrictions imposées par le fournisseur | inscrites au registre (`restrictions`), filtrées à chaque publication | publication suivante | oui pour celles qui sont modélisées ; une restriction non modélisable (DRM, jeton signé, contrôle d'âge) bloque la publication commerciale de la chaîne |

Délai maximal d'une révocation dans le déploiement courant : fusion de la PR du registre, exécution du workflow (déclenchée par le push), fusion de la PR de publication, build Pages, puis 5 minutes de cache navigateur, plus le cache edge tant qu'il n'est pas mesuré. Les étapes humaines dominent ; le runbook les décrit. Les anciens déploiements Pages restent le seul accès résiduel tant qu'ils ne sont pas supprimés.

**Cache immuable d'un an abandonné.** Il rendait un fichier révoqué lisible un an dans les navigateurs qui l'avaient chargé. Les requêtes de fichiers statiques Pages sont gratuites et illimitées (documentation Cloudflare, tarification Pages Functions, consultée le 2026-12-12) : `max-age=300` ne coûte que des revalidations.

**Garde commerciale.** Une entrée dont le contrat exige plus que ces garanties (géorestriction, révocation garantie en moins de 5 minutes, effacement des déploiements anciens dans un délai contractuel, DRM) n'est pas publiable commercialement sur cette sortie. R9 bloque les cas modélisés ; les autres sont refusés à l'enregistrement de l'autorisation.

### Automatisation

[catalogue-sync.yml](../../../.github/workflows/catalogue-sync.yml) : tous les jours à 04:17 UTC, à chaque push sur `main` qui modifie le registre ou le catalogue promu, et à la demande (révocation urgente).

1. Valide le registre.
2. Ingestion incrémentale des sources si la variable de dépôt `CATALOGUE_INGEST` vaut `true` (désactivée par défaut : aucun appel réel aux fournisseurs). Son état passe par le cache Actions, son rapport par un artefact. Elle ne publie rien : la promotion reste humaine (ADR-002).
3. `rights.py release` du catalogue promu, avec la monétisation de la variable `CATALOGUE_MONETIZATION`. Sans cette variable, rien n'est publié : c'est un choix commercial, il n'est pas supposé.
4. Catalogue autorisé inchangé : aucune écriture, aucune PR, aucun déploiement. Sinon, une PR sur la branche `catalogue/release-<version>` (relancer retrouve la même) ; les PR de versions plus anciennes sont fermées.

Brique AppFactory : aucune primitive de synchronisation de catalogue ; le workflow n'utilise que les actions déjà épinglées par SHA dans le dépôt.

### Coûts estimés

| Poste | Estimation | Limite gratuite |
| --- | --- | --- |
| Minutes CI | environ 1 min par exécution, 30 à 40 par mois | 2 000 min par mois (dépôt privé) |
| Téléchargements | ingestion désactivée : 0 ; activée : une requête conditionnelle par source et par jour, quelques Kio en 304 | — |
| Stockage Git | une version par changement autorisé ; 0 aujourd'hui (registre vide), jusqu'à environ 28 Mio par version à 50 000 chaînes | historique du dépôt |
| Cache et artefacts Actions | état de synchronisation (taille des listes sources), rapports conservés 30 jours | 500 Mo d'artefacts, 10 Go de cache |
| Déploiements Pages | un par PR de publication fusionnée, 30 par mois au plus | 500 builds par mois |

### Limites résiduelles

- Les anciens déploiements Pages ne sont pas supprimés automatiquement : il faudrait un jeton API Cloudflare dans la CI. Manuel tant que le besoin n'est pas démontré (runbook).
- La PR de publication attend une fusion humaine. Une PR ouverte par `GITHUB_TOKEN` ne déclenche pas les autres workflows.
- Si aucune publication n'est fusionnée pendant plus de `horizonDays` jours, une autorisation peut expirer alors que la version servie la contient encore.
- Un verrou laissé par une exécution tuée localement bloque les suivantes (code 3) ; on le retire à la main après avoir vérifié qu'aucune publication ne tourne. En CI, chaque exécution part d'un checkout propre.
- L'historique Git grandit d'une version par changement ; à réexaminer (R2, ou Pages Direct Upload) si le volume devient gênant.

## Options écartées

- **Client seul (A).** Pas de contrôle des droits, charge répétée sur les fournisseurs, pas de retour arrière.
- **Backend et base dédiés (C).** Exploitation et coût sans besoin démontré au volume visé : le catalogue commercial ne contiendra que les chaînes autorisées.
- **Catalogue dans R2 ou KV.** Possible plus tard si la taille dépasse les limites de Pages. Ce n'est pas le cas aujourd'hui.

## Conséquences

- Il faut écrire la sortie `v<N>/` et `current.json` dans `catalogue-import`, avec un test de publication interrompue (aucun pointeur vers une version incomplète).
- Points à qualifier avant le lecteur public : retour arrière effectif, cohérence des caches, publication interrompue, coût réel (voir `pipeline-iptv.md`, section 6).
- L'application territoriale reste ouverte (ADR-005).
