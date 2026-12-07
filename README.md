# Trigenys Live

Application IPTV mobile d'abord, pour les réseaux 3G/4G faibles et les forfaits data payants (Cameroun, Afrique centrale) :
- un onboarding par balayage, façon Tinder (genres, langues) ;
- un fil vertical de chaînes, façon TikTok ;
- un lecteur de direct « élastique » conçu pour tenir sur des réseaux instables.

**Statut :** découverte et R&D. L'algorithme de lecture est spécifié et évalué en simulation et sur banc d'émulation. Aucune application n'est implémentée, et rien n'est déployé ni accepté. Les jalons de validation (« gates ») sont dans la [feuille de route](docs/project/ROADMAP.md).

## Où trouver quoi

| Besoin | Document |
|---|---|
| Objectifs, périmètre, exigences, jalons | [Charte](docs/project/CHARTE.md) |
| Releases, lots de travail, ordre | [Feuille de route](docs/project/ROADMAP.md) |
| Risques, hypothèses, problèmes, dépendances | [Registre RAID](docs/project/RAID.md) |
| Algorithme de lecture v6 | [Spécification](docs/algorithme/ALGORITHME_V6.md) |
| Ce qui a été testé, retenu ou rejeté | [Journal des décisions](docs/algorithme/DECISIONS.md) |
| Simulateurs, banc d'émulation, résultats | [rd/](rd/README.md) |
| Maquettes | [design/maquettes](design/maquettes/README.md) |
| Application Android (à venir) | [android/](android/README.md) |

## Arborescence

```
docs/
  project/       charte, feuille de route, registre RAID (méthode TEOS APL)
  algorithme/    spécification v6, journal des décisions
  recherche/     revues de littérature
design/maquettes/  écrans (fichiers canvas)
android/         application Kotlin / Compose / Media3 (pas encore créée)
rd/              simulateurs v1 à v8.1, modèle réseau calibré, traces, banc d'émulation, résultats
```

## Démarrage rapide (R&D)

```bash
cd rd
python3 -c "import simulateur_v6 as V6, simulateur_v2 as V2; \
  print(V6.simulate(V6.ElastiqueV6(V2.LADDER, None, steady=True, replace=True), V2.synth_trace('Coupures', 2000)))"
```

Python 3.10 ou plus, avec numpy et scipy. Le banc d'émulation demande Linux et les droits administrateur : voir [rd/README.md](rd/README.md).

## Base d'ingénierie

- Identité du dépôt gérée par AppFactory, avec Project Automation partagé (`.github/`, `.appfactory/`).
- L'architecture, le choix de la pile, les tests et la politique de release appartiennent au produit. Aucun environnement d'exécution, aucune infrastructure externe ni automatisation de release n'est installé : les choix de pile et leurs preuves de qualification seront consignés avant d'ajouter des workflows de build.
- Règles pour les agents : [AGENTS.md](AGENTS.md). Méthode de pilotage : TEOS Adaptive Project Lifecycle v0.1, référence épinglée dans AGENTS.md.
- [Index de la documentation](docs/README.md).
