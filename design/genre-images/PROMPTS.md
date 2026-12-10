# Images de genre : prompts de génération

Une série de 11 images, une par genre, avec une direction artistique commune. Elles remplacent les photos Wikimedia Commons sur le site (`web/public/genres/`, en place depuis le 2026-12-09). L'app (`android/feature-onboarding/`) utilise encore les photos CC0 listées dans `IMAGES-CREDITS.md`.

## Direction retenue : montage « key art »

Chaque image est un montage de plusieurs scènes du genre, fondues les unes dans les autres comme une affiche de film : premier plan net, arrière-plans en profondeur, reflets et halos lumineux, étalonnage orange et sarcelle. Le tiers bas-gauche reste sombre pour le titre. Personnages d'Afrique de l'Ouest francophone, aucun texte ni logo.

Style commun, à ajouter à chaque prompt :

```text
Cinematic key-art montage blending several scenes into one composition, like a movie poster: sharp foreground subject, layered scenes receding in depth, lens flares, light leaks and soft glow between scenes, warm orange and deep teal color grade, francophone West African people and places, 4:3 landscape. Keep the lower-left third calm and dark. No text, no letters, no logos, no brand names, no watermarks.
```

| Code | Scènes du montage |
| --- | --- |
| `genre_sport` | footballeur en pleine frappe au premier plan, stade de nuit sous les projecteurs, supporters, autres sports en fond |
| `genre_info` | présentatrice en studio, carte du monde lumineuse, reporters sur le terrain, ville au coucher du soleil |
| `genre_films` | héros en gros plan, scènes d'action et de drame, ciel de coucher du soleil, salle de cinéma |
| `genre_series` | personnages de séries croisées, scènes nocturnes, intérieurs et rues éclairés |
| `genre_musique` | chanteuse au micro, scène de concert, musiciens ouest-africains, foule en liesse |
| `genre_enfants` | enfants aventuriers, animaux de dessin animé, paysage enchanté au coucher du soleil |
| `genre_docs` | éléphants dans la savane, ruines anciennes, volcan, baleine sous l'eau, voie lactée |
| `genre_religion` | fidèles en prière, lumière d'église par les vitraux, lever du soleil, bougies |
| `genre_generaliste` | famille devant la télé, au-dessus d'elle le sport, l'info, le concert et le film |
| `genre_divertissement` | animateur sur un plateau, danseurs, jury, public qui rit et applaudit, confettis |
| `genre_animes` | style anime, personnages inventés : épéiste à la lame de feu, mage aux éclairs, chanteuse sur scène, robot géant, cité futuriste africaine, cerisiers |

Pour les animés (et partout) : **uniquement des personnages inventés**. Une image qui reprend des personnages de séries existantes (*Demon Slayer*, *Jujutsu Kaisen*, *L'Attaque des Titans*…) est écartée, même si elle est réussie : droits d'auteur. Ajouter au prompt : `original characters only, not resembling any existing anime, manga or franchise character`.

Sources PNG dans `raw/` (non versionné), conversion par recadrage « cover » en 1600 × 1200 (WebP q74) et 800 × 600 (WebP q72).

## Première direction : photo unique (écartée)

Les sections suivantes décrivent la première direction (une photo réaliste par genre), gardée pour mémoire.

## Réglages

- Format : **4:3 paysage**, la plus haute résolution proposée (au moins 1600 × 1200).
- Modèle : un modèle photoréaliste.
- Générer 3 ou 4 variantes par genre et ne garder que la meilleure.
- Avant usage public : vérifier que le plan autorise l'usage commercial.

## Dépôt des images

Déposer l'image retenue dans `design/genre-images/raw/`, nommée `genre_<code>.png` ou `.jpg`. Le code est indiqué en titre de chaque prompt (par exemple `genre_sport.png`). Le recadrage, la conversion en WebP et l'intégration se font ensuite.

## Critères de choix

- Le genre se comprend en une seconde, même en vignette étroite (la bande centrale verticale doit rester lisible).
- Le tiers bas-gauche est calme et plutôt sombre : le nom du genre s'y affiche en gros.
- Aucun texte, logo, marque ou écran montrant une vraie chaîne. Écarter toute image avec des lettres déformées.
- Pas de mains ni de visages déformés : à vérifier en zoomant.
- Même lumière d'une image à l'autre (fin de journée chaude, ombres bleu-vert).

## Prompts

Chaque bloc se copie tel quel : le style commun y est déjà inclus.

### Sport · `genre_sport`

```text
Young footballers playing on a red-earth neighbourhood pitch, the ball in mid-air, dust kicked up around their feet, simple wooden goalposts, spectators at the edge of the field. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Info · `genre_info`

```text
Inside a television news studio seen from behind the cameras, a news anchor at a desk in soft focus, glowing studio monitors, silhouettes of the crew and studio lights. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Films · `genre_films`

```text
An open-air cinema night in a neighbourhood courtyard, a crowd seen from behind sitting on plastic chairs, faces lit by the bright glow of a large blank screen, projector beam cutting through the dark. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Séries · `genre_series`

```text
Three friends on a sofa in a living room at night watching a TV series together, seen from the side, lit only by the cool blue glow of the screen, one leaning forward in suspense. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Musique · `genre_musique`

```text
A live concert seen from the crowd, a singer's silhouette with a microphone on stage, raised hands in the foreground, warm stage lights and haze. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Enfants · `genre_enfants`

```text
Two young children sitting on a colourful carpet in front of a television, seen from behind and slightly to the side, laughing, toys scattered around, warm afternoon light. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Docs · `genre_docs`

```text
A herd of elephants crossing the savanna at golden hour, dust in the air, acacia trees, telephoto wildlife documentary look. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Religion · `genre_religion`

```text
A peaceful place of worship with beams of light falling through tall windows, a few people seated in quiet contemplation seen from behind, calm and respectful, no religious symbols in focus. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Généraliste · `genre_generaliste`

```text
A lively open-air street cafe at dusk where people of all ages gather around a television mounted on a wall, string lights, plates and drinks on the tables, everyone looking at the screen. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Divertissement · `genre_divertissement`

```text
A television game show stage with golden confetti falling, bright stage lights, an applauding studio audience in the foreground, festive energy. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

### Animés · `genre_animes`

```text
A teenager in a dark bedroom at night watching anime on a tablet, face softly lit by the screen, sketchbook with drawings on the desk, purple and orange neon glow from the window. Cinematic editorial photograph, warm golden-hour light with deep teal shadows, shallow depth of field, subtle natural film grain, photorealistic, set in francophone West Africa. Leave a calm, darker area in the lower-left third of the frame. No text, no letters, no logos, no brand names, no watermarks, no faces in frontal close-up.
```

## Génération par l'API Higgsfield

`generate.mjs` envoie chaque prompt au modèle SOUL (4:3, 1080p, 4 variantes) et dépose les variantes dans `raw/` (non versionné).

1. Créer une clé dans la console Higgsfield (`console.higgsfield.ai`).
2. Écrire, hors du dépôt, un fichier `~/.higgsfield.env` :

   ```text
   HF_API_KEY_ID=...
   HF_API_KEY_SECRET=...
   ```

3. Tester sur un genre, puis lancer le reste :

   ```bash
   node design/genre-images/generate.mjs --only sport
   node design/genre-images/generate.mjs
   ```

Le script est idempotent : un genre déjà présent dans `raw/` est sauté, et une requête relancée réutilise la même clé d'idempotence.
