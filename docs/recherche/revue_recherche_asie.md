# Recherche asiatique : ce qu'elle apporte au direct élastique

Les équipes chinoises, coréennes et singapouriennes qui font tourner Kuaishou, Douyin, Alibaba ou travaillent avec eux apportent quatre idées directement utiles à Trigenys Live : régler l'agressivité du lecteur personne par personne d'après ce qui fait vraiment partir les gens (les coupures, de loin), borner le temps de téléchargement par les erreurs passées plutôt que par un facteur fixe, dimensionner le préchargement selon la probabilité d'être regardé, et, à plus long terme, améliorer l'image sur le téléphone lui-même quand le réseau est trop faible.

## Régler le lecteur

### Ce qui fait partir les spectateurs

Le résultat le plus utile vient de Kuaishou et de l'université Tsinghua : sur leur plateforme, l'effet des coupures sur le taux d'abandon d'un segment est d'environ un ordre de grandeur au-dessus de celui des changements de qualité, et de deux au-dessus de celui de la qualité elle-même ([Jia 2025](https://doi.org/10.1145/3718958.3750526)). Leur système LingXi ne remplace pas l'algorithme de qualité : il règle, pour chaque utilisateur, un seul paramètre d'agressivité en simulant l'avenir (Monte-Carlo sur le débit récent) et en le cherchant par optimisation bayésienne, déclenchée après deux coupures. En test A/B sur 8 % du trafic pendant 10 jours, le temps de coupure a baissé de 1,3 % pour une qualité moyenne stable, et jusqu'à environ 15 % chez les utilisateurs sous 2 Mbit/s ; les personnes les plus sensibles aux coupures recevaient un réglage plus prudent. Pour nous, cela répond directement au premier défaut de notre rapport (un score aux poids fixés à la main) : mesurer à quel moment les spectateurs quittent une chaîne, et régler le palier de retard et la prudence de la qualité par personne.

### Choisir la qualité sous incertitude

Une équipe Tsinghua–Alibaba montre qu'en direct à faible latence, la mesure du débit elle-même est faussée par les temps morts entre morceaux de segment, et que le lecteur gagne à choisir la qualité contre le pire cas plausible plutôt que contre une estimation moyenne ([Chen 2025](https://doi.org/10.1109/infocom55648.2025.11044628)). Leur borne haute du temps de téléchargement est mise à jour à partir des erreurs d'estimation passées ; retirer cette partie « robuste » coûte 3 à 18 % de score dans leurs essais, et l'ensemble gagne 39 à 104 % de score sur des traces FCC, 3G/HSDPA et de vraies sessions d'un service de commerce en direct. Notre v3 utilise encore un facteur de prudence fixé à la main ; la remplacer par une borne tirée des erreurs passées est le changement le plus direct à tester. Le même article signale un biais que notre simulateur ignore : un lecteur collé au direct attend que les segments soient publiés, et ces attentes font sous-estimer le débit si on ne les filtre pas.

### Vitesse de lecture et retard

