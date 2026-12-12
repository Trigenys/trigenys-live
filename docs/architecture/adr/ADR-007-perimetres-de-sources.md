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
   - Les deux artefacts sont séparés physiquement : `dist/` (public, seul publié par Cloudflare Pages) et `dist-interne/` (local). Le build interne échoue si `CF_PAGES` est défini.
   - La CI vérifie la structure du build public avec `npm run verify:perimetre`. Les éléments interdits sont dérivés des sources internes : route `prisme/`, marqueur `prisme-perimetre`, routes `/api/*` du serveur local, hôtes des sources internes et fichiers serveur. Un contrôle positif sur `dist-interne/` prouve que les détecteurs fonctionnent.
3. **Pas de proxy ouvert.**
   - `/api/proxy` n'est servi que par `web/server.mjs`, en local, et seulement aux requêtes venues de la boucle locale sans en-tête de relais.
   - Il n'accepte que des adresses publiques (garde SSRF `web/safe-upstream.mjs`) et ne pose aucun en-tête CORS.
   - Le serveur ne répond qu'à ses propres noms d'hôte (anti DNS rebinding, 421 sinon). L'API exige la boucle locale, sans `Origin` étranger ni `Sec-Fetch-Site` intersite (`web/local-guard.mjs`).
   - Le proxy ne relaie que des types inertes : vidéo, audio, image hors SVG, JSON, texte brut, VTT, octets bruts. Le HTML, le SVG, le XML et les scripts sont refusés (415). Chaque réponse relayée porte `nosniff` et `CSP: sandbox`.
   - Budgets : manifeste 2 Mo, corps JSON 20 Mo, API tierces 10 s, inactivité amont 8 s, contrôle de flux 4 s, 5 redirections au plus, chacune revalidée. Les segments média ne sont pas plafonnés en taille : ils s'arrêtent à l'inactivité ou à la fermeture du client.
   - Aucun proxy n'est exposé publiquement.
4. **Scrapers.** Les sources obtenues par extraction de sites tiers ne s'activent que par variable d'environnement locale et n'entrent jamais dans un build ni dans un runtime public.
5. **Les capacités restent.** Les catégories Sports et Animés et les adaptateurs de sources sont des capacités techniques. On retire des sources, pas des capacités : une catégorie sera publiée dès qu'elle aura une chaîne autorisée.

## Options écartées

- **Supprimer Sports et Animés.** Cela retire une capacité légitime à cause d'une source.
- **Garder `/prisme` public avec un avertissement.** C'est une diffusion sans droits.

## Conséquences

- Tout nouvel ajout de source passe par l'un des trois périmètres. Le passage au périmètre commercial exige une entrée `AUTHORIZED` au registre.
- La garde CI couvre ce que les sources internes déclarent. Une source écrite ailleurs que dans `src/internal/`, `src/scripts/prisme.ts` ou `src/data/prisme.ts` lui échapperait. Le filtre du registre (ADR-005) reste le vrai contrôle pour le catalogue publié.
- **APK publié (audit du 2026-12-11, release v0.3.0) : conforme au périmètre test.** Son catalogue embarqué (`assets/catalogue/channels.json`) porte `demo=true`. Il compte 10 chaînes fictives, servies par des flux de test publics (`devstreaming-cdn.apple.com`, `test-streams.mux.dev`). Aucun hôte de source interne ne figure dans le code compilé. Seul autre accès réseau : la vérification de mise à jour (`sync.flux.trigenys.com`). Une garde équivalente sur le build Android reste à ajouter quand l'application consommera le catalogue publié (ADR-004, étape 3).
