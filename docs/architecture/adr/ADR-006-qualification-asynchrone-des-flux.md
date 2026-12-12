# ADR-006 : Qualification asynchrone des flux

- Statut : **acceptée** (2026-12-11, arbitrage DEC-01)
- Décideur : product owner
- Contexte : mesures de `tools/iptv-bench`, détaillées dans `docs/architecture/pipeline-iptv.md`

## Contexte

Le lecteur vérifiait tous les flux avant d'afficher quoi que ce soit, par lots qui attendaient le plus lent, et retirait un flux sur un 429 ou un 5xx. Les mesures :
- 117 s avant la première carte d'un pack de 500 ;
- 70 flux sains perdus sur 5 000 dès qu'on augmente la concurrence sans limite par origine.

## Décision

1. **Affichage d'abord.** Les chaînes s'affichent tout de suite. La santé est vérifiée ensuite, sans bloquer, et ne fait que marquer ou trier.
2. **États.** Une observation vaut `ok`, `dead`, `geo`, `auth`, `incompatible`, `transient` ou `unknown`.
   - 429, 5xx et timeout donnent `transient`, jamais un retrait.
   - Un flux n'est déclaré mort que sur une réponse claire (404, 410, contenu non HLS).
3. **Concurrence.** Un pool global avec une limite par origine. Valeurs mesurées :
   - 32 en global et 4 par origine : 70 s pour 5 000 flux, contre 611 s par lots de 16, et aucun 429 ;
   - 6 derrière le proxy local, car le navigateur ouvre 6 connexions par hôte.
4. **Mémoire.** Les observations sont rangées à part du catalogue, avec une durée de validité. Un rechargement ne revérifie que ce qui a expiré.
5. **Bancs.** Toujours sur fixtures ou serveurs simulés, jamais en saturant un fournisseur réel. Les bancs navigateur servent une copie figée du build (voir `lessons-learned.md`).

## Options écartées

- **Vérification bloquante avant affichage.** C'est la cause des 117 s.
- **Qualification centralisée en continu sur un serveur.** Elle demande une infrastructure, et la santé dépend du réseau de l'utilisateur (géoblocage). Une qualification à l'import, par `catalogue-import`, reste possible pour écarter les flux morts avant publication.

## Conséquences

- Les limites par fournisseur sont à confirmer sur des fournisseurs autorisés. Les valeurs actuelles viennent d'un mock qui renvoie 429 au-delà de 4 requêtes en vol.
- Le lecteur Android doit appliquer la même règle `transient`. C'est à vérifier lors de l'étape 5 de la feuille de route.