Le schéma HYSA de l'université de communication de Chine règle la vitesse entre 0,95× et 1,05× selon le remplissage du buffer, choisit la qualité qui minimise le retard après téléchargement, et saute des images quand le retard dépasse un seuil calculé par la perte de qualité qu'il entraîne ([Peng 2019](https://doi.org/10.1145/3343031.3356049)). Il obtient le meilleur score de son banc d'essai, mais coupe plus que MPC et saute plus d'images : le gain vient du retard et de la qualité, pas de la fluidité. Ses bornes de vitesse rejoignent celles de notre v3 (0,96–1,04×), et le saut d'images est une alternative à étudier pour le bouton « Revenir au direct », à condition de mesurer ce qu'il coûte.

## Au-delà du lecteur

### Précharger sans gaspiller

Pour le préchargement des vidéos suivantes, l'équipe Tsinghua–Université nationale de Singapour qui a organisé le défi de l'ACM Multimedia 2022 formule le problème comme un gain d'expérience moins un coût de bande passante, et constate que 8 des 10 meilleures équipes utilisaient des règles simples (seuils de buffer par vidéo, courbes de rétention) plutôt que de l'apprentissage, les deux approches apprises se classant 8e et 10e ([Zuo 2022](https://doi.org/10.1145/3503161.3551584)). Chez ByteDance, DeLoad dimensionne chaque morceau préchargé selon le temps de visionnage prédit (une loi de Weibull estimée par vidéo, par utilisateur et par durée) ; déployé sur Douyin, il a réduit la bande passante de 3,76 % tout en augmentant légèrement le temps de visionnage, et retirer l'estimation du temps de visionnage faisait chuter son score hors ligne d'environ 76 % ([Liu 2025](https://arxiv.org/abs/2510.18459), prépublication). Une étude présentée à SIGCOMM 2025 sur Douyin et Kuaishou chiffre ce gaspillage comme un coût majeur pour les plateformes ([E 2025](https://doi.org/10.1145/3718958.3754346) (not read in full)). Pour Trigenys Live, nos swipes d'accueil donnent justement une probabilité a priori par genre : précharger la chaîne suivante d'autant plus qu'elle a des chances d'être regardée, et pas du tout en mode économie de données.

### Améliorer l'image sur le téléphone

L'équipe du KAIST montre qu'un téléphone peut agrandir une vidéo 240p en 1080p en temps réel grâce à un réseau de neurones appliqué à quelques images clés, les autres réutilisant le résultat via le codec VP9 : 48 à 74 images par seconde selon l'appareil, y compris un Redmi Note 7 d'entrée de gamme de 2019, avec 18 à 22 % de bande passante en moins à expérience égale ([Yeo 2020](https://doi.org/10.1145/3372224.3419185)). Le coût est réel : 48 à 75 % d'énergie en plus qu'une lecture sans réseau de neurones, un modèle à entraîner par vidéo, et aucun résultat pour des téléphones plus modestes. Pour le direct, la même équipe entraîne le modèle en ligne au point d'entrée du flux ([Kim 2020](https://doi.org/10.1145/3387514.3405856) (not read in full)). C'est une piste de fond pour les réseaux très faibles, pas une priorité immédiate.

### Le côté diffuseur du direct

Pour les chaînes qui seraient diffusées depuis le Cameroun même, le goulot est le lien montant du diffuseur. Une équipe de l'université de Pékin et de ByteDance montre qu'un encodeur en temps réel envoie souvent moins que le débit disponible, ce qui fausse l'estimation du débit des algorithmes classiques et provoque des coupures ; leur contrôle par image, déployé sur une plateforme de 250 millions d'utilisateurs dans plus de 150 pays, a réduit le taux de coupure jusqu'à 14,1 % et augmenté le débit vidéo de 14,4 % ([Liu 2026](https://doi.org/10.1145/3774904.3792535)). Chez Kuaishou, l'échelle de qualités elle-même est réglée en temps réel pour le direct ([Sheng 2026](https://doi.org/10.1145/3767308.3835122) (not read in full)), ce qui prolonge notre ajout d'un palier à 145 kbit/s.

## Les réseaux camerounais

La seule étude scientifique trouvée sur la qualité perçue des réseaux mobiles au Cameroun vient de l'université de Buea ([Osee 2025](https://doi.org/10.1109/access.2025.3637159)). Sur 1 934 sessions recueillies pendant environ trois mois dans sept villes, dont Douala, Yaoundé, Buea et Garoua, chaque mesure de débit faite avec une application de test était suivie d'un questionnaire. La latence mesurée va de moins de 2 ms à plus de 1 000 ms, beaucoup d'utilisateurs jugent mauvaise une expérience où la vidéo met plus de 30 s à se charger, et les seuils qui ressortent de leur modèle sont une latence au-delà de 200 ms et un débit descendant sous 2,35 Mbit/s. L'étude ne détaille ni les opérateurs ni la part 3G et 4G, et il s'agit de mesures ponctuelles, pas de l'évolution du débit seconde par seconde dont notre simulateur a besoin. Le jeu de données est annoncé sous licence CC-BY sur Zenodo, alors que l'article dit que les données brutes ont été supprimées après l'étude : il faut vérifier ce que le fichier contient. S'il donne bien la répartition des débits et des latences, il permettrait de calibrer des réseaux simulés « camerounais » en attendant nos propres mesures.

## Ce qui reste ouvert

Hors de cette étude de Buea, aucun de ces travaux ne mesure de réseaux africains, et nous n'avons trouvé aucune étude scientifique publiée d'Inde ou du Japon sur ce sujet précis. LingXi, DeLoad et l'article Tsinghua–Alibaba visent des retards et des débits bien plus confortables que les nôtres. Leur leçon commune, mesurer le comportement réel des spectateurs et régler l'algorithme dessus, suppose que Trigenys Live enregistre dès le prototype les abandons de chaîne, les coupures et le débit.

## Pistes pour une v4

1. Enregistrer à chaque segment : débit, buffer, retard, coupure, abandon de la chaîne. C'est la condition de tout le reste.
2. Remplacer le facteur de prudence fixe par une borne haute du temps de téléchargement tirée des erreurs passées, et filtrer les temps d'attente au bord du direct dans la mesure du débit.
3. Régler le palier de retard et la prudence par spectateur d'après ses abandons, d'abord avec quelques réglages candidats simulés sur son débit récent.
4. Précharger la chaîne suivante selon la probabilité qu'elle soit regardée, tirée des swipes d'accueil puis de l'historique.
5. Calibrer des réseaux simulés sur le jeu de données de Buea, s'il contient bien les débits et latences mesurés.
6. Garder l'amélioration d'image sur le téléphone pour plus tard, après mesure des téléphones réellement utilisés au Cameroun.
