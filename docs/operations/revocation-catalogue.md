# Révoquer une chaîne du catalogue publié

Procédure quand un ayant droit retire son accord, ou quand un flux doit disparaître sans attendre. Principes et délais : [ADR-004](../architecture/adr/ADR-004-catalogue-statique-versionne.md), section « Révocation ». Retirer la chaîne du pointeur ne suffit pas : chaque niveau ci-dessous se traite.

## 1. Inscrire la révocation au registre

Dans [registry.json](../../catalogue/rights/registry.json), passer l'entrée à `REVOKED` avec `revokedAt` et un événement `revoked` (procédure d'écriture : [Enregistrer une autorisation](droits-enregistrer-une-autorisation.md)). Vérifier :

```bash
python tools/catalogue-import/rights.py validate
python tools/catalogue-import/rights.py decide <chaîne> <url> --monetization <modèle>   # attendu : REVOKED
```

Ouvrir la PR, la fusionner dans `main`.

## 2. Publier la version refiltrée

Le push sur `main` déclenche [Catalogue sync](../../.github/workflows/catalogue-sync.yml). Si besoin, le relancer à la main : onglet Actions, « Catalogue sync », « Run workflow », ou :

```bash
gh workflow run catalogue-sync.yml
```

Le workflow ouvre une PR `catalogue/release-<version>`. Elle retire la chaîne du pointeur **et** supprime toute version conservée qui porte le flux révoqué. La fusionner : Pages déploie. Les navigateurs gardent les anciennes pages 5 minutes au plus (`max-age=300`).

## 3. Supprimer les anciens déploiements Pages

Chaque déploiement Pages reste joignable par son URL propre (`<hash>.<projet>.pages.dev`) tant qu'il existe, contenu révoqué compris. Supprimer ceux qui ont servi la chaîne, sauf le déploiement de production courant :

- tableau de bord Cloudflare : Workers & Pages, projet, Deployments, menu du déploiement, « Delete deployment » ;
- ou API : `DELETE /accounts/{account_id}/pages/projects/{project}/deployments/{deployment_id}` avec un jeton limité à Pages (Edit), jamais commité ni journalisé.

Si un domaine personnalisé sert le site et qu'un fichier révoqué y reste visible, purger son URL dans le cache de la zone (Caching, Configuration, Custom Purge).

## 4. Vérifier

- `curl -sI https://<site>/catalogue/current.json` : la version publiée est la nouvelle.
- L'ancienne URL de version (`/catalogue/v<ancienne>/…`) répond 404 sur le site de production.
- Les URL des déploiements supprimés ne répondent plus.

Consigner la date de chaque étape dans l'événement `revoked` de l'entrée ou dans le ticket de la révocation.
