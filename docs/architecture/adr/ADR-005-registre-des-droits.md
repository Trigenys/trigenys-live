# ADR-005 : Registre des droits de distribution

- Statut : **acceptée** (2026-12-11, arbitrage DEC-03)
- Décideur : product owner
- Contexte : aucune source actuelle n'a de droits démontrés ; ADR-004 publie un catalogue filtré

## Contexte

Une chaîne ne peut être publiée que si son ayant droit l'autorise, pour le territoire, la plateforme et l'usage visés. Le dépôt n'a aujourd'hui aucune trace structurée de ces autorisations.

## Décision

1. **Forme.** Un registre léger, structuré et versionné dans Git : `catalogue/rights/registry.json`, validé par un schéma JSON. Aucune infrastructure nouvelle.
2. **Une entrée par couple fournisseur × chaîne**, avec les champs suivants :

| Champ | Contenu |
|---|---|
| `rightsHolder` | identité de l'ayant droit |
| `provider`, `channelId` | fournisseur du flux, chaîne visée |
| `proof.kind` | `contract`, `holder-authorization`, `open-licence` ou `official-terms` |
| `proof.ref` | référence de la preuve (jamais le document confidentiel lui-même) |
| `territories` | codes ISO 3166-1 autorisés, ou `["*"]` |
| `platforms` | `web`, `android`, … |
| `modes` | `live`, `replay`, `preview`, … |
| `monetization` | conditions (gratuit, publicité, abonnement, interdit) |
| `validFrom`, `validUntil` | dates de validité |
| `restrictions` | restrictions contractuelles, en texte |
| `status` | `UNKNOWN`, `PENDING`, `AUTHORIZED`, `RESTRICTED`, `EXPIRED`, `REVOKED`, `DENIED` |
| `lastVerifiedAt` | date de dernière vérification |

3. **Règle de publication.** Une chaîne est publiée pour une cible (territoire, plateforme, mode) seulement si toutes ces conditions tiennent :
   - le statut est `AUTHORIZED`, ou `RESTRICTED` avec la cible dans le périmètre autorisé ;
   - la date du build est dans `[validFrom, validUntil]`, l'expiration étant calculée au build et non saisie ;
   - le territoire, la plateforme et le mode visés sont couverts.
   Tout autre cas exclut la chaîne. L'absence d'entrée vaut `UNKNOWN`.
4. **Confidentialité.**
   - Les contrats restent hors du dépôt public : le registre ne porte que `proof.ref`.
   - Le catalogue publié ne contient que les métadonnées nécessaires à la lecture.
5. **Révocation et expiration.**
   - Elles s'appliquent à chaque publication, y compris une republication d'un ancien instantané (ADR-004, point 5) : aucun retour arrière ne réintroduit un contenu révoqué ou expiré.
   - Un build quotidien planifié republie pour que les expirations prennent effet sans action humaine.
6. **Preuve inventée interdite.** Une information juridique ou commerciale manquante reste `UNKNOWN`. Elle n'est jamais complétée par hypothèse.

## Options écartées

- **Tableur partagé.** Ni versionné, ni validé, ni lisible par le build.
- **Base de données de droits.** Pas de besoin démontré au volume visé.

## Conséquences

- Il faut ajouter le schéma, le validateur et le filtre dans `tools/catalogue-import`. Les tests couvrent chaque statut, une expiration à la date du build, un territoire hors périmètre et une republication après révocation.
- Le registre étant vide, le catalogue public est vide tant qu'aucune chaîne n'est `AUTHORIZED`.
- **Territoire initial : Cameroun (`CM`).** C'est le seul périmètre commercial de départ. Le build public est donc un build `CM` unique, sans infrastructure supplémentaire. Une chaîne n'est publiée que si son autorisation couvre `CM`.
- **Extension internationale, non décidée.** Un site statique ne connaît pas le pays du visiteur. Une Pages Function légère qui lit le pays de la requête ne sera étudiée que lorsqu'un second territoire le justifiera.

## Mise en œuvre (2026-12-12)

