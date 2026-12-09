# ADR-003 : Nom du produit, Prisme

- Statut : **acceptée** (2026-12-09, product owner)
- Décideur : product owner
- Contexte : le produit s'appelait Trigenys Live ; « Vision Live » a été envisagé puis écarté (nom générique, difficile à protéger)

## Contexte

Le nom « Trigenys Live » mélange la marque de l'éditeur et le produit. Le nom doit être court, se prononcer en français comme en anglais, et rester distinct des services de télévision existants.

## Décision

1. Le produit s'appelle **Prisme**. Image : la lumière décomposée en couleurs, comme la télé rangée en genres ; elle rejoint la direction artistique du site (orange et sarcelle, halos).
2. Changent : tout texte visible (nom sous l'icône, écran d'accueil, chargement, texte de partage, landing, film de démo, documentation produit).
3. Ne changent pas : l'identifiant Android `com.trigenys.live`, les noms de paquets et de thèmes, le nom du dépôt `Trigenys/trigenys-live`. Changer l'`applicationId` ferait d'une mise à jour une nouvelle app (les APK installés ne se mettraient plus à jour). Trigenys reste l'éditeur.
4. Les documents historiques (ADR-001, études de recherche, passations) gardent l'ancien nom.

## Conséquences

- Avant toute publication : vérifier la disponibilité de la marque (OAPI, INPI), du nom sur le Play Store et des domaines. Une recherche web rapide le 2026-12-09 n'a trouvé ni appli ni chaîne nommée Prisme ; ce n'est pas une recherche d'antériorité.
- Le film de démo (`web/public/demo/`) doit être rendu de nouveau depuis `design/film-demo/` pour afficher le nouveau nom.
- Renommer le dépôt ou l'identifiant plus tard fera l'objet d'une ADR distincte.
