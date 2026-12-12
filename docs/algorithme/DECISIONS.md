# Journal des décisions de R&D

Chaque ligne donne une hypothèse, son test et son verdict. Sauf mention contraire, les réglages sont faits sur des traces d'apprentissage et les verdicts tombent sur des traces de test jamais vues (9 terrains), par Wilcoxon apparié avec correction de Holm. Le document R&D complet (méthodes, chiffres, sources) est un document Claude partagé séparément.

## Retenu

| Version | Idée | Verdict |
|---|---|---|
| v3 | Différé élastique, retard cible appris des coupures réseau | Bat le différé fixe sur 7 terrains sur 9 |
| v4 | Retard cible continu, mémoire qui s'efface, note avec pénalité de retard, témoin équitable | Retard réduit de 1,5 à 6,5 s face à la v3 ; à la hauteur de la v2 avec mémoire |
| v6 · H1 | Débit mesuré sur la seconde moitié de chaque téléchargement (hors démarrage lent TCP) | Mieux sur 8 terrains sur 9, sans coût |
| v6 · H3 | Remplacement des segments en tampon pendant les pauses (FAST SWITCHING) | Mieux sur 8 terrains sur 9, environ 8 % de données jetées |
| v6 · H3, insertion | Remplacer un segment isolé en gardant l'ancien comme filet | Retenu en théorie (v6 spécifiée : QoE 0,995 contre 0,842 pour H1, sans blocage en plus), **reporté** : Media3 et hls.js ne savent jeter que la fin du tampon, il faudrait les forker. Adaptateurs livrés sur les règles 1 à 4. À rouvrir seulement si le terrain montre que le gain le justifie (`SPIKE_REGLE5.md`) |
| Serveur | TCP-BBR plutôt que CUBIC | Banc d'émulation, 250 ms d'aller-retour et 2 % de pertes : 318 Mo reçus contre 74 Mo en 240 s, mieux sur 7 expériences sur 8 (p = 0,016) ; v6 en boucle fermée : mieux sur 8 terrains sur 9 |

## Rejeté

| Idée | Pourquoi |
|---|---|
| Prévision plus prudente (quantile bas, H2) | Perd en qualité sans éviter de coupures |
| Palier audio seul à 64 kbit/s | Fait baisser la note dans tous les réglages essayés |
| Relais entre téléphones (v5) | N'évite pas les coupures : le tampon les absorbe déjà. Coûte environ 130 Mo par heure au voisin |
| Prédicteurs appris (CS2P, gradient boosting) | Pires que la v6 avec environ 130 traces d'apprentissage : à retester avec les données de la bêta |
| v8 (planificateur 60 s + Sprout) | Meilleure note sur 8 terrains, mais coupures doublées (le réseau EVDO surtout) |
| v8.1 (repli selon le tampon + CVaR + réseaux faibles fabriqués) | Moins bonne que la v6 sur 6 terrains sur 10 |
| QUIC à contrôle de congestion égal | Pas de différence avec TCP sur le banc (p = 0,75) |
| Règle 5 en « fin de tampon » (jeter du segment visé jusqu'à la fin, recharger) | Échoue au critère QoE ≥ 0,90 et blocages ≤ H1 : 0,856 et 0,38 % en g1, 0,911 et 0,27 % en g2 (p = 0,01), contre 0,842 et 0,207 % pour H1 ; jette 2 à 2,3 fois plus que l'insertion (`SPIKE_REGLE5.md`) |

## Limites connues

- Les plafonds clairvoyants montrent qu'il reste au moins +19 % de note à gagner, à condition de prédire le débit à 30-60 s. Cela demande du contexte (antenne, position, heure, foule).
- Le simulateur est validé contre le vrai TCP sur le banc : erreur médiane de 1,5 % sans pertes, 14 % avec pertes (formule de Mathis, non ajustée). Il ne l'est pas encore contre un vrai lecteur Android.
- **Aucune trace camerounaise.** Le taux de pertes de bout en bout et la latence réels sont inconnus. C'est la priorité.
