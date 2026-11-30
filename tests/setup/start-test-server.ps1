# Starts the SMTP sink and `next dev` for testing. See docs/testing/TEST_PLAN.md section 3.
# Non-empty values set here win over .env, so mail goes to the local sink only.
# Real Blob uploads are paused (2026-11-30, Vercel Blob usage warning): the guard stays on by default.
# Pass -Blob only when the user approves a real Blob upload round. -NoBlob is kept for old commands.
param([switch]$Blob, [switch]$NoBlob)
if ($NoBlob) { $Blob = $false }

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root

function Test-Port([int]$Port) {
  $client = New-Object Net.Sockets.TcpClient
  try {
    $client.Connect('127.0.0.1', $Port)
    return $true
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

foreach ($port in 3000, 2525) {
  if (Test-Port $port) {
    throw "Port $port is in use. Another session or a stale server may be running. Nothing was started."
  }
}

$dotEnvLine = Get-Content .env | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
if ($dotEnvLine -notmatch '@(localhost|127\.0\.0\.1|\[::1\])[:/]') {
  throw 'DATABASE_URL in .env does not point to localhost. Nothing was started.'
}

$tmp = Join-Path $root 'tests\.tmp'
New-Item -ItemType Directory -Force $tmp | Out-Null
Remove-Item (Join-Path $tmp 'smtp-sink.jsonl') -ErrorAction SilentlyContinue

$env:SMTP_HOST = '127.0.0.1'
$env:SMTP_PORT = '2525'
$env:SMTP_SECURE = 'false'
$env:SMTP_USER = 'test'
$env:SMTP_PASS = 'test'
$env:FRONTEND_URL = 'http://localhost:3000'
$env:AUTH_URL = 'http://localhost:3000'
Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue
Remove-Item Env:ALLOW_REAL_SMTP_IN_DEV -ErrorAction SilentlyContinue
if ($Blob) {
  $env:ALLOW_REAL_BLOB_IN_DEV = 'true'
} else {
  Remove-Item Env:ALLOW_REAL_BLOB_IN_DEV -ErrorAction SilentlyContinue
}

$sink = Start-Process node -ArgumentList 'tests/setup/smtp-sink.mjs' -PassThru -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $tmp 'sink.log') -RedirectStandardError (Join-Path $tmp 'sink.err.log')
$web = Start-Process cmd.exe -ArgumentList '/c npm run dev > tests\.tmp\dev.log 2>&1' -PassThru -WindowStyle Hidden

@{ sink = $sink.Id; web = $web.Id; blob = [bool]$Blob; startedAt = (Get-Date).ToString('o') } |
  ConvertTo-Json | Set-Content (Join-Path $tmp 'server.json') -Encoding UTF8

for ($i = 0; $i -lt 90 -and -not (Test-Port 3000); $i++) { Start-Sleep -Seconds 1 }
if (-not (Test-Port 3000)) {
  throw 'Web server did not open port 3000 in 90 seconds. See tests\.tmp\dev.log, then run the stop script.'
}
Write-Output "Test server ready. web pid=$($web.Id) sink pid=$($sink.Id) realBlob=$([bool]$Blob)"
