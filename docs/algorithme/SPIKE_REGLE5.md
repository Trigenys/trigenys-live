# Spike : règle 5 (remplacement de segments) sur Media3 et hls.js

Statut : rapport seulement, aucun code. Décision attendue du responsable produit.

## Question

La règle 5 d'`ALGORITHME_V6.md` peut-elle être portée telle que simulée sur Android (Media3 1.11.1, HLS) et sur le web (hls.js 1.7.5) ? Sinon, quelle variante et à quel coût ?

## Ce que fait la règle simulée (`rd/simulateur_v6.py`, `pick_replacement`)

- Remplacement **d'un seul segment** à la fois : le plus proche de la tête de lecture parmi ceux situés à au moins 1,5 segment, d'au moins `min_gain` crans sous la qualité visée, et téléchargeable prudemment avant l'échéance.
- L'ancien segment **reste dans le tampon** jusqu'à l'arrivée du nouveau ; si la lecture s'approche à moins d'un segment, le remplacement est abandonné sans perte de tampon.
- Les segments situés après celui-ci ne sont pas touchés.

## Ce que permettent les lecteurs

| | Mécanisme natif | Granularité | L'ancien reste-t-il jusqu'à l'arrivée du nouveau ? |
|---|---|---|---|
| Media3 HLS | `ExoTrackSelection.evaluateQueueSize` → `HlsChunkSource.getPreferredQueueSize` → `HlsSampleStreamWrapper.discardUpstream(int)` (vérifié dans les classes 1.11.1 : `reevaluateBuffer`, `discardUpstream`, `canDiscardUpstreamMediaChunksFromIndex`) | Toute la fin de la file à partir d'un indice | Non : jeté puis rechargé |
| hls.js | `hls.nextLevel` → `nextLevelSwitch` → `scheduleTrackSwitch` : vide le tampon de la vidéo d'un point jusqu'à +∞ (`base-stream-controller.ts`) | Toute la fin du tampon | Non : jeté puis rechargé |

Remplacer un seul segment au milieu du tampon, en gardant l'ancien comme filet, demande :

- **Media3** : un `SampleQueue` qui accepte une réécriture au milieu (il n'est vidé que par la fin), donc une copie modifiée de `HlsSampleStreamWrapper` / `HlsMediaPeriod`. Il faut aussi gérer le changement de format au milieu du tampon. C'est un fork de classes internes, à maintenir à chaque version de Media3.
- **hls.js** : ajouter des données dans le `SourceBuffer` par-dessus une plage existante. MSE le permet : les trames qui se chevauchent sont remplacées. Mais le `SourceBuffer`, le transmuxage TS → fMP4 et l'état des fragments sont internes à `buffer-controller` / `stream-controller`, sans API publique. Il faudrait les modifier, avec un changement de segment d'init (`changeType`) si la résolution ou le codec change.

Aucun des deux n'est une extension par point d'entrée public : la règle 5 fidèle passe par un fork.

## Ce que la règle pèse (résultats déjà produits, `rd/resultats/resultats_v6_test.csv`, 9 réseaux, moyenne)

| Variante (TCP avec démarrage lent) | QoE latence | Débit (kbit/s) | Données jetées |
|---|---|---|---|
| v4 | 0,724 | 1 142 | 0,2 % |
| v4 + H3 seul (g1) | 0,927 | 1 389 | 9,4 % |
| v4 + H3 seul (g2) | 0,843 | 1 281 | 2,7 % |
| v6 = H1 + H2m + H3 (g1) | 0,998 | 1 534 | 6,7 % |
| v6 sobre (g2) | 0,979 | 1 495 | 2,8 % |

H3 est la plus forte contribution isolée (+0,20 de QoE sur v4, contre +0,12 pour H1 et +0,07 pour H2). La combinaison **v6 sans H3** (H1 + H2m) n'a **pas** été simulée.

Conséquence directe : les adaptateurs livrés (#25 Media3, #27 hls.js) n'appliquent que les règles 1 à 4. Le gain attendu en production n'est donc pas celui de la ligne « v6 », et aucun gain ne doit être annoncé sur la base de ces chiffres.

## Options

1. **Ne pas porter la règle 5 pour l'instant.** Livrer v6 sur les règles 1 à 4 (état actuel) et simuler « v6 sans H3 » pour connaître le vrai gain attendu. Coût : une variante dans `simulateur_v6.py`.
2. **Variante native « fin de tampon ».** Quand la règle 5 trouve un segment à remplacer, jeter tout le tampon à partir de ce segment et le recharger à la qualité visée (`evaluateQueueSize` sur Android, `nextLevel` sur hls.js). Code de lecteur limité. Mais c'est une autre règle, avec plus de données jetées et un risque de rebuffering si une coupure survient pendant le rechargement, puisque l'ancien tampon est perdu. **À simuler avant toute décision** (variante `replace="tail"` : jeter [segment … fin], recharger dans l'ordre, compter le tampon perdu).
3. **Règle 5 fidèle par fork.** Fork de classes internes Media3 et de hls.js, à maintenir à chaque montée de version. Coût et risque les plus élevés ; à n'envisager que si l'option 2 perd nettement face à H3 en simulation.

## Recommandation

Option 1 tout de suite, puis simulation de l'option 2 et de « v6 sans H3 » dans la même passe (même jeu de 9 réseaux, mêmes graines, tests de Holm comme pour `resultats_v6_test.csv`). On ne décide d'un code de lecteur qu'après ces chiffres. Critère d'arrêt proposé : si « tail » garde au moins la moitié du gain de H3 sans dégrader `stall_pct` par rapport à « v6 sans H3 », on la porte (option 2) ; sinon on reste sur l'option 1, et l'option 3 n'est rouverte que sur demande.

## Limites de ce spike

- Le simulateur ne modélise ni le coût d'un changement de segment d'init, ni celui d'un vidage MSE. Les chiffres H3 sont donc un plafond.
- La documentation Media3 n'a pas pu être consultée (service indisponible). Le mécanisme est établi par les signatures des classes 1.11.1 du cache Gradle, pas par la documentation ni par une exécution.
