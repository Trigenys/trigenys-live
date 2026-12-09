# Enregistre la clé Higgsfield dans tools/higgsfield/.env.local (ignoré par Git).
# La saisie est masquée ; la clé n'est jamais affichée.
$ErrorActionPreference = 'Stop'
$secure = Read-Host -AsSecureString 'Colle ta clé Higgsfield (KEY_ID:KEY_SECRET) puis Entrée'
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim()
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if ($key -notmatch '^[^:\s]+:[^:\s]+$') {
  Write-Error 'Format attendu : KEY_ID:KEY_SECRET (un seul « : », sans espace). Rien n''a été écrit.'
}
$path = Join-Path $PSScriptRoot '.env.local'
[IO.File]::WriteAllText($path, "HF_CREDENTIALS=$key`n", (New-Object Text.UTF8Encoding $false))
$key = $null
Write-Host "Clé enregistrée dans $path (ignoré par Git)."
