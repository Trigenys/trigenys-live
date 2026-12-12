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