Fichiers : [registry.json](../../../catalogue/rights/registry.json), [registry.schema.json](../../../catalogue/rights/registry.schema.json), moteur [rights.py](../../../tools/catalogue-import/rights.py), tests [test_rights.py](../../../tools/catalogue-import/tests/test_rights.py). Procédure d'exploitation : [droits-enregistrer-une-autorisation.md](../../operations/droits-enregistrer-une-autorisation.md).

**Modèle.** Un fournisseur se reconnaît à l'hôte de l'URL du flux (`providers[].streamHosts`, exact ou `*.suffixe`). Une entrée porte sur un couple fournisseur × chaîne. Sa liste `streams` optionnelle (empreintes SHA-256 tronquées des URL, commande `stream-id`) restreint l'autorisation à certains flux. Deux fournisseurs ne peuvent pas déclarer des hôtes qui se recouvrent (même hôte, hôte exact sous le joker d'un autre, jokers emboîtés) : le registre est refusé. Un domaine de CDN partagé (`rights.sharedCdnDomains` dans `config.json`) ne prouve pas l'identité d'un fournisseur : joker interdit, hôtes exacts seulement, et seule une entrée qui liste le flux dans `streams` vaut. Une restriction n'accepte que les valeurs de son type (`territory` : code ISO en majuscules ; `platform`, `mode`, `monetization` : valeurs du schéma) ; une valeur inconnue fait refuser le registre. Une entrée `AUTHORIZED`, `RESTRICTED` ou `REVOKED` sans preuve, sans périmètre ou sans dates est refusée par le schéma. Le registre entier est alors refusé et rien n'est publié.

**Décision.** Elle porte sur (chaîne, URL, territoire, plateforme, mode, monétisation, date) et donne un code, un motif et la règle appliquée. Les règles sont évaluées dans cet ordre ; la première qui conclut l'emporte :

| Règle | Condition | Code |
|---|---|---|
| R1 | URL avec identifiants ou paramètre de jeton | `URL_CREDENTIALS` |
| R2 | hôte inconnu du registre | `UNKNOWN_SOURCE` |
| R3 | aucune entrée pour ce fournisseur et cette chaîne | `NO_RIGHTS_ENTRY` |
| R4 | aucune entrée ne couvre ce flux ; sur un CDN partagé, aucune entrée ne l'épingle dans `streams` | `STREAM_NOT_COVERED`, `SHARED_HOST_UNPINNED` |
| R5 | une entrée `DENIED` couvre la cible : territoire, plateforme, mode et monétisation ; un champ absent couvre tout ; ses dates ne bornent pas le refus | `DENIED_BY_HOLDER` |
| R6 | une entrée `REVOKED` couvre la cible : elle éteint toute autorisation commencée au plus tard à `revokedAt` | `REVOKED` |
| R7 | une entrée `AUTHORIZED` ou `RESTRICTED` est en vigueur et couvre la cible | `ALLOWED` |
| R8 | sinon, le motif le plus grave, puis l'identifiant d'entrée le plus petit | `EXPIRED`, `NOT_YET_VALID`, `RESTRICTION_APPLIES`, `MONETIZATION_NOT_ALLOWED`, `MODE_NOT_COVERED`, `PLATFORM_NOT_COVERED`, `TERRITORY_NOT_COVERED`, `RIGHTS_PENDING`, `RIGHTS_UNKNOWN` |

**R9, publication versionnée seulement (`release`, ADR-004).** Un flux `ALLOWED` est encore refusé si la publication ne peut pas tenir le contrat : l'entrée ne couvre pas le monde entier sans restriction territoriale (`TERRITORY_NOT_ENFORCEABLE`, car Pages sert chaque fichier à tout visiteur), ou la décision n'est plus `ALLOWED` à la date + `horizonDays` (code de cette date-là, par exemple `EXPIRED`). `publish` n'applique pas R9.

Les dates `validFrom` et `validUntil` sont incluses, en jours UTC. La date d'évaluation est injectable (`--date`) ; par défaut, c'est le jour UTC courant. La monétisation est un paramètre obligatoire de la publication : aucun modèle commercial n'est supposé.

