# Registre RAID — Prisme

Risques, hypothèses, problèmes et dépendances (TEOS APL v0.1, modèle C). Probabilité et impact sont estimés à dire d'expert (Faible / Moyen / Élevé) tant que des mesures n'existent pas. Les responsables sont à désigner en G1.

## Risques

| ID | Risque et impact | P | I | Déclencheur / décision due | Atténuation | État |
|---|---|---|---|---|---|---|
| R-01 | **Droits de diffusion** : diffuser des chaînes sans licence expose à un retrait et à des poursuites | Élevé | Élevé | Avant toute diffusion publique (R3) | Ne diffuser que des chaînes au droit établi (REQ-10) ; avis juridique | OUVERT |
| R-02 | Les réglages viennent de traces norvégiennes et américaines et peuvent ne pas tenir au Cameroun | Élevé | Élevé | Résultats de R1 | Campagne de mesures (WP-01 à WP-03) avant tout réglage fin. Netlogger livré (non accepté) ; campagne à mener ([guide d'essai](ESSAI_TERRAIN.md)) | OUVERT |
| R-03 | La perte de bout en bout réelle est inconnue. Avec CUBIC et des pertes, le débit s'effondre (banc : 74 Mo contre 318 Mo pour BBR en 240 s) | Moyen | Élevé | Mesures WP-03 | Choisir un CDN ou une origine en BBR, et le mesurer (WP-02, WP-11) | OUVERT |
| R-04 | Le remplacement de segments jette environ 8 % des données, alors que les forfaits sont payants | Moyen | Moyen | Bêta | Mode économie de données (REQ-06), `min_gain = 2` (2,7 %) | OUVERT |
| R-05 | Media3 ne sait pas remplacer nativement un segment HLS déjà en tampon | Moyen | Moyen | Début de WP-08 | Preuve de faisabilité bornée ; sinon v6 sans remplacement (H1 seul reste un gain) | **CONFIRMÉ** : le portage fidèle exige un fork de Media3 et de hls.js ; la variante « fin de tampon » est rejetée ([spike](../algorithme/SPIKE_REGLE5.md)). Règle 5 reportée, v6 livrée sur les règles 1 à 4 |
| R-06 | Coûts de CDN au Go plus élevés en Afrique | Moyen | Moyen | Choix du CDN | Plafond de coût approuvé ; paliers de qualité adaptés | OUVERT |
| R-07 | Télémétrie et position : conformité aux règles locales sur les données personnelles | Moyen | Élevé | Avant WP-01 sur le terrain et WP-10 | Consentement explicite, anonymisation, vérification juridique. Netlogger : rien d'écrit sans accord, ni position ni identifiant, stockage local plafonné à 20 Mo, aucun envoi automatique (export manuel) ; vérification juridique toujours à faire | OUVERT |
| R-08 | Téléphones d'entrée de gamme : processeur, mémoire, décodage matériel | Moyen | Moyen | Alpha R2 | Tests sur un panel d'appareils réels | OUVERT |
| R-09 | Le simulateur n'est validé que contre un banc, pas contre un vrai lecteur | Moyen | Moyen | Sortie de R2 | Comparer les téléchargements réels de l'app au modèle. Les traces netlogger se rejouent dans `rd/simulateur_v2.py` ; comparaison à faire sur les traces terrain | OUVERT |

## Hypothèses

| ID | Hypothèse | À vérifier par |
|---|---|---|
| A-01 | Un retard sur le direct de 20 à 40 s est acceptable pour la plupart des chaînes (sauf peut-être le sport) | Bêta R3, taux d'abandon |
| A-02 | Une variation de vitesse de lecture de ±4 % passe inaperçue | Bêta R3 (littérature : Lancaster) |
| A-03 | Le poids de 0,01 point de note par seconde de retard reflète les préférences des utilisateurs | Bêta R3, à apprendre du comportement réel |

## Problèmes

| ID | Problème | Responsable | Action |
|---|---|---|---|
| I-01 | L'application GitHub Claude n'a pas d'accès en écriture à ce dépôt ni à appfactory : les contributions arrivent en patch ou en bundle | Admin de l'organisation | Accorder l'accès dans les réglages de l'organisation GitHub, ou contribuer manuellement |
| I-02 | ~~Aucun responsable produit désigné : G0 bloqué~~ **Clos le 2026-12-11** : le propriétaire du dépôt est responsable produit, budget zéro (voir la charte) | Propriétaire du dépôt | Aucune |
| I-03 | Le libellé de l'interrupteur v6 dit « appliqué à la prochaine chaîne ouverte », mais le lecteur n'est créé qu'au démarrage de l'app : le choix ne s'applique qu'après fermeture complète | Développement | Corriger le libellé ou recréer le lecteur au changement ; d'ici là, le [guide d'essai](ESSAI_TERRAIN.md) demande de fermer l'app |

## Dépendances

| ID | Dépendance | Pour | État |
|---|---|---|---|
| D-01 | Modèle Android d'AppFactory (`android-compose`) ou décision de pile équivalente | WP-04 | À décider (ADR-001) |
| D-02 | Fournisseur CDN ou hébergement, réglable en BBR, avec un plafond de coût | WP-02, WP-11 | À choisir |
| D-03 | Catalogue de chaînes licencié | WP-06, R3 | À établir |
