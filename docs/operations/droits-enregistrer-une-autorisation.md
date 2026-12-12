# Enregistrer une autorisation de diffusion

Procédure pour inscrire au [registre des droits](../../catalogue/rights/registry.json) un accord obtenu d'un fournisseur ou d'un ayant droit (Amagi, SoFast, FAST Channels TV ou autre). Règles et limites : [ADR-005](../architecture/adr/ADR-005-registre-des-droits.md). Aucun code n'est modifié : seul le registre change, par une PR.

Commandes lancées depuis `tools/catalogue-import`, après `pip install -r requirements.txt`.

## 1. Avant d'écrire

- Il faut un accord **écrit** : un contrat, une autorisation de l'ayant droit, une licence ouverte ou des conditions publiques. Un échange oral ou un flux simplement accessible ne suffit pas : l'entrée reste `PENDING` ou `UNKNOWN`.
- Archiver la preuve **hors du dépôt**, dans l'espace documentaire contractuel. Lui donner une référence interne stable, par exemple `TRG-DROITS-2027-004`. Ne jamais mettre dans le registre le contrat lui-même, un lien vers lui, un prix ou une donnée personnelle. Le dépôt est lisible par toute l'équipe et la CI.
- Relever dans l'accord : l'ayant droit, les chaînes, les flux concernés, les territoires, les plateformes (`web`, `android`), les modes (`live`, `replay`, `preview`), la monétisation permise (`free`, `ads`, `subscription`), les dates de début et de fin et les restrictions. Un champ que l'accord ne précise pas ne se devine pas : demander au partenaire.

## 2. Déclarer le fournisseur (une fois)

Dans `providers`, avec les hôtes réels des URL de flux fournies par le partenaire :

```json
{ "id": "amagi", "name": "Amagi", "streamHosts": ["*.amagi.tv"] }
```

`*.amagi.tv` couvre `cdn.amagi.tv` mais pas `amagi.tv` lui-même. Deux fournisseurs ne peuvent pas avoir des hôtes qui se recouvrent : le registre serait refusé. Si le flux est servi par un CDN partagé (`cloudfront.net`, `akamaized.net`… liste `rights.sharedCdnDomains` de `config.json`), déclarer l'hôte exact, jamais un joker, et lister le flux dans `streams` de l'entrée (`rights.py stream-id <url>`) : sinon la décision est `SHARED_HOST_UNPINNED`.

## 3. Ajouter l'entrée

`channelId` est l'identifiant stable de la chaîne dans le catalogue. Pour n'autoriser que certains flux d'une chaîne, ajouter leurs empreintes :

```bash
python rights.py stream-id "https://cdn.exemple.tv/chaine/index.m3u8"
```

Exemple d'entrée (valeurs à remplacer par celles de l'accord) :

```json
{
  "id": "amagi-chaine-cm-2027",
  "provider": "amagi",
  "channelId": "chaine-cm",
  "status": "AUTHORIZED",
  "rightsHolder": { "name": "Nom légal de l'ayant droit" },
  "proof": { "kind": "contract", "ref": "TRG-DROITS-2027-004" },
  "territories": ["CM"],
  "platforms": ["web", "android"],
  "modes": ["live"],
  "monetization": ["free"],
  "validFrom": "2027-01-01",
  "validUntil": "2027-12-31",
  "lastVerifiedAt": "2027-01-02",
  "history": [
    { "date": "2026-11-20", "event": "requested", "by": "équipe contenus" },
    { "date": "2027-01-02", "event": "granted", "by": "équipe contenus", "note": "contrat signé, archivé" }
  ]
}
```

`validUntil: null` signifie sans date de fin, et seulement si l'accord le dit. Une clause limitative donne `RESTRICTED` avec `restrictions: [{"kind": "platform", "exclude": ["android"], "note": "..."}]`. Valeurs admises dans `exclude` : codes pays ISO en majuscules pour `territory`, `web`/`android` pour `platform`, `live`/`replay`/`preview` pour `mode`, `free`/`ads`/`subscription` pour `monetization` ; toute autre valeur fait refuser le registre.

## 4. Vérifier, puis ouvrir la PR

```bash
python rights.py validate
python rights.py decide chaine-cm "https://cdn.exemple.tv/chaine/index.m3u8" --monetization free
python rights.py publish <catalogue-de-qualification.json> --monetization free   # plan : n'écrit rien
```

`decide` affiche le code et la règle appliquée. Le plan liste ce qui serait publié et pourquoi le reste est écarté. Ouvrir ensuite une PR qui ne touche que le registre. La CI refuse un registre invalide. Le relecteur vérifie que la référence de preuve existe dans l'archive.

## 5. Faire évoluer une autorisation

| Situation | Action dans le registre |
|---|---|
| Vérification périodique | mettre à jour `lastVerifiedAt`, événement `verified` |
| Périmètre modifié par avenant | éditer les champs, événement `modified`, nouvelle référence de preuve |
| Fin de contrat | rien à faire : la chaîne sort à la date de `validUntil`. Passer ensuite en `EXPIRED` pour la lisibilité |
| Révocation anticipée | `status: REVOKED`, `revokedAt`, événement `revoked`. Fusionner et republier sans attendre |
| Renouvellement | nouvelle entrée avec un `validFrom` postérieur à la fin ou à la révocation, et sa propre preuve |
| Refus de l'ayant droit | entrée `DENIED`, en limitant au besoin `territories`, `platforms` et `modes` |

Après une révocation, le retrait n'est effectif qu'au prochain build publié, plus la durée des caches (ADR-005, garanties et limites). En cas d'urgence, republier immédiatement.
