# Stops only the processes recorded by start-test-server.ps1. Never kills other sessions' servers.
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$stateFile = Join-Path $root 'tests\.tmp\server.json'

if (-not (Test-Path $stateFile)) {
  Write-Output 'No recorded test server.'
  exit 0
}

$state = Get-Content $stateFile -Raw | ConvertFrom-Json
foreach ($id in $state.web, $state.sink) {
  if (Get-Process -Id $id -ErrorAction SilentlyContinue) {
    & taskkill /PID $id /T /F | Out-Null
  }
}
Remove-Item $stateFile
Write-Output 'Test server stopped.'
