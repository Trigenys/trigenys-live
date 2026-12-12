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
   - Le build Pages le sert sous `/catalogue/v<N>/<catégorie>-<page>.json`, fichiers immuables (`Cache-Control: immutable`), avec un pointeur `/catalogue/current.json` servi `no-cache`.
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
- Cache : `web/public/_headers` (`immutable` sur `/catalogue/*`, détaché puis `no-cache` sur `current.json`, conformément à la documentation Pages sur les règles cumulées).
- Volume : 50 000 chaînes donnent 385 fichiers par version, soit environ 1 200 avec les deux versions conservées, pour une limite de 20 000.

Restent hors de cette étape :
- le lecteur web et Android qui lisent `current.json` (le lecteur `prisme.ts` n'est pas modifié tant que la coordination en cours n'est pas close) ;
- le build quotidien planifié ;
- l'ingestion par ETag (étape 4) ;
- le contrôle géographique des visiteurs et la purge des caches ;
- le retrait immédiat d'une révocation. Le pointeur ne vise plus la chaîne dès la publication suivante, mais les K versions conservées restent accessibles par leur URL jusqu'à ce que K autres publications les retirent. En cas d'urgence, il faut supprimer ces dossiers avant le déploiement.

Tant que ces points ne sont pas faits, aucune publication commerciale ne repose sur cette sortie.

## Options écartées

- **Client seul (A).** Pas de contrôle des droits, charge répétée sur les fournisseurs, pas de retour arrière.
- **Backend et base dédiés (C).** Exploitation et coût sans besoin démontré au volume visé : le catalogue commercial ne contiendra que les chaînes autorisées.
- **Catalogue dans R2 ou KV.** Possible plus tard si la taille dépasse les limites de Pages. Ce n'est pas le cas aujourd'hui.

## Conséquences

- Il faut écrire la sortie `v<N>/` et `current.json` dans `catalogue-import`, avec un test de publication interrompue (aucun pointeur vers une version incomplète).
- Points à qualifier avant le lecteur public : retour arrière effectif, cohérence des caches, publication interrompue, coût réel (voir `pipeline-iptv.md`, section 6).
- L'application territoriale reste ouverte (ADR-005).
