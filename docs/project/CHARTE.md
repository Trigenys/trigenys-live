# Charte et base de référence — Prisme

Méthode : TEOS Adaptive Project Lifecycle v0.1 (référence épinglée `56d6ec647c0c2cdd061483d0aad0b5a9f6d1214d`), modèle A. Les inconnues restent inconnues. Aucune validation n'est déduite d'un silence.

| Champ | Valeur |
|---|---|
| Projet | Prisme (`Trigenys/trigenys-live`) |
| Version de la base de référence | v0 — **proposition**, non approuvée |
| Responsable produit (accepte valeur, périmètre, budget, recette) | **Le propriétaire du dépôt** (désigné le 2026-12-11). Budget : **zéro** (aucune dépense payante) |
| Responsable de la livraison | À désigner |
| Autorité de recette | À désigner |
| Début autorisé (UTC) | 2026-12-11 (G0 enregistré) |

## Besoin et utilisateurs

- **Besoin :** regarder la télévision en direct sur téléphone, malgré des réseaux 3G/4G instables et des forfaits data payants, avec une découverte simple des chaînes.
- **Utilisateurs cibles :** téléspectateurs mobiles au Cameroun et en Afrique centrale, souvent sur des téléphones Android d'entrée de gamme.
- **Résultats visés (à chiffrer en G1) :** temps passé en coupure, qualité d'image moyenne, retard sur le direct, données consommées par heure de visionnage, temps de démarrage d'une chaîne, abandon après une coupure.

## Périmètre

**Dans le périmètre (proposition) :**
- application Android ;
- onboarding (genres, langues) ;
- fil vertical et liste des chaînes ;
- lecteur HLS avec l'algorithme v6 et un mode économie de données ;
- télémétrie de qualité anonyme, avec consentement ;
- outil de mesure réseau sur le terrain.

**Hors périmètre (pour l'instant) :** iOS, TV connectée, paiement et abonnements, pair-à-pair, relais entre téléphones, vidéo à la demande, publication sur le Play Store (elle demandera une release distincte).

## Exigences (proposition, à approuver en G1)

| ID | Exigence | Critère d'acceptation (à préciser en G1) |
|---|---|---|
| REQ-01 | Onboarding : choix des genres par balayage | Parcours complet sur téléphone d'entrée de gamme, choix mémorisés |
| REQ-02 | Choix des langues (plusieurs possibles) | Le fil n'affiche que les langues choisies |
| REQ-03 | Fil vertical : une chaîne par écran, changement par glissement | Temps de changement de chaîne sous un seuil à fixer |
| REQ-04 | Liste de toutes les chaînes | Recherche et filtre par genre |
| REQ-05 | Lecteur de direct v6 ([spécification](../algorithme/ALGORITHME_V6.md)) | Critères de l'essai A/B (WP-09) |
| REQ-06 | Mode économie de données (remplacement de segments limité ou coupé hors Wi-Fi) | Données par heure mesurées et affichées |
| REQ-07 | États : chargement, différé, erreur, hors ligne | Chaque état est visible et permet de réessayer |
| REQ-08 | Lecture en paysage / plein écran | Bascule sans relancer la lecture |
| REQ-09 | Télémétrie de qualité anonyme, avec consentement explicite | Aucune donnée personnelle sans consentement, conformité à vérifier (RAID R-07) |
| REQ-10 | Catalogue de chaînes dont les droits de diffusion sont établis | Preuve de droit ou de licence pour chaque chaîne (RAID R-01) |

## Profil et criticité (proposition)

- **Profil M** : application commerciale à plusieurs fonctions. Les questions de recherche ouvertes, sur le réseau et la prédiction, sont traitées comme des expériences bornées, à la manière d'un profil XL.
- **Criticité :** moyenne. Le produit touche des données de connexion et des droits de diffusion, sans données de santé ni de paiement à ce stade.

## Réutilisation (Adopt / Adapt / Learn / Build)

| Élément | Décision |
|---|---|
| Media3 / ExoPlayer (HLS, contrôle de vitesse du direct, sélection de piste) | **Adopt**, étendu par des composants sur mesure |
| Règle FAST SWITCHING (Spiteri et al.) pour le remplacement de segments | **Adapt** |
| CDN avec envoi en BBR | **Adopt**, choix du fournisseur à faire |
| Modèle Android d'AppFactory (`android-compose`) | **Adopt**, à demander pour le module Android (voir WP-04) |
| Simulateur et banc d'émulation | **Build** (fait, `rd/`) |

## Jalons (état au 2026-12-07)

| Jalon | Objet | État | Preuve / prochaine action |
|---|---|---|---|
| G0 — Autoriser | Faut-il faire ce projet ? Objectif, responsable, valeur, contraintes | **PASSÉ le 2026-12-11** | Responsable produit désigné (propriétaire du dépôt), budget zéro. Aucun lot n'est accepté tant que le responsable produit ne l'a pas validé |
| G1 — Base de référence | Exigences, critères, lots, risques, prévisions | **PENDING** | Cette charte, la [feuille de route](ROADMAP.md) et le [RAID](RAID.md) sont des propositions à approuver |
| G2 — Prêt à construire | Choix d'architecture, preuves de faisabilité, stratégie de test | PENDING | Spécification v6 et banc d'émulation disponibles. Manquent : traces camerounaises, preuve Media3 du remplacement de segments, choix du CDN |
| G3 — Prêt à livrer | Tests, recette, plan de déploiement | PENDING | — |
| G4 — Accepté et clos | Distribution, recette humaine, passation | PENDING | — |

## Budget, plafonds, tolérances

**Inconnus.** Le budget, le plafond de coût (CDN, stockage, comptes développeur) et les tolérances ne sont pas fixés. Aucune ressource payante ne doit être engagée avant décision du responsable produit.
