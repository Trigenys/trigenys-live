# Application Android : à venir

Kotlin, Jetpack Compose, Media3 (ExoPlayer, HLS).

## Premiers jalons

1. **Logger de mesure.** Une petite app autonome, ou un module, qui télécharge un flux de test en continu et enregistre chaque seconde :
   - le débit, l'aller-retour et les retransmissions ;
   - l'opérateur, le type de réseau (3G, 4G), la force du signal et l'antenne ;
   - une position approximative, uniquement avec le consentement de l'utilisateur.

   Le but est de produire les premières traces camerounaises.
2. **Lecteur v6.** Un `LivePlaybackSpeedControl` sur mesure, un choix de qualité sur mesure avec une mesure du débit sur la seconde moitié de chaque transfert, puis le remplacement de segments. Spécification : `../docs/algorithme/ALGORITHME_V6.md`.
3. **Bêta et test A/B** tiré au sort entre la v4 et la v6, avec collecte anonyme des sessions.
