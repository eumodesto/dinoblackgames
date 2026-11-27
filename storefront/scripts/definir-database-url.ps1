# Grava o DATABASE_URL do Supabase (projeto dinoblack-ecommerce) no storefront/.env.local.
# A senha é pedida sem aparecer na tela e não fica no histórico do terminal.
#
# Uso (na raiz do repositório):
#   powershell -ExecutionPolicy Bypass -File storefront\scripts\definir-database-url.ps1

$ErrorActionPreference = "Stop"

$ref  = "attsyfzrmnzjknvqpwnp"
$host_ = "aws-1-ca-central-1.pooler.supabase.com"
$port = 5432   # pooler em modo sessão (na 6543, consultas com parâmetros em paralelo travam com o driver postgres)
$envFile = Join-Path $PSScriptRoot "..\.env.local"

if (-not (Test-Path $envFile)) { throw "Arquivo não encontrado: $envFile" }

$secure = Read-Host "Senha do banco do Supabase (dinoblack-ecommerce)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if ([string]::IsNullOrWhiteSpace($plain)) { throw "Senha vazia; nada foi alterado." }

$encoded = [Uri]::EscapeDataString($plain)
$url = "postgresql://postgres.${ref}:${encoded}@${host_}:${port}/postgres"
$plain = $null; $encoded = $null

Copy-Item $envFile "$envFile.bak" -Force
$lines = [IO.File]::ReadAllLines((Resolve-Path $envFile))
$found = $false
$out = foreach ($l in $lines) {
  if ($l -match '^DATABASE_URL=') { $found = $true; "DATABASE_URL=$url" } else { $l }
}
if (-not $found) { $out = @($out) + "DATABASE_URL=$url" }
[IO.File]::WriteAllLines((Resolve-Path $envFile), [string[]]$out, (New-Object Text.UTF8Encoding $false))
$url = $null

Write-Host "DATABASE_URL gravado em storefront\.env.local (backup em .env.local.bak)." -ForegroundColor Green
Write-Host "Reinicie o servidor do localhost para valer."

