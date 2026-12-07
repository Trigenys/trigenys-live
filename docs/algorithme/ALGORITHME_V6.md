# Algorithme de lecture du direct : v6 (« direct élastique »)

Référence d'implémentation : `rd/simulateur_v6.py` (classe `ElastiqueV6`, avec `steady=True, replace=True`). Elle hérite des réglages de `rd/simulateur_v4.py` (`BEST_V4 = (300, 90, 30, False)`).

Segments HLS de 4 s. Échelle de qualités : 145 / 365 / 730 / 1100 / 2000 / 3000 kbit/s.

## 1. Différé élastique (vitesse de lecture)

- Le lecteur vise un retard cible sur le direct, compris entre 12 et 60 s, réglé à la seconde près.
- Il le rejoint en jouant entre **0,96×** et **1,04×** : vitesse = 1 + 0,01 × écart (en s), avec une zone morte de 2 % du retard cible (1 s au moins).
- **Urgence** : si le tampon tombe sous 1,5 segment, il ralentit jusqu'à **0,92×**.

## 2. Retard cible

```
besoin  = moyenne + 3 × écart-type des durées de coupure réseau vues   (pondérées, voir mémoire)
voulu   = max(besoin + 2 × segment + 1 s,
              12 + 30 × variabilité_du_débit + 15 × coupures_de_lecture_des_180_dernières_s)
si voulu > cible : cible = voulu                                  (montée immédiate)
sinon, après 90 s sans coupure de lecture : cible = cible − 1 s   (descente lente)
```

Mémoire des coupures : dans la session, le poids d'une coupure vaut exp(−âge / 300 s). Le poids est divisé par 2 à chaque nouvelle session sur le même réseau. Une coupure dont le poids passe sous 0,05 est oubliée.

## 3. Mesure du débit

- Le débit est mesuré sur la **seconde moitié** de chaque téléchargement, pour ne pas compter le démarrage lent de TCP qui suit chaque pause du direct.
- L'estimation retenue est min(moyenne glissante rapide, moyenne glissante lente).

## 4. Choix de la qualité

- Qualité visée : la plus haute qui tient sous facteur(tampon) × estimation.
- Montée : **un cran à la fois**, seulement si le tampon dépasse min(10 s, 0,75 × (retard − segment)), et au plus une montée toutes les 8 s.
- Descente retenue tant que le tampon dépasse 2 segments et que la qualité actuelle reste sous (facteur + 0,3) × estimation.
- Abandon d'un téléchargement qui ne finira pas avant que le tampon soit vide : on repasse au palier le plus bas.

## 5. Amélioration pendant les pauses (« par rapprochement »)

Quand le segment suivant n'est pas encore publié, le lien est libre. On remplace alors le segment en tampon le plus proche de la tête de lecture qui remplit trois conditions :
- il se trouve à au moins **1,5 segment** de la tête de lecture ;
- sa qualité est inférieure à la qualité visée d'au moins `min_gain` crans (1 par défaut, 2 en mode économie) ;
- le téléchargement est prudemment possible avant l'échéance : taille / (0,7 × estimation) < écart − 1 segment.

On abandonne le remplacement si le segment visé passe à moins d'un segment de la tête de lecture.

**Coût** : environ 8 % des données téléchargées sont jetées (2,7 % avec `min_gain = 2`). Le **mode économie de données**, activé par défaut hors Wi-Fi au Cameroun, est à trancher en bêta.

## 6. Côté serveur

- CDN ou origine qui envoie avec **BBR**, et pas CUBIC (voir `DECISIONS.md`, banc d'émulation).
- HTTP/3 en option, à évaluer en A/B.
- Échelle de qualités à revoir avec un codec plus efficace pour le palier bas (piste « compression »).

## Correspondance Media3 / ExoPlayer (Android)

| Règle | Point d'entrée Media3 |
|---|---|
| 1, 2 | `LivePlaybackSpeedControl` sur mesure (`setTargetLiveOffsetOverrideUs`, vitesse) |
| 3, 4 | `ExoTrackSelection` / `AdaptiveTrackSelection` sur mesure, avec un `BandwidthMeter` qui mesure la seconde moitié de chaque transfert (`TransferListener`) |
| 5 | Remplacement de segments : pas de support natif dans HLS / Media3, à développer (chargeur dédié ou `MediaSource` sur mesure) |
| Délai d'expiration 8 s | `DefaultHttpDataSource` (défaut 8 000 ms), ou `HttpEngine` / Cronet pour HTTP/3 |
