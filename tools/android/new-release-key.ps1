<#
.SYNOPSIS
  Crée la clé de signature release de Prisme (une seule fois) et pose les 4 secrets GitHub du workflow.

.DESCRIPTION
  - La clé (.jks) est créée hors du dépôt. Si elle existe déjà, elle n'est JAMAIS régénérée : une nouvelle
    clé casserait les mises à jour, il faudrait désinstaller l'appli. On redemande alors le mot de passe pour
    reposer les secrets.
  - Le mot de passe est aléatoire et affiché une seule fois : à ranger dans le gestionnaire de mots de passe
    avec une copie du .jks.
  - Les secrets passent par un fichier temporaire supprimé aussitôt, jamais sur la ligne de commande.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\android\new-release-key.ps1
#>
param(
    [string]$KeystorePath = (Join-Path $HOME ".keystores\prisme-release.jks"),
    [string]$Alias = "prisme",
    [string]$Repo = "Trigenys/trigenys-live",
    [switch]$NoUpload
)
$ErrorActionPreference = "Stop"

function Find-Keytool {
    $cmd = Get-Command keytool -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @()
    if ($env:JAVA_HOME) { $candidates += Join-Path $env:JAVA_HOME "bin\keytool.exe" }
    $candidates += "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe"
    foreach ($c in $candidates) { if (Test-Path $c) { return $c } }
    throw "keytool introuvable : installe un JDK ou Android Studio, ou définis JAVA_HOME."
}

# keytool écrit ses messages d'info sur stderr : sous PowerShell 5.1 avec "Stop", ce serait une erreur fatale.
function Invoke-Keytool {
    $ErrorActionPreference = "Continue"
    $out = & $script:keytool @args 2>&1 | ForEach-Object { "$_" }
    return ,@($out)
}

function New-Password([int]$Length = 32) {
    $chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789".ToCharArray()
    $bytes = New-Object byte[] $Length
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

$script:keytool = Find-Keytool
$created = $false

if (Test-Path $KeystorePath) {
    Write-Host "Clé existante conservée : $KeystorePath" -ForegroundColor Yellow
    $secure = Read-Host "Mot de passe de la clé" -AsSecureString
    $password = [System.Net.NetworkCredential]::new("", $secure).Password
} else {
    New-Item -ItemType Directory -Force -Path (Split-Path $KeystorePath) | Out-Null
    $password = New-Password
    # PKCS12 : mot de passe du magasin = mot de passe de la clé.
    Invoke-Keytool -genkeypair -keystore $KeystorePath -storetype PKCS12 -alias $Alias `
        -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Prisme, O=Trigenys" `
        -storepass $password -keypass $password | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "keytool a échoué (code $LASTEXITCODE)." }
    $created = $true
}

# Vérifie le mot de passe et calcule l'empreinte SHA-256 du certificat (à documenter, comme Lock-Pay).
$cert = New-TemporaryFile
try {
    Invoke-Keytool -exportcert -keystore $KeystorePath -alias $Alias -storepass $password -file $cert | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Mot de passe ou alias incorrect pour $KeystorePath." }
    $fingerprint = (Get-FileHash $cert -Algorithm SHA256).Hash -replace "(..)(?!$)", '$1:'
} finally {
    Remove-Item $cert -Force
}

if (-not $NoUpload) {
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw "gh introuvable." }
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($KeystorePath))
    $tmp = New-TemporaryFile
    try {
        Set-Content -Path $tmp -Encoding ascii -Value @(
            "PRISME_KEYSTORE_B64=$b64",
            "PRISME_KEYSTORE_PASSWORD=$password",
            "PRISME_KEY_ALIAS=$Alias",
            "PRISME_KEY_PASSWORD=$password"
        )
        gh secret set -f $tmp -R $Repo
        if ($LASTEXITCODE -ne 0) { throw "gh secret set a échoué (code $LASTEXITCODE)." }
    } finally {
        Remove-Item $tmp -Force
    }
    Write-Host "Secrets posés sur $Repo." -ForegroundColor Green
}

Write-Host ""
Write-Host "Clé      : $KeystorePath"
Write-Host "Alias    : $Alias"
Write-Host "Empreinte: $fingerprint"
if ($created) {
    Write-Host ""
    Write-Host "Mot de passe (affiché une seule fois) : $password" -ForegroundColor Cyan
    Write-Host "À SAUVEGARDER MAINTENANT : ce mot de passe + une copie du .jks (gestionnaire de mots de passe)." -ForegroundColor Cyan
    Write-Host "Perdus = plus aucune mise à jour possible de l'appli installée." -ForegroundColor Cyan
}
