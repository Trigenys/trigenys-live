<div align="center">

# Prisme

### La télé en direct, même quand le réseau lâche.

**Une application IPTV pensée pour la 3G/4G instable et les forfaits data payants d'Afrique centrale : on choisit ses goûts d'un balayage, on passe d'une chaîne à l'autre d'un glissement, et le lecteur s'adapte au réseau au lieu de tourner en rond.**

[![Stade : alpha](https://img.shields.io/badge/Stade-alpha-orange)](#maturité)
[![Release](https://img.shields.io/github/v/release/Trigenys/trigenys-live?label=APK)](https://github.com/Trigenys/trigenys-live/releases/latest)
[![Android : Kotlin + Compose](https://img.shields.io/badge/Android-Kotlin%20%2B%20Compose-3ddc84)](#démarrage-rapide)
[![Lecteur : Media3](https://img.shields.io/badge/Lecteur-Media3-0969da)](#architecture)
[![Site : Astro](https://img.shields.io/badge/Site-Astro-ff5d01)](#démarrage-rapide)
[![Gouvernance : RAIDER](https://img.shields.io/badge/Gouvernance-RAIDER-6d28d9)](#documentation)

[**Pourquoi**](#pourquoi-prisme) · [**Parcours**](#parcours) · [**Architecture**](#architecture) · [**Maturité**](#maturité) · [**Lancer**](#démarrage-rapide) · [**Feuille de route**](#feuille-de-route-et-non-objectifs) · [**Documentation**](#documentation)

<img src="web/public/demo/demo-poster.webp" alt="Prisme : fil vertical de chaînes en direct" width="720" />

</div>

---

## Pourquoi Prisme

**Regarder le direct sur un réseau faible ne devrait pas coûter des minutes de chargement ni des mégaoctets perdus.** Les applications IPTV classiques supposent une connexion stable : sur un réseau camerounais qui coupe, elles gèlent l'image ou rechargent tout. Prisme part du réseau réel : un lecteur « élastique » qui ralentit légèrement la lecture plutôt que de couper, change de qualité segment par segment et ne gaspille pas le forfait.

**Scénario concret :** dans un taxi à Douala, l'utilisateur ouvre Prisme, fait défiler le fil comme sur TikTok et tombe sur un match. Le signal passe de la 4G à la 3G : l'image baisse en qualité, la lecture continue. Au retour du réseau, la qualité remonte sans recharger.

## Parcours

- **Premier lancement :** choix des genres et des langues par balayage, enregistrés sur l'appareil.
- **Fil :** une chaîne par écran, glissement vertical pour changer, paysage pour le plein écran ; flux de secours quand une source ne répond pas.
- **Chaînes :** liste complète filtrée par goûts.
- **Réglages :** recherche de mise à jour, téléchargement vérifié (SHA-256) et installation directe depuis l'app.

## Architecture

```mermaid
flowchart LR
  U[Téléphone Android] --> APP[App Kotlin / Compose]
  APP --> FEAT[Onboarding · Fil · Chaînes]
  FEAT --> DATA[Catalogue embarqué + préférences DataStore]
  FEAT --> PLAYER[LivePlayer · Media3 / HLS]
  PLAYER --> HLS[(Flux HLS publics)]
  APP --> UPD[Mise à jour intégrée]
  UPD --> MIR[Miroir VPS]
  UPD -. repli .-> GH[GitHub Releases]
  RD[R&D : simulateurs + banc d'émulation] -. réglages v6 .-> PLAYER
```

Modules Android : `app`, `feature-onboarding`, `feature-feed`, `feature-channels`, `player`, `data`, `core-ui`, `core-testing`. Les écrans ne parlent au lecteur qu'à travers l'interface `LivePlayer` : le moteur adaptatif v6 s'y branchera sans toucher à l'interface.

- [Architecture](docs/architecture/ARCHITECTURE.md) et décisions : [ADR-001 pile initiale](docs/architecture/adr/ADR-001-architecture-initiale.md), [ADR-002 source des chaînes](docs/architecture/adr/ADR-002-source-chaines-candidates.md), [ADR-003 nom Prisme](docs/architecture/adr/ADR-003-nom-produit-prisme.md)
- [Release Android et mise à jour](docs/android-release.md) : signature, empreinte du certificat imposée par la CI, miroirs

## Maturité

**Stade : alpha.** L'application est installable et se met à jour seule ; l'algorithme de lecture adaptatif est encore validé hors de l'app.

| Capacité | Maturité | Preuves et limites |
| --- | --- | --- |
| Onboarding, fil vertical, liste des chaînes | Implémenté, tests unitaires et captures de référence | [android/](android/README.md) |
| Release signée et mise à jour intégrée | Publié (`v0.1.0`), non testé sur appareil réel | [Release](docs/android-release.md) |
| Algorithme de lecture v6 | Validé en simulation et sur banc, **pas encore dans l'app** | [Spécification](docs/algorithme/ALGORITHME_V6.md), [décisions](docs/algorithme/DECISIONS.md), [rd/](rd/README.md) |
| Catalogue | Exemple embarqué ; import de chaînes candidates outillé | [catalogue-import](tools/catalogue-import/README.md) |
| Site de présentation | En ligne sur Cloudflare Pages via AppFactory : [trigenys-live.pages.dev](https://trigenys-live.pages.dev) ; domaine `prisme.trigenys.com` en attente du DNS | [web/](web/), [.appfactory/pages.json](.appfactory/pages.json) |
| Mesures terrain, bêta, Play Store | Planifié | [Feuille de route](docs/project/ROADMAP.md) |

Une release publiée n'est ni une acceptation produit, ni une preuve d'usage, ni un catalogue licencié.

## Démarrage rapide

**Application Android** (JDK 21, SDK Android, `minSdk 26`) :

```bash
cd android
./gradlew assembleDebug
./gradlew testDebugUnitTest verifyRoborazziDebug lintDebug
```

**Site** (Node.js 22+) :

```bash
cd web
npm ci
npm run dev
```

**R&D** (Python 3.10+, numpy, scipy) : simulateurs et banc d'émulation dans [rd/](rd/README.md) ; le banc demande Linux et les droits administrateur.

**APK :** [dernière release](https://github.com/Trigenys/trigenys-live/releases/latest). Les releases passent par le workflow `Release` (Release Please) ; voir [docs/android-release.md](docs/android-release.md).

## Feuille de route et non-objectifs

1. **R1 · Mesures terrain :** traces réelles sur plusieurs opérateurs et villes, puis rejeu de la v6 et de la v4.
2. **R2 · MVP Android :** brancher le lecteur v6 dans l'app et comparer aux simulations.
3. **R3 · Bêta fermée au Cameroun :** essai A/B v4 contre v6, télémétrie avec consentement.
4. **R4 · Lancement :** Play Store, catalogue licencié, support.

**Pas promis à ce stade :** catalogue licencié, comptes utilisateurs, paiement, publication sur le Play Store, application iOS ou TV. Détail dans la [feuille de route](docs/project/ROADMAP.md) et le [registre RAID](docs/project/RAID.md).

## Documentation

- [Charte](docs/project/CHARTE.md), [feuille de route](docs/project/ROADMAP.md), [registre RAID](docs/project/RAID.md) — méthode TEOS Adaptive Project Lifecycle
- [Algorithme v6](docs/algorithme/ALGORITHME_V6.md), [journal des décisions](docs/algorithme/DECISIONS.md), [recherche](docs/recherche/)
- [Maquettes](design/maquettes/README.md), [index de la documentation](docs/README.md)
- [Contrat d'ingénierie](AGENTS.md) (RAIDER), [leçons apprises](docs/engineering/lessons-learned.md)

Dépôt initialisé par Trigenys AppFactory, avec Project Automation partagé (`.github/`, `.appfactory/`). Aucune certification de sécurité, d'accessibilité ni de droits de diffusion n'est revendiquée.
