# SSH Cloud Manager

Self-hosted SSH workspace under active development. The repository contains a Next.js web client, NestJS API and isolated local development dependencies. This is an early functional foundation, **not yet a production-ready SSH client**: SSH terminal transport, SFTP, port forwarding, MFA and production hardening remain planned milestones.

## Current capabilities

- Organization-scoped user registration and login (12+ character passwords; Node.js scrypt password hashing).
- Organization-scoped SSH host inventory create, read, update and delete operations.
- Encrypted credential identity storage using AES-256-GCM; the vault master key is supplied at runtime and never stored in PostgreSQL.
- Metadata-only audit event recording and retrieval.
- Initial Next.js host workspace preview.

## Requirements

- Node.js 20+
- pnpm 10+
- Docker Compose

## Local setup

1. Copy root `.env.example` to `.env`; set a unique PostgreSQL password.
2. Start local data services: `docker compose up -d`.
3. Copy `apps/api/.env.example` to `apps/api/.env`. Set the local Compose database URL, generate `SESSION_SIGNING_SECRET` with `openssl rand -hex 32`, and `VAULT_MASTER_KEY` with `openssl rand -base64 32`.
4. Install dependencies: `pnpm install`.
5. Generate Prisma client and create the development schema: `pnpm --filter @sshcloud/api db:generate` then `pnpm --filter @sshcloud/api exec prisma db push`.
6. Start API and web: `pnpm dev`.

API listens on port 4000; web on port 3000. The API refuses to start if its signing secret or vault key is missing or invalid.

## API routes

- `POST /api/auth/register` — { email, name, password, organizationName }
- `POST /api/auth/login` — { email, password }
- `GET /api/hosts`, `POST /api/hosts`, `PUT /api/hosts/:id`, `DELETE /api/hosts/:id`
- `GET /api/identities`, `POST /api/identities`, `DELETE /api/identities/:id`
- `GET /api/audit`
- `GET /api/health`

Authenticated routes require `Authorization: Bearer <token>`. Initial tokens are signed and expire after 12 hours, scoped to one organization membership. This initial bearer-token flow is for development only; secure HttpOnly cookies, CSRF controls, MFA and refresh-token rotation are required before public production exposure.

## Security notes

- Never commit real `.env` files or production credentials.
- Never reuse a vault master key across environments.
- Back up encrypted database data and vault key material separately; losing the key makes stored identities unrecoverable.
- The API stores encrypted credentials but does not yet execute SSH connections or expose a secret-decryption endpoint.
- Host-key verification must be enforced by the future SSH worker before connecting.
- Keep PostgreSQL and Redis private; do not expose them to the internet.

## Deployment

No deployment automation is provided in this phase. Nothing in this repository is deployed to your VPS. Do not deploy until terminal transport, host-key verification, tenant isolation tests, secure browser sessions, rate limits, backup/restore and security review are complete.

## Documentation

- [Architecture](docs/architecture.md)
- [Security baseline](docs/security.md)
- [Development roadmap](docs/development-roadmap.md)
- [API reference](docs/api.md)
