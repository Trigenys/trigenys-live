# Algorithme de lecture du direct : v6 (« direct élastique »)

Référence d'implémentation : `rd/simulateur_v6.py` (classe `ElastiqueV6`, avec `steady=True, replace=True, min_gain=1`). Elle hérite de `rd/simulateur_v4.py` (`BEST_V4 = (300, 90, 30, False)`), lui-même hérité de `simulateur_v3.py` puis `simulateur_v2.py`. **En cas d'écart entre ce document et le Python, le Python fait foi** ; les vecteurs de conformité (`rd/conformite/`) le vérifient.

Segments HLS de 4 s (`SEG`). Échelle de qualités : 145 / 365 / 730 / 1100 / 2000 / 3000 kbit/s.

## 1. Différé élastique (vitesse de lecture)

- Le lecteur vise un retard cible sur le direct, compris entre 12 et 60 s, réglé à la seconde près.
- Il le rejoint en jouant entre **0,96×** et **1,04×** : vitesse = 1 + 0,01 × écart (en s), avec une zone morte de max(1 s, 2 % du retard cible).
- **Urgence** : si le tampon tombe sous 1,5 segment (6 s), il ralentit jusqu'à **0,92×**.
- **Rampe** : la vitesse ne varie que de **0,02 par seconde** (lissage), dans les deux sens, y compris vers 0,92×.

## 2. Retard cible

```
besoin  = moyenne + 3 × écart-type des durées de coupure réseau vues   (pondérées, voir mémoire)
          si le poids total des coupures < 1 : besoin = 1,5 × la plus longue
voulu   = max(besoin + 2 × segment + 1 s,
              12 + 30 × variabilité_du_débit + 15 × coupures_de_lecture_des_180_dernières_s)
si voulu > cible : cible = voulu                                  (montée immédiate)
sinon : cible = cible − 1 s, seulement si 90 s se sont écoulées depuis la
        dernière coupure de lecture ET depuis la dernière montée de la cible (descente lente)
cible bornée à [12 s ; 60 s], arrondie à la seconde supérieure
```

`variabilité_du_débit` = écart-type / moyenne des 8 derniers débits mesurés, bornée à [0 ; 1] ; vaut **0,3** s'il y a moins de 3 mesures.

Mémoire des coupures : le poids d'une coupure vaut exp(−âge / 300 s). À l'import d'une session précédente sur le même réseau, les poids sont **divisés par 2** et une coupure dont le poids passe sous 0,05 est oubliée. Elle garde les 30 dernières coupures (poids, durée). **La mémoire exportée contient aussi le retard cible** (la session suivante repart de cette cible).

**Coupure réseau** (« outage ») : le débit instantané passe sous **50 kbit/s** pendant un transfert ; sa durée est comptée à la reprise. Seuil et fenêtre (1 s glissante) sont des constantes à recalibrer avec les traces netlogger ; le cœur reçoit l'évènement déjà détecté (`onOutage`), la détection reste dans l'adaptateur.

## 3. Mesure du débit

- Le débit est mesuré sur la **seconde moitié** de chaque téléchargement, pour ne pas compter le démarrage lent de TCP qui suit chaque pause du direct. Si le point milieu est à 0,05 s ou moins de la fin (`t − moitié ≤ 0,05 s`), on retombe sur la mesure du téléchargement entier.
- L'estimation retenue est **min(moyenne rapide α = 0,5, moyenne lente α = 0,1)**.
- Équivalence : le cœur est **strictement équivalent** entre Python, Kotlin et TypeScript (vecteurs). La *mesure* du débit côté web (hls.js, flux `fetch`) est **approchée**, pas exacte : elle n'a pas les mêmes points d'échantillonnage que le simulateur.

## 4. Choix de la qualité

- Qualité visée : la plus haute dont le débit est ≤ **facteur × estimation**, avec
  `facteur = (0,5 + 0,45 × clip((tampon − segment) / (4 × segment), 0, 1)) × (1 − 0,25 × variabilité_du_débit)`.
