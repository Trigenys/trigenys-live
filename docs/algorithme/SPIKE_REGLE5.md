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

H3 est la plus forte contribution isolée (+0,20 de QoE sur v4, contre +0,12 pour H1 et +0,07 pour H2).

**Correction.** Ce rapport disait que « v6 sans H3 » n'avait pas été simulée. C'est faux : sans remplacement, la v6 est la ligne H1 du même fichier.

Chiffres recalculés par le responsable produit (`rd/simulateur_v6.eval_cfg`, réseaux de test, démarrage lent) :

| Variante | QoE latence | Données jetées |
|---|---|---|
| v4 | 0,724 | — |
| v6 sans H3 (= H1) | 0,842 | — |
| v6 complète (g1) | 0,995 | 7,7 % |
| v6 `min_gain=2` | 0,969 | 2,5 % |

Ces chiffres sont ceux de la **v6 spécifiée** : `ElastiqueV6(steady=True, replace=True)`, avec `q=None`, donc sans H2m. C'est la v6 des vecteurs de conformité et des adaptateurs. La ligne « v6 = H1 + H2m + H3 » du CSV inclut en plus H2m (`q=0.5`), une variante simulée mais **non retenue**. La référence « v6 sans H3 » des adaptateurs est donc H1 (0,842).

## Options

1. **Ne pas porter la règle 5 pour l'instant.** Livrer v6 sur les règles 1 à 4 (état actuel) et simuler « v6 sans H3 » pour connaître le vrai gain attendu. Coût : une variante dans `simulateur_v6.py`.
2. **Variante native « fin de tampon ».** Quand la règle 5 trouve un segment à remplacer, jeter tout le tampon à partir de ce segment et le recharger à la qualité visée (`evaluateQueueSize` sur Android, `nextLevel` sur hls.js). Code de lecteur limité. Mais c'est une autre règle, avec plus de données jetées et un risque de rebuffering si une coupure survient pendant le rechargement, puisque l'ancien tampon est perdu. **À simuler avant toute décision** (variante `replace="tail"` : jeter [segment … fin], recharger dans l'ordre, compter le tampon perdu).
3. **Règle 5 fidèle par fork.** Fork de classes internes Media3 et de hls.js, à maintenir à chaque montée de version. Coût et risque les plus élevés ; à n'envisager que si l'option 2 perd nettement face à H3 en simulation.

## Recommandation (avant simulation)

Option 1 tout de suite, puis simulation de l'option 2 avant toute décision de code de lecteur.

## Résultat : variante « fin de tampon » (option 2)

Le simulateur a reçu un mode `replace="tail"` dans `rd/simulateur_v6.py`, sans changement par défaut. Il garde la même éligibilité que la règle 5 : marge de 1,5 segment, gain d'au moins `min_gain` paliers et téléchargement prudent. Quand un segment est retenu, la simulation :
- jette tout le tampon depuis ce segment jusqu'à la fin, compté en données jetées ;
- recharge le premier segment au palier visé ;
- laisse le cœur choisir le palier des segments suivants.

Conditions de l'essai :
- banc : `rd/eval_regle5_tail.py`, sorties dans `rd/resultats/regle5_tail_test.csv` ;
- données : 9 réseaux de test, 251 traces, TCP avec démarrage lent ;
- moyennes : moyenne des moyennes par réseau ;
- tests : Wilcoxon apparié sur les traces contre H1, correction de Holm par famille (4 variantes) et métrique par métrique.

### v6 spécifiée (sans H2m), celle qui est retenue

| Variante | QoE latence | Blocages | Débit (kbit/s) | Données jetées |
|---|---|---|---|---|
| H1 (référence) | 0,842 | 0,207 % | 1 300 | 0,2 % |
| v6 insertion g1 (règle simulée) | 0,995 | 0,211 % (p = 0,69) | 1 500 | 7,7 % |
| v6 insertion g2 | 0,969 | 0,187 % (p = 0,23) | 1 444 | 2,5 % |
| **v6 fin de tampon g1** | **0,856** | **0,379 %** (p < 0,001) | 1 418 | 15,2 % |
| **v6 fin de tampon g2** | **0,911** | **0,273 %** (p = 0,01) | 1 411 | 5,7 % |

Sur la QoE, toutes les différences avec H1 sont significatives après Holm (p ≤ 0,006).

### Avec H2m (`q=0.5`), variante non retenue, pour mémoire

| Variante | QoE latence | Blocages | Données jetées |
|---|---|---|---|
| H2m insertion g1 | 0,998 | 0,276 % | 6,7 % |
| H2m insertion g2 | 0,979 | 0,293 % | 2,8 % |
| H2m fin de tampon g1 | 0,895 | 0,348 % | 13,2 % |
| H2m fin de tampon g2 | 0,929 | 0,334 % | 6,6 % |

Sans remplacement, H1 + H2m donne 0,869 de QoE et 0,29 % de blocages.

### Critère du responsable produit (QoE ≥ 0,90 et blocages ≤ 0,21 %), appliqué à la v6 spécifiée

- **Fin de tampon g1 : échoue** sur les deux points (0,856, et 0,38 % de blocages).
- **Fin de tampon g2 : échoue.** La QoE passe (0,911), mais les blocages montent à 0,27 %, avec un écart significatif contre H1 (p = 0,01).
- Pour comparaison, la règle 5 simulée par insertion passe le critère en g1 comme en g2 : sans H2m, elle n'ajoute pas de blocages par rapport à H1.

Ce qui fait échouer la fin de tampon, c'est le tampon jeté. Le rechargement expose à un blocage que l'insertion évite, et on jette 2 à 2,3 fois plus de données.

**Conclusion.** Aucune variante « fin de tampon » ne remplit le critère. Je ne propose pas de la porter. Aucun code de lecteur n'a été écrit. Le seul chemin qui garde le gain de la règle 5 reste l'insertion fidèle (option 3, fork), qui n'est rouverte que sur décision du responsable produit.

## Limites de ce spike

- La variante « fin de tampon » simulée ne coûte ni ré-initialisation du décodeur ni vidage MSE : ses chiffres sont optimistes.
- Le simulateur ne modélise ni le coût d'un changement de segment d'init, ni celui d'un vidage MSE. Les chiffres H3 sont donc un plafond.
- La documentation Media3 n'a pas pu être consultée (service indisponible). Le mécanisme est établi par les signatures des classes 1.11.1 du cache Gradle, pas par la documentation ni par une exécution.