**Cycle de vie.** Acquisition : `PENDING`, puis `AUTHORIZED` avec preuve. Modification de périmètre : édition de l'entrée et événement `modified`. Expiration : automatique à la date, sans édition. Révocation anticipée : `REVOKED` et `revokedAt`. Renouvellement : nouvelle entrée dont `validFrom` est postérieur à la révocation. Conflits : R5, puis R6, puis R7. Un refus ou une révocation l'emporte sur toute autorisation qui chevauche son périmètre, quelles que soient les dates (choix prudent : lever un refus, c'est retirer l'entrée ou la passer à un autre statut, avec un événement). Une révocation éteint aussi une autorisation qui commence le jour même de `revokedAt`. Entre autorisations, une seule entrée effective suffit : les `restrictions` d'une entrée `RESTRICTED` ne s'appliquent qu'à elle et ne retirent rien à une autre entrée `AUTHORIZED` qui couvre la cible. Republication d'un ancien instantané ou retour arrière : `publish` de cet instantané, refiltré par le registre en vigueur.

**Publication.** `rights.py publish` produit `catalogue/public/<territoire>-<plateforme>-<mode>-<monétisation>.json`. Ce fichier n'a que des champs en liste blanche ; la provenance `source` et `nowPlaying` en sont retirés. Il est validé par `channels.schema.json` puis contrôlé contre toute fuite des données confidentielles du registre (`proof.ref`, `legalId`, notes) et contre les URL à identifiants : toute chaîne contenant `://`, logos compris, est contrôlée ; un logo porteur d'un jeton est retiré avant publication. La cible (`--territory`, `--platform`, `--mode`, `--monetization`, `--date`, comme `rights.target` dans `config.json`) est validée strictement contre le schéma : une valeur hors liste donne le code de sortie 2 et rien n'est écrit. Sans `--apply`, `publish` est un plan : il n'écrit ni le catalogue ni le rapport `--report` ; avec `--apply`, il écrit les deux. L'écriture est atomique et idempotente. Le catalogue de qualification interne n'est pas modifié.

**Garanties et limites.**
- Le filtre garantit qu'un artefact produit après une révocation ne contient plus la chaîne. Il ne retire pas ce qui est déjà servi. Les versions `v<N>/` conservées (ADR-004, K = 2), les caches CDN et navigateur et les clients hors ligne gardent l'ancien contenu jusqu'à leur expiration. Le délai effectif de retrait est donc : prochain build + durée de cache. Mise à jour (second lot ADR-004) : build quotidien planifié, retrait des versions qui portent un flux révoqué, cache de 5 minutes ; les anciens déploiements Pages restent à supprimer à la main (matrice de révocation d'ADR-004).
- Un build `CM` n'est pas un contrôle géographique des visiteurs : il dit seulement que le contenu publié est autorisé pour `CM`.
- La détection d'URL à identifiants est une heuristique : userinfo et noms de paramètres usuels (`token`, `key`, `Signature`…). Elle ne voit pas un jeton placé dans le chemin, dans le fragment ou sous un nom de paramètre anodin. Elle complète la revue humaine de chaque ajout au registre ; elle ne la remplace pas.
- Contrôle géographique des visiteurs, retrait des anciennes versions et purge des caches relèvent de la publication (ADR-004 et étape 3). Tant qu'ils ne sont pas en place, aucune publication commerciale ne peut s'appuyer sur ces garanties.
- Le registre est public dans le dépôt : il ne contient que des références de preuve. Les contrats sont archivés hors du dépôt.

**Performance.** Banc synthétique ([bench_rights.py](../../../tools/catalogue-import/bench_rights.py)), deux flux par chaîne, sept statuts en rotation, un tiers d'autorisations partielles, sans réseau. Machine de développement Windows, Python 3.14, jsonschema 4.26 :

| Chaînes | Validation du registre | Filtrage | Publiées |
|---:|---:|---:|---:|
| 5 000 | 1,8 s | 0,13 s | 1 430 |
| 20 000 | 7,4 s | 0,63 s | 5 715 |
| 50 000 | 19,0 s | 1,75 s | 14 286 |

Le temps croît linéairement. La validation par le schéma domine, ce qui est acceptable pour un build quotidien.
