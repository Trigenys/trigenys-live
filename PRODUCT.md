# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(La landing est un site web. Le produit lui-même est une application Android : Kotlin, Compose, Media3, dans `android/`.)

## Stack

Délégué : Astro statique, TypeScript sans framework (sans GSAP) (avec ScrollTrigger), dans `web/`. Raison : HTML statique léger pour des réseaux 3G/4G, îlots de JavaScript seulement là où il y a du mouvement. Aucun déploiement pour l'instant.

## Users

Téléspectateurs mobiles au Cameroun et en Afrique centrale, souvent sur un Android d'entrée de gamme, en 3G/4G instable et avec un forfait data payant. Ils veulent regarder la télévision en direct sur leur téléphone sans coupures à répétition et sans brûler leur forfait.

## Product Purpose

Regarder la télé en direct sur téléphone malgré un réseau faible. La découverte des chaînes se fait par genres et par langues. Le produit réussit si l'utilisateur subit moins de coupures, consomme moins de données par heure et trouve vite une chaîne qui lui plaît.

## Positioning

- Un lecteur de direct « élastique » (algorithme v6) conçu et évalué pour les réseaux instables. Il est spécifié, simulé et testé sur un banc d'émulation (`docs/algorithme/`, `rd/`).
- Un onboarding par balayage façon Tinder (genres, langues), puis un fil vertical, une chaîne par écran, façon TikTok.
- Un mode économie de données.

## Operating Context

- L'utilisateur est sur téléphone, souvent en mobilité, avec un débit variable.
- La landing elle-même doit rester légère et utilisable en 3G.

## Capabilities and Constraints

- 11 genres : Sport, Info, Films, Séries, Musique, Enfants, Docs, Religion, Généraliste, Divertissement, Animés.
- Langues multiples.
- Statut : découverte et R&D (jalons G0 et G1 en attente). Rien n'est sur le Play Store.
- Le CTA de la landing est « Télécharger l'APK ». Aucune release signée n'existe encore : le lien vise les releases GitHub du dépôt, à confirmer avant toute mise en ligne.
- Les droits de diffusion des chaînes ne sont pas établis (REQ-10, RAID R-01). La landing ne montre aucun logo ni visuel de chaîne réelle : les genres sont présentés à la place.

## Brand Commitments

- Nom : Prisme (anciennement Trigenys Live, renommé le 2026-12-09 ; identifiants techniques inchangés, voir ADR).
- Application sombre, avec un accent orange `#FF6A2B` et la police Onest.

## Evidence on Hand

- Spécification et résultats de simulation de l'algorithme v6.
- Captures et maquettes : `design/maquettes/`, captures Roborazzi.
- Images de genres CC0 : `android/feature-onboarding/src/main/res/drawable-nodpi/`, crédits dans `IMAGES-CREDITS.md`.
- **Absences** : aucun utilisateur, avis, chiffre d'audience, partenaire, presse ni catalogue sous licence. Rien de tout cela ne doit être inventé.

## Product Principles

1. Le réseau faible est le cas normal, pas un cas limite.
2. Chaque octet compte : pour l'utilisateur comme pour la landing.
3. La découverte d'abord : on trouve une chaîne en quelques gestes.
4. Honnêteté : ne promettre que ce qui est construit ou mesuré.

## Accessibility & Inclusion

- Lisible sur petits écrans et sur des écrans peu lumineux en extérieur.
- Respect de `prefers-reduced-motion`.
- Rester utilisable sans JavaScript.
