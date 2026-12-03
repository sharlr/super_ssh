# SSH Cloud Manager

Self-hosted SSH workspace under active development. The repository contains a Next.js web client, NestJS API and isolated local development dependencies. Current working features include account registration, organization-scoped host inventory, encrypted credential identities, SSH terminal streaming and explicit host-key approval. It is still an early development build and is **not production-ready**.

## Current capabilities

- Organization-scoped registration and login (12+ character passwords; Node.js scrypt password hashing).
- Organization-scoped SSH host inventory create, read, update and delete operations.
- Credential identity storage using AES-256-GCM envelope-ready encryption. The vault master key is supplied at runtime and never stored in PostgreSQL.
- SSH terminal sessions over Socket.IO WebSockets using the backend SSH2 transport.
- Strict SSH host-key verification: unknown keys are blocked and must be explicitly verified and approved before retrying.
- Metadata-only audit events for key operations.
- Responsive Next.js workspace with host and credential management and xterm.js terminal UI.

## Requirements

- Node.js 20+
- pnpm 10+
- Docker Compose

## Local setup

1. Copy root `.env.example` to `.env`; set a unique PostgreSQL password.
2. Start local data services: `docker compose up -d`.
3. Copy `apps/api/.env.example` to `apps/api/.env`. Keep its database URL aligned with the root Compose credentials. Generate `SESSION_SIGNING_SECRET` with `openssl rand -hex 32` and `VAULT_MASTER_KEY` with `openssl rand -base64 32`.
4. Install dependencies: `pnpm install`.
5. Generate Prisma client and create the development schema: `pnpm --filter @sshcloud/api db:generate` then `pnpm --filter @sshcloud/api exec prisma db push`.
6. Start API and web: `pnpm dev`.

API listens on port 4000; web on port 3000. The API refuses to start if its signing secret or vault key is missing or invalid. The API loads `apps/api/.env` when started from its workspace directory.

## API routes

- `POST /api/auth/register` — { email, name, password, organizationName }
- `POST /api/auth/login` — { email, password }
- `GET /api/hosts`, `POST /api/hosts`, `PUT /api/hosts/:id`, `DELETE /api/hosts/:id`
- `GET /api/hosts/:id/host-keys`
- `POST /api/hosts/:id/host-keys/:keyId/trust`
- `POST /api/hosts/:id/host-keys/:keyId/reject`
- `GET /api/identities`, `POST /api/identities`, `DELETE /api/identities/:id`
- `GET /api/audit`
- `GET /api/health`
- Socket.IO namespace `/terminal`: `terminal:start`, `terminal:input`, `terminal:resize`, `terminal:stop`.

Authenticated HTTP routes require `Authorization: Bearer <token>`; the terminal socket uses `auth.token` during the handshake. Initial tokens expire after 12 hours and are scoped to one organization membership.

## Important security limitations

- The bearer-token flow is an initial development mechanism. Do not expose this build publicly until secure HttpOnly cookies, CSRF protection, MFA, refresh-token rotation, rate limiting and security review are complete.
- Password hashing currently uses Node.js scrypt with a random salt. Apply deployment-specific work-factor review and account rate limits before production.
- Never commit real `.env` files or production credentials.
- Never reuse a vault master key across environments. Back up encrypted database data and vault key material separately; losing the key makes stored identities unrecoverable.
- The terminal backend requires an encrypted identity assigned to the host. Secrets are decrypted only in API process memory for connection setup.
- Unknown or changed SSH host keys are blocked. Compare the displayed SHA-256 fingerprint with a trusted value obtained independently from the server administrator before approving it.
- PostgreSQL and Redis must remain private; do not expose them to the internet.

## Deployment

No deployment automation is provided. Nothing in this repository has been deployed to your VPS. The local Compose file starts only the project's PostgreSQL and Redis development services on loopback ports 5439 and 6389. Do not deploy until session hardening, tenant-isolation tests, SSH algorithm review, backup/restore, monitoring and a security review are complete.

## Documentation

- [Architecture](docs/architecture.md)
- [Security baseline](docs/security.md)
- [Development roadmap](docs/development-roadmap.md)
- [API reference](docs/api.md)
