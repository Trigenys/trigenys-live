# Architecture de Prisme

Statut : **proposée**, à valider par le product owner (voir [ADR-001](adr/ADR-001-architecture-initiale.md)).

## Vue d'ensemble

```mermaid
flowchart LR
    subgraph Tel["Téléphone"]
        APP["App Android<br/>(Kotlin, Compose, Media3)"]
    end

    subgraph GH["GitHub (gratuit)"]
        REPO["Dépôt<br/>catalogue/channels.json"]
        CI["GitHub Actions<br/>validation du schéma,<br/>contrôle nocturne des flux,<br/>build APK"]
        PAGES["GitHub Pages<br/>catalogue publié"]
    end

    SUPA["Supabase (offre gratuite)<br/>télémétrie anonyme"]
    HLS["Flux HLS<br/>chaînes ou CDN<br/>(serveurs en BBR)"]

    REPO --> CI
    CI -->|publie si valide| PAGES
    CI -.->|vérifie chaque nuit| HLS
    PAGES -->|catalogue JSON| APP
    HLS -->|segments vidéo| APP
    APP -->|mesures QoE, réseau| SUPA
```

L'app ne dépend d'aucun serveur à nous pour regarder une chaîne : le catalogue est un fichier statique, les flux viennent des chaînes ou de leur CDN. Si Supabase tombe, seule la télémétrie est perdue.

## Modules de l'app

```mermaid
flowchart TB
    app["app<br/>assemblage, navigation"]

    subgraph Ecrans["Écrans"]
        onb["feature-onboarding<br/>genres, langues (swipe)"]
        feed["feature-feed<br/>fil vertical de chaînes"]
        chan["feature-channels<br/>liste, recherche"]
    end

    subgraph Coeur["Cœur"]
        player["player<br/>adaptateur Media3"]
        elast["elastique<br/>cœur v6 (Kotlin JVM pur) :<br/>délai élastique, mesure stable, remplacement"]
        data["data<br/>catalogue, préférences, cache"]
        tele["telemetry<br/>QoE, envoi par lots"]
        net["netlogger<br/>traces réseau terrain"]
    end

    ui["core-ui<br/>thème, composants communs"]

    app --> onb & feed & chan
    onb & feed & chan --> player & data
    onb & feed & chan --> ui
    player --> elast
    player --> tele
    player --> net
    feed --> tele
```

Chaque module ne dépend que de ceux du dessous. Le logger réseau et le cœur `elastique` n'ont besoin d'aucun écran : ils se construisent et se mesurent en premier. Le lecteur v6 (adaptateur Media3 sur le cœur) est livré en R2.

| Module | Rôle | Release |
|---|---|---|
| `app` | Point d'entrée, navigation, injection | R2 |
| `feature-onboarding` | Choix des genres et langues par swipe | R2 |
| `feature-feed` | Fil vertical façon TikTok, préchargement de la chaîne suivante | R2 |
| `feature-channels` | Liste, recherche, favoris | R3 |
| `elastique` | Cœur de l'algorithme v6, Kotlin JVM pur, sans lecteur ni horloge ([spécification](../algorithme/ALGORITHME_V6.md)) ; jumeau TypeScript dans `web/src/lib/elastique/` ; conformité par vecteurs `rd/conformite/` | R2 |
| `player` | Adaptateur Media3 du cœur v6 (vitesse, sélection de pistes, mesure du débit) | R2 |
| `data` | Lecture du catalogue, cache hors ligne, préférences | R2 |
| `telemetry` | Indicateurs QoE (démarrage, gels, débit, latence), envoi par lots | R2 |
| `netlogger` | Enregistrement des traces réseau camerounaises | R1 |
| `core-ui` | Thème, composants partagés | R2 |

## Catalogue des chaînes

Un seul fichier, `catalogue/channels.json`, validé par un schéma JSON.

```json
{
  "version": 1,
  "channels": [
    {
      "id": "crtv",
      "name": "CRTV",
      "country": "CM",
      "languages": ["fr", "en"],
      "genres": ["info", "generaliste"],
      "logo": "logos/crtv.png",
      "streams": ["https://exemple.invalid/crtv/master.m3u8"],
      "active": true
    }
  ]
}
```

Entretien :

1. On modifie le fichier par une PR, même depuis l'interface web de GitHub.
2. GitHub Actions vérifie le schéma ; une PR invalide ne peut pas être fusionnée.
3. Chaque nuit, une action teste chaque flux et ouvre une issue pour ceux qui ne répondent plus.
4. Après fusion, le fichier est publié sur GitHub Pages ; l'app le relit au démarrage et garde la dernière version en cache.

Jusqu'à quelques centaines de chaînes, c'est gérable à la main. Au-delà, ou s'il faut plusieurs éditeurs non techniques, on passera à une petite interface d'administration (décision à prendre plus tard).

## Ce qui reste à décider

- Les droits de diffusion de chaque chaîne : rien n'est publié sans accord (R-xx dans [RAID](../project/RAID.md)).
- L'hébergement des flux : le résultat BBR (voir [DECISIONS](../algorithme/DECISIONS.md)) ne s'applique que si l'on maîtrise les serveurs ou le CDN.
