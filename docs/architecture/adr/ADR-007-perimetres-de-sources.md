# ADR-007 : Trois périmètres de sources, et lecteur Prisme interne

- Statut : **acceptée** (2026-12-11, arbitrage DEC-02)
- Décideur : product owner
- Contexte : le lecteur web `/prisme` agrège des listes publiques dont les droits ne sont pas démontrés, et son serveur exposait un proxy ouvert

## Décision

1. **Trois périmètres :**

| Périmètre | Sources admises | Où |
|---|---|---|
| Découverte et qualification interne | listes publiques, sources sans droits démontrés | poste du développeur uniquement |
| Test | contenus autorisés, fixtures et mocks | bancs, CI |
| Catalogue commercial publiable | chaînes `AUTHORIZED` au registre (ADR-005) | build public, applications |

2. **Le lecteur `/prisme` est un outil interne.**
   - La page vit dans `web/src/internal/` et n'est construite que par `npm run dev:interne` ou `npm run build:interne` (variable `PRISME_INTERNAL=1`).
   - Le build public ne la contient pas. La CI le vérifie : aucune URL de source dans `dist`.
3. **Pas de proxy ouvert.**
   - `/api/proxy` n'est servi que par `web/server.mjs`, en local, et seulement aux requêtes venues de la boucle locale sans en-tête de relais.
   - Il n'accepte que des adresses publiques (garde SSRF `web/safe-upstream.mjs`) et ne pose aucun en-tête CORS.
   - Aucun proxy n'est exposé publiquement.
4. **Scrapers.** Les sources obtenues par extraction de sites tiers ne s'activent que par variable d'environnement locale et n'entrent jamais dans un build ni dans un runtime public.
5. **Les capacités restent.** Les catégories Sports et Animés et les adaptateurs de sources sont des capacités techniques. On retire des sources, pas des capacités : une catégorie sera publiée dès qu'elle aura une chaîne autorisée.

## Options écartées

- **Supprimer Sports et Animés.** Cela retire une capacité légitime à cause d'une source.
- **Garder `/prisme` public avec un avertissement.** C'est une diffusion sans droits.

## Conséquences

- Tout nouvel ajout de source passe par l'un des trois périmètres. Le passage au périmètre commercial exige une entrée `AUTHORIZED` au registre.
- La garde CI ne repère que des sources connues par leur nom. Le filtre du registre (ADR-005) reste le vrai contrôle pour le catalogue publié.
