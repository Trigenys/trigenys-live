# Essai terrain : lecteur par défaut contre v6

But : recueillir des traces réseau réelles au Cameroun, puis comparer le lecteur par défaut (ExoDefault) et la v6 sur ces traces (étape R1, puis l'A/B de WP-09). La v6 n'est pas acceptée : cet essai sert à la juger.

## 1. Installer

1. Sur le téléphone, ouvrir `https://github.com/Trigenys/trigenys-live/releases/latest/download/Prisme.apk` (première release qui contient le netlogger, v0.5.0 ou plus).
2. Autoriser l'installation depuis le navigateur si Android le demande. Une version déjà installée est mise à jour, ses réglages sont conservés.

## 2. Accorder les mesures

- À l'accueil, accepter l'accord pour les mesures. Si l'app est déjà installée, aller dans Réglages et activer « Aider à améliorer la lecture ».
- Sans cet accord, aucune trace n'est écrite. Les traces restent sur le téléphone (au plus 20 Mo, les plus anciennes sont effacées) ; rien n'est envoyé automatiquement.
- Le signal radio (dBm) n'apparaît que sur Android 10 ou plus récent.

## 3. Ouvrir le panneau caché

Réglages, puis appuyer **7 fois sur le titre « À propos »**. Trois réglages apparaissent :

- **Algorithme de lecture v6 (expérimental)** : choix du lecteur. Malgré le libellé, il ne s'applique qu'après fermeture complète de l'app (voir plus bas).
- **Panneau de débogage** : palier, estimation, retard cible et vitesse sur la vidéo (v6 seulement).
- **Exporter les traces réseau** : visible seulement quand le panneau de débogage est activé.

## 4. Mener les séances

- **Une séance = un seul lecteur**, d'au moins 10 minutes sur la même chaîne. Alterner d'une séance à l'autre : v6 désactivée, puis v6 activée, puis désactivée, et ainsi de suite.
- Après avoir changé de lecteur, **fermer complètement l'app** (la retirer des applications récentes), puis la rouvrir : le lecteur n'est créé qu'au démarrage.
- Chaque ouverture de l'app produit un fichier `netlog-NNNNNN.tsv`, numérotés dans l'ordre. Fermer l'app à la fin de chaque séance pour que les fichiers ne mélangent pas deux lecteurs.
- Noter chaque séance sur une ligne : heure de début, lecteur (défaut ou v6), lieu, opérateur, réseau affiché par le téléphone, et ce qui a été vu (coupures, image floue, retard). L'ordre des séances permet de retrouver le fichier.

Conditions à couvrir, avec chaque lecteur, sur au moins 2 opérateurs et 2 villes (Douala, Yaoundé) :

| Condition | Exemple |
|---|---|
| 3G | réseau forcé en 3G dans les réglages du téléphone, ou une zone qui n'a que la 3G |
| 4G | réseau normal en ville |
| Wi-Fi | à la maison ou au bureau |
| En déplacement | taxi, moto, bus : un trajet d'au moins 10 minutes |
| Heures chargées | 12 h à 14 h et 19 h à 22 h |

Objectif de R1 : au moins 20 trajets d'au moins 10 minutes.

## 5. Exporter et envoyer

1. Panneau caché, activer « Panneau de débogage », puis appuyer sur « Exporter les traces réseau ».
2. Android propose les applications de partage : choisir WhatsApp, Gmail ou Drive, et m'envoyer **tous** les fichiers `netlog-*.tsv` accompagnés de la liste des séances.
3. Les fichiers ne contiennent ni position, ni identifiant du téléphone, ni nom de chaîne : seulement le temps, le débit, l'attente avant le premier octet, les coupures, le type de réseau, l'opérateur et le signal.

## 6. Vérifier sur le web avec `?algo=v6`

Le lecteur web v6 n'existe que dans l'outil interne Prisme, jamais sur le site public.

```
cd web
npm ci
npm run build:interne
npm start
```

Ouvrir `http://127.0.0.1:4321/prisme`, lancer une chaîne, puis `http://127.0.0.1:4321/prisme?algo=v6` et la même chaîne. Sans le paramètre, c'est le lecteur hls.js habituel. Pour simuler un réseau faible : outils de développement du navigateur, onglet Réseau, limitation « 3G lente ». Une coupure se simule en passant en « Hors ligne » quelques secondes.

À ce jour, le web ne produit pas de trace : seules les traces Android servent à la décision.
