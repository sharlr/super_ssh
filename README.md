# SSH Cloud Manager

Self-hosted SSH workspace under active development. The repository contains a Next.js web client, NestJS API and Docker Desktop development setup. Current working features include account registration, organization-scoped host inventory, encrypted credential identities, SSH terminal streaming and explicit host-key approval. This is an early development build, **not production-ready**.

## Current capabilities

- Organization-scoped registration and login (12+ character passwords; Node.js scrypt password hashing).
- Organization-scoped SSH host inventory create, read, update and delete.
- Credential identities encrypted using AES-256-GCM. The vault master key is supplied at runtime and never stored in PostgreSQL.
- SSH terminal sessions over Socket.IO WebSockets using the backend SSH2 transport.
- Strict SSH host-key verification: unknown keys are blocked and require explicit fingerprint verification and approval.
- Metadata-only audit events.
- Responsive Next.js workspace, host and credential management, and xterm.js terminal UI.

## Run locally with Docker Desktop (Windows)

This setup is separate from any other Docker projects on your computer. It uses its own Compose project name, bridge network and named volumes. It does not use `container_name`, does not stop or modify other containers, and binds all published ports to loopback only.

1. Install/start Docker Desktop and ensure its Linux container engine is running.
2. Open PowerShell in this repository folder.
3. Run:

   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\scripts\start-local.ps1
   ```

4. Open **http://localhost:18081**.
5. API health check: **http://localhost:18082/api/health**.

The launcher creates a local ignored `.env` with cryptographically generated development secrets if it does not exist. It checks the four dedicated ports before starting and stops without changing anything if one is occupied.

### Local ports

| Service | Local binding |
|---|---:|
| Web UI | 127.0.0.1:18081 |
| API / WebSocket | 127.0.0.1:18082 |
| PostgreSQL | 127.0.0.1:15439 |
| Redis | 127.0.0.1:16389 |

PostgreSQL and Redis are not exposed on your LAN. App containers communicate over their private Compose network.

### Stop the app

Run:

```powershell
.\scripts\stop-local.ps1
```

This stops and removes only this project's containers and network. Database/cache named volumes are preserved. To remove this project's data as well, use the explicit destructive command:

```powershell
docker compose -f docker-compose.local.yml -p ssh-cloud-manager-local down -v
```

Do not run the command with `-v` unless you intentionally want to erase this application's local database and Redis data.

### View logs

```powershell
docker compose -f docker-compose.local.yml -p ssh-cloud-manager-local logs -f
```

## Requirements

- Docker Desktop with Linux containers enabled.
- Windows PowerShell 5.1 or PowerShell 7.

No local Node.js or pnpm installation is required for the Docker Desktop workflow.

## Security notes

- Never commit real `.env` files or production credentials.
- Never reuse a vault master key across environments. Back up encrypted database data and vault key material separately; losing the key makes stored identities unrecoverable.
- Unknown or changed SSH host keys are blocked. Compare the displayed SHA-256 fingerprint with a trusted value obtained independently from the server administrator before approving it.
- The bearer-token authentication flow is development-only. HttpOnly secure cookies, CSRF protection, MFA, refresh-token rotation, rate limiting and a security review are required before public exposure.
- SSH terminal sessions originate from the API container. Make sure the machine running Docker has network access to the target SSH servers.

## Deployment status

**Not deployed to your VPS.** These files are only for a local Docker Desktop development run. They do not configure Nginx, alter your VPS, or deploy anything remotely.

## Documentation

- [Architecture](docs/architecture.md)
- [Security baseline](docs/security.md)
- [Development roadmap](docs/development-roadmap.md)
- [API reference](docs/api.md)
