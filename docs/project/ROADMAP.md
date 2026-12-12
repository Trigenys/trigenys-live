# Feuille de route — Prisme

**Proposition de base de référence v0, non approuvée** (voir la [charte](CHARTE.md), jalons G0 et G1). Méthode : TEOS APL v0.1. Aucune date n'est fixée : les fourchettes d'effort seront établies et approuvées en G1, à partir des lots ci-dessous.

États des lots : PLANNED / READY / ACTIVE / BLOCKED / IMPLEMENTED / VERIFIED / ACCEPTED. « Implémenté » ou « vérifié » ne veut pas dire « accepté ».

## Vue d'ensemble

```mermaid
flowchart LR
  R0["R0 · R&D algorithme<br/>(simulation, banc)"] --> R1["R1 · Mesures terrain<br/>Cameroun"]
  R0 --> R2["R2 · MVP Android<br/>alpha interne"]
  R1 --> R2
  R2 --> R3["R3 · Bêta fermée<br/>A/B ExoDefault vs v6"]
  R1 --> R3
  R3 --> R4["R4 · Lancement<br/>(release distincte)"]
```

## R0 — R&D de l'algorithme de lecture

| | |
|---|---|
| Objectif | Choisir un algorithme de lecture du direct adapté aux réseaux faibles |
| État | **IMPLEMENTED** en simulation et dans les lecteurs (Android et web, derrière interrupteur, désactivé par défaut), **non accepté** |
| Preuves | [Spécification v6](../algorithme/ALGORITHME_V6.md), [journal des décisions](../algorithme/DECISIONS.md), `rd/resultats/`, banc d'émulation `rd/emu/` |
| Reste à faire | Traces terrain au Cameroun (R1, [guide d'essai](ESSAI_TERRAIN.md)), puis A/B ExoDefault contre v6 (WP-09), puis recette par le responsable produit. Règle 5 (remplacement de segments) **reportée** : v6 livrée sur les règles 1 à 4 ([spike](../algorithme/SPIKE_REGLE5.md), [décisions](../algorithme/DECISIONS.md)) |

## R1 — Mesures terrain (recherche bornée)

| | |
|---|---|
| Décision visée | Les réglages de la v6, et le choix entre CUBIC et BBR côté serveur, tiennent-ils sur les réseaux camerounais ? |
| Hypothèses | H-R1a : les coupures et leurs durées ressemblent à celles des traces d'apprentissage. H-R1b : la perte de bout en bout dépasse 0,5 %, ce qui rend BBR nettement préférable (à confirmer ou réfuter) |
| Critère d'arrêt | Au moins 20 trajets d'au moins 10 min, sur au moins 2 opérateurs et 2 villes (Douala, Yaoundé), puis la v6 et la v4 rejouées sur ces traces. Verdict : PASS / FAIL / INCONCLUSIVE |
| Plafond | À fixer par le responsable produit (temps humain sur le terrain, données mobiles) |

| Lot | Contenu | Dépend de | État |
|---|---|---|---|
| WP-01 | Logger Android : débit chaque seconde, aller-retour, retransmissions, opérateur, type de réseau, signal, antenne ; position seulement avec consentement ; export au format des traces du simulateur | WP-04 | **IMPLEMENTED, non accepté** : module `netlogger` (débit par fenêtre de 100 ms, attente du premier octet, coupures, type de réseau, opérateur, signal), seulement après accord, export manuel. Pas d'aller-retour TCP, de retransmissions, d'antenne ni de position |
| WP-02 | Flux de test HLS et serveur de mesure, à deux réglages (CUBIC et BBR) | choix d'hébergement (RAID D-02) | PLANNED |
| WP-03 | Campagne de mesures, puis rejeu dans le simulateur et sur le banc | WP-01, WP-02 | PLANNED |

## R2 — MVP Android (alpha interne)

| Lot | Contenu | Exigences | Dépend de | État |
|---|---|---|---|---|
| WP-04 | Décision de pile (ADR-001 : Kotlin, Compose, Media3) et squelette Android. Proposition : demander le modèle `android-compose` d'AppFactory pour le module | — | G0 | PLANNED |
| WP-05 | Onboarding (genres, langues) et persistance des choix | REQ-01, REQ-02 | WP-04 | PLANNED |
| WP-06 | Fil vertical, liste des chaînes, états, paysage | REQ-03, REQ-04, REQ-07, REQ-08 | WP-04, catalogue (RAID R-01) | PLANNED |
| WP-07 | Lecteur v6 : contrôle de vitesse sur mesure, mesure du débit sur la seconde moitié de chaque transfert, sélection de qualité | REQ-05 | WP-04 | **IMPLEMENTED, non accepté** : cœur `elastique` et adaptateur Media3 (Android), adaptateur hls.js (web, `?algo=v6`), mémoire réseau persistée par réseau ; derrière interrupteur, désactivé par défaut |
| WP-08 | Remplacement de segments et mode économie de données. Commence par une preuve de faisabilité dans Media3 (RAID R-05) | REQ-05, REQ-06 | WP-07 | Preuve de faisabilité faite ([spike](../algorithme/SPIKE_REGLE5.md)) ; remplacement de segments (règle 5) **reporté**, la variante « fin de tampon » est rejetée |

Sortie de R2 : la v6 tourne dans l'app sur des appareils d'entrée de gamme, et ses téléchargements réels sont comparés au simulateur (même méthode que le banc).

## R3 — Bêta fermée au Cameroun

| Lot | Contenu | Dépend de | État |
|---|---|---|---|
| WP-09 | Essai A/B tiré au sort, ExoDefault (le lecteur actuel, bras témoin) contre v6 (la v4 n'a existé qu'en simulation) : indicateurs, taille d'échantillon, durée, règles d'arrêt, à approuver avant le lancement | R2, WP-10 | PLANNED |
| WP-10 | Télémétrie anonyme avec consentement, et tableau de bord de qualité | REQ-09, RAID R-07 | PLANNED |
| WP-11 | CDN de production avec envoi BBR, et HTTP/3 en option à mesurer | RAID D-02 | PLANNED |

## R4 — Lancement

Release distincte, à planifier après R3 : publication sur le Play Store, catalogue licencié, support, supervision. Aucune autorisation de production n'est déduite des étapes précédentes.

## Prochain livrable débloqué

État au 2026-12-12 : le responsable produit est désigné (RAID I-02). Le lot v6 (cœur, adaptateurs Media3 et hls.js, mémoire réseau, netlogger) est livré derrière interrupteur et **n'est pas accepté**.

Prochaine étape : **WP-03**, traces terrain au Cameroun selon le [guide d'essai](ESSAI_TERRAIN.md), en alternant ExoDefault et v6 d'une séance à l'autre, sur les flux du catalogue (le serveur de mesure CUBIC/BBR de WP-02 reste à faire et ne bloque pas ce premier passage). Ensuite : rejouer les traces dans le simulateur, puis préparer l'A/B ExoDefault contre v6 (WP-09). Aucun réglage de la v6 ne change avant ces traces.
