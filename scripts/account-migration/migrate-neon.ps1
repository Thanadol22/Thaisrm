<#
  Copy the production Neon database (old account) to the new Neon account.

  Source : NEON_URL      in .env  (current production, project thaisrm-2) - read only
  Target : NEON_URL_NEW  in .env  (new account, project thaisrm)          - overwritten

  Usage (from the repo root):
    powershell -ExecutionPolicy Bypass -File scripts/account-migration/migrate-neon.ps1 -Step dump
    powershell -ExecutionPolicy Bypass -File scripts/account-migration/migrate-neon.ps1 -Step restore
    powershell -ExecutionPolicy Bypass -File scripts/account-migration/migrate-neon.ps1 -Step verify
    powershell -ExecutionPolicy Bypass -File scripts/account-migration/migrate-neon.ps1 -Step all

  The script never prints connection strings, only host names.
#>
param(
  [ValidateSet('dump', 'restore', 'verify', 'all')]
  [string]$Step = 'all',
  [string]$DumpFile = ''
)

$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$pgBin = 'C:\Program Files\PostgreSQL\18\bin'
$backupDir = Join-Path (Split-Path $repo -Parent) 'neon-backup'

function Read-DotEnv([string]$name) {
  $line = Get-Content (Join-Path $repo '.env') | Where-Object { $_ -match "^$name=" } | Select-Object -First 1
  if (-not $line) { return $null }
  $v = $line.Substring($name.Length + 1).Trim()
  if ($v.StartsWith('"') -and $v.EndsWith('"')) { $v = $v.Substring(1, $v.Length - 2) }
  if ($v -eq '') { return $null }
  return $v
}

# pg_dump/pg_restore must use the direct host, not the -pooler (PgBouncer) host
function Get-DirectUrl([string]$url) { return ($url -replace '-pooler\.', '.') }
function Get-HostOf([string]$url) { if ($url -match '@([^/:]+)') { return $Matches[1] } return '?' }

$src = Read-DotEnv 'NEON_URL'
$dst = Read-DotEnv 'NEON_URL_NEW'
$old = Read-DotEnv 'NEON_URL_OLD'
if (-not $src) { throw 'NEON_URL is missing in .env' }
if (-not $dst) { throw 'NEON_URL_NEW is missing in .env (paste the new Neon connection string first)' }

$srcD = Get-DirectUrl $src
$dstD = Get-DirectUrl $dst
$srcHost = Get-HostOf $srcD
$dstHost = Get-HostOf $dstD

# Safety: the target must never be either production database
foreach ($prod in @($src, $old)) {
  if ($prod -and ((Get-HostOf (Get-DirectUrl $prod)) -eq $dstHost)) {
    throw "NEON_URL_NEW points at a production database ($dstHost). Aborting."
  }
}

Write-Host "Source (read only) : $srcHost"
Write-Host "Target (overwrite) : $dstHost"
New-Item -ItemType Directory -Force $backupDir | Out-Null

if ($Step -in @('dump', 'all')) {
  $DumpFile = Join-Path $backupDir ("thaisrm-{0}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
  Write-Host "`n[1/3] pg_dump -> $DumpFile"
  & "$pgBin\pg_dump.exe" --format=custom --no-owner --no-acl --dbname=$srcD --file=$DumpFile
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed ($LASTEXITCODE)" }
  Write-Host ("      done, {0:N1} MB" -f ((Get-Item $DumpFile).Length / 1MB))
}

if ($Step -in @('restore', 'all')) {
  if (-not $DumpFile) {
    $DumpFile = (Get-ChildItem $backupDir -Filter 'thaisrm-*.dump' | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
  }
  if (-not $DumpFile -or -not (Test-Path $DumpFile)) { throw 'No dump file found. Run -Step dump first.' }
  Write-Host "`n[2/3] pg_restore $DumpFile -> $dstHost (drops and recreates objects on the target)"
  & "$pgBin\pg_restore.exe" --clean --if-exists --no-owner --no-acl --single-transaction --dbname=$dstD $DumpFile
  if ($LASTEXITCODE -ne 0) { throw "pg_restore failed ($LASTEXITCODE)" }
  Write-Host '      done'
}

if ($Step -in @('verify', 'all')) {
  Write-Host "`n[3/3] Comparing row counts"
  Push-Location $repo
  try {
    node scripts/account-migration/verify-row-counts.js
    if ($LASTEXITCODE -ne 0) { throw 'Row counts differ' }
  } finally { Pop-Location }
}
