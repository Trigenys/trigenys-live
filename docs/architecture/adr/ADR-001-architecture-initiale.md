# ADR-001 : Architecture initiale

- Statut : **proposée** (en attente de validation du product owner)
- Décideur : product owner
- Contexte : budget nul, application mobile Android d'abord, réseaux camerounais instables

## Contexte

Trigenys Live doit lire des chaînes en direct sur des réseaux mobiles lents et coupés. La R&D a retenu l'algorithme v6 (délai élastique, mesure du débit stable, remplacement de segments). Le budget est nul : pas de serveur payant.

## Décision

1. **App Android native** en Kotlin, interface Jetpack Compose, lecture par Media3/ExoPlayer, sur lequel l'algorithme v6 se branche.
2. **Dix modules Gradle** : `app`, `feature-onboarding`, `feature-feed`, `feature-channels`, `player`, `elastique`, `data`, `telemetry`, `netlogger`, `core-ui`. Les dépendances vont des écrans vers le cœur, jamais l'inverse. (`core-testing`, doublures de test, n'est pas compté.)
3. **Catalogue statique** : un fichier JSON dans le dépôt, validé par un schéma en CI, contrôlé chaque nuit, publié sur GitHub Pages.
4. **Télémétrie** sur l'offre gratuite de Supabase, anonyme, envoyée par lots.
5. **Flux** fournis par les chaînes ou leur CDN ; si nous hébergeons un relais, ses serveurs utilisent BBR.
6. **Cœur v6 sans lecteur** (amendement du 2026-12-11) : la logique de l'algorithme v6 vit dans le module `elastique`, en Kotlin JVM pur, sans dépendance à Media3, à Android, à une horloge, au réseau ni au stockage. `player` n'en contient que l'adaptateur Media3. Un jumeau en TypeScript pur (`web/src/lib/elastique/`) sert le web et les navigateurs de télévision. Les deux cœurs sont déclarés équivalents par des vecteurs de conformité générés depuis le simulateur Python (`rd/conformite/`) : décisions discrètes identiques, valeurs continues à 1e-9. Le Python reste la référence ; la mesure du débit côté web reste approchée.

## Options écartées

| Option | Pourquoi pas |
|---|---|
| Flutter ou React Native | Le lecteur v6 doit piloter finement Media3 (vitesse de lecture, sélection de pistes, remplacement de segments) ; une couche intermédiaire complique tout cela |
| Backend propre pour le catalogue | Coût et maintenance, alors qu'un fichier statique suffit à cette taille |
| Un seul module | Empêche de construire et tester le lecteur et le logger avant les écrans |
| Cœur v6 dans `player` | Lie la logique à Media3 : impossible à tester en JVM pure, à réutiliser sur le web, et à prouver équivalente au simulateur |
| Kotlin Multiplatform pour le cœur | Surcoût d'outillage et de taille pour un cœur de quelques centaines de lignes ; deux jumeaux vérifiés par vecteurs suffisent (à rouvrir si le cœur grossit) |

## Conséquences

- Le logger réseau (R1) et le cœur `elastique` peuvent démarrer tout de suite, sans attendre l'interface ; l'adaptateur `player` v6 est livré en R2 (WP-07).
- Deux implémentations du cœur (Kotlin, TypeScript) à maintenir ensemble : toute évolution de l'algorithme passe par le Python puis par la régénération des vecteurs.
- Le catalogue s'entretient par PR ; au-delà de quelques centaines de chaînes ou avec des éditeurs non techniques, il faudra une interface d'administration (nouvel ADR).
- iOS n'est pas couvert ; il demandera son propre lecteur (AVPlayer) et un ADR.
- Dépendance à deux services gratuits (GitHub, Supabase) dont les conditions peuvent changer : risque à suivre dans le RAID.

Détail et schémas : [ARCHITECTURE.md](../ARCHITECTURE.md).
