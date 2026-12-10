# APK : signature, release et mise à jour

## Flux
1. Commits conventionnels sur `main` → Release Please (réutilisable AppFactory `reusable-release.yml`) ouvre la PR de version.
2. Fusion de la PR → tag `vX.Y.Z` + GitHub Release.
3. Le job `android` de `.github/workflows/release.yml` construit l'APK **signé** du SHA exact du tag (R8 activé), vérifie la signature avec `apksigner`, puis joint à la release :
   `Prisme-vX.Y.Z.apk`, `Prisme-vX.Y.Z.apk.sha256`, `latest.json`.
4. L'appli lit `latest.json` (Réglages → Mise à jour), télécharge l'APK, vérifie le SHA-256, puis Android propose l'installation **par-dessus** l'ancienne version (données conservées). La signature doit être identique : d'où la clé stable ci-dessous.

`versionCode = major*10000 + minor*100 + patch` (calculé par le workflow) ; en local : 0.1.0 / 1.

## Première release
Lancer le workflow « Release » à la main avec `release_as = 0.1.0`, puis fusionner la PR de version.

## Clé de signature (à faire une fois, en local)
```
keytool -genkeypair -v -keystore prisme-release.jks -alias prisme -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 prisme-release.jks   # valeur de PRISME_KEYSTORE_B64
```
Secrets du dépôt : `PRISME_KEYSTORE_B64`, `PRISME_KEYSTORE_PASSWORD`, `PRISME_KEY_ALIAS`, `PRISME_KEY_PASSWORD`.
**Sauvegarder `prisme-release.jks` hors dépôt (gestionnaire de mots de passe)** : perdue, plus aucune mise à jour n'est possible, il faut désinstaller. Ne jamais la committer. Sans ces secrets, le job échoue volontairement (pas de release non signée).

## Dépôt privé (prévu)
Un dépôt privé rend `latest.json` et l'APK inaccessibles à l'appli. Avant le passage en privé :
publier `latest.json` et l'APK sur un hébergement public (site, Pages…) et construire l'appli avec
`-PupdateManifestUrl=https://…/latest.json` (champ `apkUrl` du manifeste à adapter dans le workflow). Le bouton « Télécharger l'APK » du site doit pointer au même endroit.

## Écart AppFactory
`appfactory-project-automation` fournit Release Please (réutilisé tel quel) mais pas de variante Android
(il existe `release-dotnet-desktop` et `release-tauri-desktop`). Le job `android` est donc un contournement local, temporaire :
proposer `release-android.yml` (build signé, vérification apksigner, SHA-256, `latest.json`) côté plateforme, puis retirer ce job.
