# Documentation produit

Commencer par le périmètre du produit, les exigences, les décisions d'architecture, les preuves de recherche et la feuille de route.

| Document | Contenu |
|---|---|
| [project/CHARTE.md](project/CHARTE.md) | Charte et base de référence : objectifs, utilisateurs, périmètre, exigences (REQ-xx), critères d'acceptation, profil, jalons G0 à G4 |
| [project/ROADMAP.md](project/ROADMAP.md) | Releases R0 à R4, lots de travail (WP-xx), dépendances, critères de sortie |
| [project/RAID.md](project/RAID.md) | Risques, hypothèses, problèmes, dépendances |
| [architecture/ARCHITECTURE.md](architecture/ARCHITECTURE.md) | Vue d'ensemble, modules de l'app, catalogue JSON |
| [architecture/adr/](architecture/adr/) | Décisions d'architecture (ADR-001 : architecture initiale ; ADR-002 : source des chaînes candidates ; proposées) |
| [algorithme/ALGORITHME_V6.md](algorithme/ALGORITHME_V6.md) | Spécification de l'algorithme de lecture retenu |
| [algorithme/DECISIONS.md](algorithme/DECISIONS.md) | Hypothèses testées, verdicts, limites |
| [recherche/](recherche/) | Revues de littérature |

Le produit possède son architecture, son modèle de menaces, ses jalons qualité et sa politique de release. Réutiliser les capacités Trigenys déjà qualifiées avant de construire une nouvelle infrastructure. L'amorçage du dépôt par AppFactory n'est pas une release du produit.

Le document de R&D complet (méthodes, chiffres, sources) est un document Claude privé, partagé séparément. Les résultats qui fondent les décisions sont versionnés dans `rd/resultats/`.
