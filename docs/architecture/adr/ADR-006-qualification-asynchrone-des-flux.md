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

## Mise en œuvre (2026-12-12)

| Surface | État |
|---|---|
| Lecteur web (`prisme.ts`) | en place : sept états, validités, pool 32 / 4 par origine (6 derrière le proxy), un 429, un 5xx ou un délai ne retire rien |
| Import (`tools/catalogue-import/qualify.py`) | **fait** : `rights.py qualify` puis `release --health`. Voir ci-dessous |
| Android | **vérifié, rien à changer** : aucune chaîne n'est jamais retirée d'après une erreur de lecture. `ExoLivePlayer.onPlayerError` passe au flux de secours, puis affiche l'erreur ; la chaîne reste dans la liste |

Qualification à l'import :
- **Périmètre.** Seuls les flux que le registre autorise pour la cible sont contactés (aucun appel pour un flux sans droit). Sans `--apply`, la commande annonce le travail sans aucun appel réseau.
- **États.** Mêmes sept valeurs que le lecteur, hors `unknown` (le CORS n'existe pas côté serveur). Sans réponse claire (délai, DNS, connexion refusée), c'est `transient`.
- **Retrait.** Seuls `dead` (404, 410, autre 4xx) et `incompatible` (page HTML, liste sans `#EXTM3U`), encore valides, écartent un flux de la version publiée. `geo` et `auth` décrivent le réseau du poste d'import, pas celui des spectateurs : ils ne retirent rien. Une observation expirée, absente ou illisible ne retire rien.
- **Mémoire.** `catalogue/candidates/.sync/health.json` (hors Git, gardé par le cache du workflow), indexée par empreinte d'URL, jamais par l'URL. Validités : 24 h (`ok`, `dead`, `geo`, `auth`), 7 j (`incompatible`), 1 h (`transient`). Une exécution ne revérifie que ce qui a expiré ; ce qui n'est plus au catalogue sort de la mémoire.
- **Concurrence.** 32 au global, 4 par hôte, sans barrière de lot, 10 s de délai, 64 Kio lus au plus. Testée contre un serveur local qui répond 429 au-delà de 4 requêtes simultanées : aucun 429, parallélisme réel.
- **Automatisation.** Étape du workflow `catalogue-sync`, active seulement si `CATALOGUE_INGEST` vaut `true` et `CATALOGUE_MONETIZATION` est définie. Désactivée par défaut : aucun appel à un fournisseur.

Limite : un fil en attente de son hôte occupe une place du pool global (noté `shortcut:` dans le code). À revoir si le catalogue compte des dizaines de milliers de flux répartis sur très peu d'hôtes.

