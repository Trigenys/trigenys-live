# ADR-001 : Architecture initiale

- Statut : **proposée** (en attente de validation du product owner)
- Décideur : product owner
- Contexte : budget nul, application mobile Android d'abord, réseaux camerounais instables

## Contexte

Trigenys Live doit lire des chaînes en direct sur des réseaux mobiles lents et coupés. La R&D a retenu l'algorithme v6 (délai élastique, mesure du débit stable, remplacement de segments). Le budget est nul : pas de serveur payant.

## Décision

1. **App Android native** en Kotlin, interface Jetpack Compose, lecture par Media3/ExoPlayer, sur lequel l'algorithme v6 se branche.
2. **Neuf modules Gradle** : `app`, `feature-onboarding`, `feature-feed`, `feature-channels`, `player`, `data`, `telemetry`, `netlogger`, `core-ui`. Les dépendances vont des écrans vers le cœur, jamais l'inverse.
3. **Catalogue statique** : un fichier JSON dans le dépôt, validé par un schéma en CI, contrôlé chaque nuit, publié sur GitHub Pages.
4. **Télémétrie** sur l'offre gratuite de Supabase, anonyme, envoyée par lots.
5. **Flux** fournis par les chaînes ou leur CDN ; si nous hébergeons un relais, ses serveurs utilisent BBR.

## Options écartées

| Option | Pourquoi pas |
|---|---|
| Flutter ou React Native | Le lecteur v6 doit piloter finement Media3 (vitesse de lecture, sélection de pistes, remplacement de segments) ; une couche intermédiaire complique tout cela |
| Backend propre pour le catalogue | Coût et maintenance, alors qu'un fichier statique suffit à cette taille |
| Un seul module | Empêche de construire et tester le lecteur et le logger avant les écrans |

## Conséquences

- Le lecteur et le logger réseau peuvent démarrer tout de suite (R1), sans attendre l'interface.
- Le catalogue s'entretient par PR ; au-delà de quelques centaines de chaînes ou avec des éditeurs non techniques, il faudra une interface d'administration (nouvel ADR).
- iOS n'est pas couvert ; il demandera son propre lecteur (AVPlayer) et un ADR.
- Dépendance à deux services gratuits (GitHub, Supabase) dont les conditions peuvent changer : risque à suivre dans le RAID.

Détail et schémas : [ARCHITECTURE.md](../ARCHITECTURE.md).