- Montée : **un cran à la fois**, seulement si le tampon est **supérieur ou égal** à min(10 s, 0,75 × (retard − segment)), et au plus une montée toutes les 8 s.
- Descente retenue tant que le tampon est ≥ 2 segments et que la qualité actuelle reste sous (facteur + 0,3) × estimation.
- **Abandon** d'un téléchargement : se déclenche si les octets restants ne seront pas reçus avant que le tampon soit vide (durée restante > tampon). Le moteur ne l'évalue que si le téléchargement dure depuis plus de 1 s, que la lecture est en cours et que la qualité en cours n'est pas déjà la plus basse. À l'abandon : le débit observé (au moins 1 kbit/s) alimente l'estimateur, et on repasse au palier le plus bas.

## 5. Amélioration pendant les pauses (« par rapprochement »)

Quand le segment suivant n'est pas encore publié, le lien est libre. Le moteur teste un remplacement toutes les 0,25 s, seulement si la lecture est en cours et pas en rebuffering. On remplace le segment en tampon le plus proche de la tête de lecture qui remplit trois conditions :
- il se trouve à au moins **1,5 segment** de la tête de lecture (`REPLACE_MARGIN`) ;
- sa qualité est inférieure à la qualité visée d'au moins `min_gain` crans (1 par défaut, 2 en mode économie) ;
- le téléchargement est prudemment possible avant l'échéance : débit du palier × segment / max(0,7 × estimation, 1) < avance − 1 segment.

On abandonne le remplacement si le segment visé passe à moins d'un segment de la tête de lecture.

**Coût** : environ 8 % des données téléchargées sont jetées (2,7 % avec `min_gain = 2`). Le **mode économie de données**, activé par défaut hors Wi-Fi au Cameroun, est à trancher en bêta.

## 6. Côté serveur

- CDN ou origine qui envoie avec **BBR**, et pas CUBIC (voir `DECISIONS.md`, banc d'émulation).
- HTTP/3 en option, à évaluer en A/B.
- Échelle de qualités à revoir avec un codec plus efficace pour le palier bas (piste « compression »).

## Contrat du cœur (indépendant du lecteur)

Le cœur ne dépend d'aucun lecteur, horloge, réseau ni stockage. Entrées : `observe(débit, durée)`, `onStall`, `onOutage(durée)`, `onSegmentAppended(maintenant, tampon, retard)`, `chooseBitrate`, `onAbandon(débit)`, `shouldAbandon`, `pickReplacement`, `playbackRate(tampon, retard, dt)`, `setCur`, `setLadder(kbps[])`, import/export de mémoire. `setLadder` change l'échelle (pistes d'une autre chaîne, plafond d'économie de données) **sans toucher à l'état réseau** (estimation, échantillons, coupures, cible, dernière montée) ; la qualité courante est ramenée au palier valide le plus proche. La division des poids par 2 est réservée à une **nouvelle session réseau** (démarrage de l'app, changement de réseau) ; une reprise dans la même session (`reprise = true`) garde les poids tels quels. Le changement de chaîne ne recrée pas le cœur. `setLadder` et la reprise sont couverts par des tests jumeaux (Kotlin `SetLadderTest`, TS `setladder.test.ts`), sans vecteur Python : à ajouter au simulateur si le comportement doit y être figé. Les vecteurs `rd/conformite/vecteurs_v6.json` (générés par `generer_vecteurs.py`, vérifiés par `--check`) fixent : décisions discrètes identiques, valeurs continues à 1e-9. `qoe_v6.json` fixe la QoE de bout en bout sur 3 traces complètes (0,5 %).

## Correspondance Media3 / ExoPlayer (Android)

| Règle | Point d'entrée Media3 |
|---|---|
| 1, 2 | `LivePlaybackSpeedControl` sur mesure (`setTargetLiveOffsetOverrideUs`, vitesse) |
| 3, 4 | `ExoTrackSelection` / `AdaptiveTrackSelection` sur mesure, avec un `BandwidthMeter` qui mesure la seconde moitié de chaque transfert (`TransferListener`) |
| 5 | Remplacement de segments : pas de support natif dans HLS / Media3, à développer (chargeur dédié ou `MediaSource` sur mesure) |
| Délai d'expiration 8 s | `DefaultHttpDataSource` (défaut 8 000 ms), ou `HttpEngine` / Cronet pour HTTP/3 |
