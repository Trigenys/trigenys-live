# Pipeline de chargement IPTV du lecteur Prisme : audit, mesures, cible

Statut : corrections à faible risque livrées (lecteur interne). Architecture B ratifiée (ADR-004 à ADR-007), mise en œuvre progressive.
Date : 2026-12-11. Mesures : `tools/iptv-bench`, sur des serveurs simulés. Aucun fournisseur réel n'a été sollicité.

## 1. Diagnostic de départ

| Problème | Effet mesuré |
|---|---|
| Vérification de tous les flux **avant** affichage, par lots de 16 attendant le plus lent | 1re carte d'un pack de 500 à 117 s |
| Un `<video>` et 3 écouteurs par carte, rendu de toute la liste | 5 001 `<video>` et 125 445 nœuds DOM à 5 000 chaînes ; plus de 60 s avant la 1re carte à 20 000 |
| Un 429 ou un 5xx compté comme flux mort | Avec plus de concurrence : 70 flux sains retirés sur 5 000 |
| `limit: 500` silencieux par source | 96 % du catalogue perdu à 50 000 entrées |
| Aucune mémoire de santé | Chaque rechargement revérifiait tout (881 contrôles, 258 s à 5 000) |
| Source en panne | Attente de 9 s, puis environ 20 % des chaînes disparaissaient sans message |
| Synchronisation « la liste la plus longue gagne » | Une suppression était annulée par un appareil en retard |
| `/api/proxy` ouvert (CORS `*`, toute URL) | SSRF possible vers le réseau local et les métadonnées cloud |

## 2. Résultats avant / après

Chromium headless, build réel, réseau simulé par `page.route`. Valeurs « après » : médiane de 5 répétitions (min–max).

| Chaînes en cache | 1re carte avant | 1re carte après | `<video>` | Nœuds DOM | Recherche avant → après |
|---|---|---|---|---|---|
| 500 | 252 ms | 103 ms | 501 → 1 | 12 945 → 1 886 | 111 → 13 ms |
| 5 000 | 3 932 ms (3 123–4 137, 4 passages) | 187 ms (158–243) | 5 001 → 1 | 125 445 → 1 886 | 1 671 → 13 ms |
| 20 000 | plus de 60 s (expiré) | 213 ms | n/m → 1 | n/m → 1 886 | n/m → 14 ms |
| 50 000 | non mesurable | 441 ms (405–479), tas 31,5 Mo | 1 | 1 886 | n/m → 16 ms |

Écouteurs : 15 079 → 82 à 5 000 chaînes. Le nombre de `<video>` reste 1 après le survol de 6 cartes.

Ajout d'un pack de 500 entrées (flux sains, 5xx, 403, timeouts, HTML, non-HLS) :

| | Avant | Après |
|---|---|---|
| 1re carte | 117 s | 0,15 s |
| Qualification terminée | 127 s | 104 s |
| Requêtes / octets reçus | 442 / 1,73 Mo | 442 / 1,73 Mo |
| `<video>` | 255 | 1 |

Pipeline seul (Node, 5 000 entrées, le mock renvoie 429 au-delà de 4 requêtes en vol par origine), en secondes :

| Global \ par origine | 1 | 2 | 4 | illimité |
|---|---|---|---|---|
| 8 | 280 | 278 | 277 | 277 |
| 16 | 146 | 138 | 139 | 139 |
| 32 | 147 | 72 | **70** | 67, mais 97 × 429 |

Lots de 16 (avant) : 611 s. Valeurs retenues : 32 en global, 4 par origine, 6 derrière le proxy local (le navigateur ouvre 6 connexions par hôte).

**Reproductibilité.** 5 répétitions à 5 000 et 50 000 chaînes, puis 3 sur le build « avant », sans échec.
- Le premier passage « après » avait expiré à 5 000 chaînes. Les horodatages montrent qu'un `astro build` réécrivait `dist` pendant que le banc la servait, si bien que la page référençait un script supprimé.
- Depuis, le banc sert une copie figée du build, et 11 passages sur 11 ont réussi.

