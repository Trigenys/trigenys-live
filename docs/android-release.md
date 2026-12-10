# APK : signature, release et mise à jour

## Flux
1. Commits conventionnels sur `main` → Release Please (réutilisable AppFactory `reusable-release.yml`) ouvre la PR de version.
2. Fusion de la PR → tag `vX.Y.Z` + GitHub Release.
3. Le job `android` de `.github/workflows/release.yml` construit l'APK **signé** du SHA exact du tag (R8 activé), vérifie la signature avec `apksigner`, puis joint à la release :
   `Prisme-vX.Y.Z.apk`, `Prisme-vX.Y.Z.apk.sha256`, `latest.json`, et `Prisme.apk` (copie à nom stable : lien direct du site et du QR code, `releases/latest/download/Prisme.apk`).
4. L'appli lit `latest.json` (Réglages → Mise à jour) sur le premier miroir qui répond, télécharge l'APK (avec repli sur les autres miroirs), vérifie le SHA-256, puis l'installe **par-dessus** l'ancienne version par une session `PackageInstaller` (données conservées). Android 12+ : confirmation système à la première mise à jour intégrée, silencieuse ensuite (Prisme devient l'installeur). La signature doit être identique : d'où la clé stable ci-dessous.

`versionCode = major*10000 + minor*100 + patch` (calculé par le workflow) ; en local : 0.1.0 / 1.

## Première release
Lancer le workflow « Release » à la main avec `release_as = 0.1.0`, puis fusionner la PR de version.

## Clé de signature (à faire une fois, en local)
```
powershell -ExecutionPolicy Bypass -File tools\android\new-release-key.ps1
```
Crée `%USERPROFILE%\.keystores\prisme-release.jks` (mot de passe aléatoire affiché une seule fois),
pose les 4 secrets ci-dessous par `gh` et affiche l'empreinte SHA-256 du certificat. Relancé, il ne
régénère jamais une clé existante : il redemande le mot de passe et repose les secrets.
Certificat de la clé `prisme` (`%USERPROFILE%\.keystores\prisme-release.jks`), SHA-256 :
`FA:47:DE:7D:3D:90:87:D4:40:66:AC:65:16:21:20:EB:C8:AE:C6:7A:45:A9:85:FC:4E:5D:BA:06:19:EC:71:03`
Le workflow refuse de publier un APK signé par un autre certificat.

Secrets du dépôt : `PRISME_KEYSTORE_B64`, `PRISME_KEYSTORE_PASSWORD`, `PRISME_KEY_ALIAS`, `PRISME_KEY_PASSWORD`.
**Sauvegarder `prisme-release.jks` hors dépôt (gestionnaire de mots de passe)** : perdue, plus aucune mise à jour n'est possible, il faut désinstaller. Ne jamais la committer. Sans ces secrets, le job échoue volontairement (pas de release non signée).

## Miroirs
`BuildConfig.UPDATE_MIRRORS` : manifestes `latest.json` essayés dans l'ordre, séparés par `;` (https seulement).
Par défaut : GitHub seul. Pour un APK, l'appli essaie l'URL du manifeste puis le même nom de fichier à côté
des autres manifestes ; seul le SHA-256 du manifeste fait foi.

Miroir VPS (facultatif, actif quand `PRISME_MIRROR_URL` est défini) : le workflow construit l'appli avec
`<PRISME_MIRROR_URL>/latest.json;<GitHub latest>`, publie d'abord sur GitHub, puis copie l'APK et un
`latest.json` réécrit (apkUrl du miroir) par `scp`, renommage atomique du manifeste, contrôle par `curl`.

| Réglage du dépôt | Type | Exemple |
|---|---|---|
| `PRISME_MIRROR_URL` | variable | `https://<domaine>/releases` |
| `PRISME_MIRROR_TARGET` | variable | `<utilisateur>@<hôte>:/srv/prisme-releases` |
| `PRISME_MIRROR_KNOWN_HOSTS` | variable | sortie de `ssh-keyscan -t ed25519 <hôte>` |
| `PRISME_MIRROR_SSH_KEY` | secret | clé privée dédiée, droits d'écriture limités au dossier |

Côté serveur, Caddy sert le dossier comme pour Flux : `handle_path /releases/* { root * /srv/prisme-releases; header Cache-Control "no-cache"; file_server }`.

## Dépôt privé (prévu)
Un dépôt privé rend les releases GitHub inaccessibles à l'appli : le miroir VPS devient alors la seule
source. Le bouton « Télécharger l'APK » du site doit pointer vers le miroir.

## Écart AppFactory
`appfactory-project-automation` fournit Release Please (réutilisé tel quel) mais pas de variante Android
(il existe `release-dotnet-desktop` et `release-tauri-desktop`). Le job `android` est donc un contournement local, temporaire :
proposer `release-android.yml` (build signé, vérification apksigner, SHA-256, `latest.json`) côté plateforme, puis retirer ce job.
