$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
docker compose -f docker-compose.local.yml -p ssh-cloud-manager-local down
Write-Host "SSH Cloud Manager containers stopped. Named data volumes were preserved."