## 3. Corrections livrées (lecteur interne)

1. **Garde SSRF** (`web/safe-upstream.mjs`) :
   - adresses publiques seulement, vérifiées au moment de la connexion par le hook `lookup` (pas de faille de DNS rebinding) ;
   - redirections manuelles, chacune revalidée ;
   - corps lu sur 2 Mo au plus ;
   - API servie aux clients locaux seulement, jamais une requête relayée ou cross-site ;
   - aucun en-tête CORS.
2. **Affichage découplé de la qualification :**
   - les chaînes s'affichent tout de suite ;
   - la santé est vérifiée ensuite et rangée à part (`prisme.health.v1`, avec durée de validité) ;
   - un 429 ou un 5xx est `transient`, jamais un retrait.
3. **Concurrence :** pool global plus limite par origine (constantes `HEALTH_*` de `web/src/scripts/prisme.ts`).
4. **Synchronisation :**
   - instantané `{updatedAt, channels}` : le plus récent gagne, même s'il est plus petit ;
   - un échec garde le dernier état valide ;
   - le serveur refuse un instantané plus ancien (409) et écrit de façon atomique (fichier temporaire puis renommage).
5. **Un seul `<video>` d'aperçu** partagé, des écouteurs délégués, un rendu par tranches de 60, une recherche différée de 150 ms.
6. **Identité :** id stable (hash de l'URL), variantes d'une même chaîne gardées dans `altStreams` et essayées en repli à la lecture.
7. **Périmètre (ADR-007) :** `/prisme` n'est construite que par `npm run build:interne`. La CI vérifie que le build public ne contient aucune URL de source.

## 4. Architecture cible B (ratifiée)

```
sources ─► tools/catalogue-import (plan / --apply, idempotent, ingestion incrémentale par ETag)
           │  Channel (identité) · Stream (point de lecture) · HealthObservation · DistributionRights
           │  filtre : registre des droits (ADR-005), à la date et pour l'usage visés
           ▼
     catalogue publié, versionné dans Git ─► build Pages ─► /catalogue/v<N>/<catégorie>-<page>.json
                                                         /catalogue/current.json (pointeur, no-cache)
           ▼
     lecteurs web / Android : chargement de current.json puis de la catégorie affichée ;
     santé observée côté client (pool borné, cache avec durée de validité)
```

Comparaison des stratégies :

| | A : client seul | **B : catalogue statique** | C : backend dédié |
|---|---|---|---|
| Infrastructure en plus | aucune | aucune (Pages existant) | serveur, base, exploitation |
| Droits contrôlés avant publication | non | oui, à l'import | oui |
| Retour arrière | non | oui | oui |
| Charge sur les fournisseurs | par utilisateur | une fois par import | une fois |

La faisabilité sur Cloudflare Pages a été vérifiée dans la documentation officielle, consultée le 2026-12-11.
- **Déploiements :** chaque déploiement est atomique.
- **Retour arrière natif :** il est possible vers tout déploiement de production non supprimé. Pages conserve les 100 plus récents et tous ceux de moins de 30 jours.
- **Limites :** 20 000 fichiers par déploiement et 25 Mio par fichier.
- **Point bloquant :** un retour arrière natif restaure un ancien déploiement tel quel, contenus révoqués compris. Conséquences dans ADR-004 et ADR-005.

## 5. Feuille de route (Pareto)

| # | Étape | Statut |
|---|---|---|
| 1 | Corrections du lecteur, garde SSRF, garde entrante, périmètre interne séparé (`dist-interne/`) et vérifié | PR #29 |
| 2 | Registre des droits : schéma, moteur de décision, filtre de publication et validation en CI (ADR-005) | **fait** (PR #32) |
| 3 | Sortie découpée et `current.json`, refiltrée par le registre (ADR-004) | **fait** (PR #34) ; versions adressées par leur contenu, révocation qualifiée et publication quotidienne planifiée : **fait** (second lot) ; lecture par les clients reste à faire |
| 4 | Ingestion incrémentale par ETag | **fait** (second lot ADR-004), désactivée en CI tant qu'aucune source n'est retenue (`CATALOGUE_INGEST`) |
| 4b | Qualification asynchrone des flux (ADR-006) : lecteur web, import (`rights.py qualify`, `release --health`) ; Android vérifié (aucun retrait sur erreur) | **fait** (import : cette PR) |
| 5 | Modèle `Channel` / `Stream` dans l'import et sur Android | ensuite |
| 6 | Lecteur public alimenté par le catalogue publié | quand une chaîne sera AUTHORIZED |

**AppFactory (Reuse-first, FinOps).** Audit fait pour la PR #29. Le dépôt utilise déjà l'automatisation de projet, le provisionnement Pages par l'API AppFactory (intégration Git, chemin canonique) et une CI filtrée par chemins.
- **Impact-aware CI (`reusable-impact-analysis.yml`) : reportée.** Les filtres de chemins suffisent pour trois surfaces indépendantes, et un job d'analyse de plus coûterait des minutes à chaque passage. On l'adoptera à l'étape 3, quand le catalogue publié alimentera à la fois le web et Android.
- **Visual QA (`reusable-visual-qa.yml`) : candidate.** Captures Playwright, axe et Lighthouse en garde de compatibilité de la landing. À adopter en même temps que le lecteur public (étape 6).
- **`reusable-pages-deploy` : écartée.** C'est le chemin d'exception documenté, et son contrat ne vérifie pas le périmètre. La garde reste `verify:perimetre` dans la CI web.

## 6. Qualification complémentaire (DEC-05)

| Exigence | État |
|---|---|
| Recherche et navigation à 50 000 chaînes | **fait** : recherche en 16 ms, 1re carte en 441 ms, tas de 31,5 Mo |
| Reproductibilité des bancs | **fait** : 11 passages sur 11, cause de l'expiration initiale établie |
| Limites de concurrence par fournisseur | **fait sur mock** : tableau en section 2 ; reste à confirmer sur fournisseurs autorisés |
| SSRF et serveur local | **13 tests** : formes IPv4 alternatives, IPv6 mappée, NAT64, 6to4, plafond de taille, requêtes locales. S'y ajoutent les redirections vers des destinations interdites de bout en bout : une politique d'adresses injectée fait jouer à 127.0.0.1 le rôle d'Internet, et l'on vérifie zéro accès à la fixture privée. Sont aussi couverts l'expiration et l'annulation, le confinement des fichiers statiques (encodages, frère `dist-evil`, lien symbolique), Host et Origin (421 et 403 sur le serveur lancé) et les types relayés |
| Chargement à froid sans cache | à faire (le scénario « pack » est à froid côté catalogue, mais pas côté HTTP) |
| 3G / 4G, connexion instable, reprise après coupure | à faire : ajouter l'émulation réseau CDP à `browser.mjs` |
| Time to First Frame | à faire : il faut un flux HLS de test autorisé ou une fixture |
| Application Android, appareils modestes | à faire, hors de cette PR |
| Échec partiel de synchronisation | couvert par un test serveur (409, écriture atomique) ; reste à faire côté client |
| Publication interrompue, retour arrière effectif, expiration et révocation | **fait pour le filtre** : écriture atomique, republication d'un ancien instantané refiltrée, expiration par la date, révocation (tests `test_rights.py`). Reste à l'étape 3 : retrait effectif des versions `v<N>/` déjà servies |
| Coûts réels de synchronisation et de distribution | à mesurer à l'étape 3 (taille des instantanés × fréquence ; Pages sans coût de bande passante) |

## 7. Risques

- **Droits :** aucune source actuelle n'a de preuve de droits. Rien n'est publiable tant que le registre est vide.
- **Territoire :** le périmètre initial est le Cameroun (`CM`), avec un seul build. Une Pages Function de géolocalisation ne sera étudiée qu'avec un second territoire (ADR-005).
- **Fraîcheur :** un instantané vieillit entre deux imports. La santé est donc observée côté client.
- **Mesures simulées :** les gains de rendu sont robustes. Le temps de qualification réel dépendra des fournisseurs et du réseau.
