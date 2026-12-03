$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker CLI not found. Start Docker Desktop and ensure its CLI is available."
}
docker info | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Docker Desktop is not running." }

if (-not (Test-Path ".env")) {
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $passwordBytes = New-Object byte[] 24
  $vaultBytes = New-Object byte[] 32
  $signingBytes = New-Object byte[] 32
  $rng.GetBytes($passwordBytes)
  $rng.GetBytes($vaultBytes)
  $rng.GetBytes($signingBytes)
  $password = -join ($passwordBytes | ForEach-Object { $_.ToString("x2") })
  $vault = [Convert]::ToBase64String($vaultBytes)
  $signing = -join ($signingBytes | ForEach-Object { $_.ToString("x2") })
  $rng.Dispose()
  @"
POSTGRES_DB=sshcloud
POSTGRES_USER=sshcloud
POSTGRES_PASSWORD=$password
SESSION_SIGNING_SECRET=$signing
VAULT_MASTER_KEY=$vault
"@ | Set-Content -Encoding ascii ".env"
  Write-Host "Created a local .env with cryptographically generated development secrets. Keep it private and do not commit it." -ForegroundColor Green
}

# Check only the four ports dedicated to this application; do not stop or modify other containers.
$ports = @(18081,18082,15439,16389)
foreach ($port in $ports) {
  $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if ($listener) { throw "Port $port is already in use. No containers were started or changed. Resolve the conflict, then rerun." }
}
docker compose -f docker-compose.local.yml -p ssh-cloud-manager-local up -d --build
if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed. Review the error above; existing unrelated containers were not targeted." }
Write-Host ""
Write-Host "SSH Cloud Manager is starting:"
Write-Host "  Web:       http://localhost:18081"
Write-Host "  API health http://localhost:18082/api/health"
Write-Host "  PostgreSQL 127.0.0.1:15439 (local only)"
Write-Host "  Redis      127.0.0.1:16389 (local only)"
Write-Host ""
docker compose -f docker-compose.local.yml -p ssh-cloud-manager-local ps
