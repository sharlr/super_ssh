$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
docker compose -f docker-compose.local.yml -p ssh-cloud-manager-local down
Write-Host "SSH Cloud Manager containers stopped. Named data volumes were preserved."
