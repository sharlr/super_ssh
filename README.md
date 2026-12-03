# SSH Cloud Manager

A self-hosted, browser-based SSH workspace inspired by the workflows of Termius. The control plane and SSH execution services run on infrastructure you own; connection metadata and encrypted secrets are stored in your PostgreSQL database.

> **Status:** Foundation phase. This repository is being built incrementally. Do not expose it publicly or connect production SSH credentials until the security review and deployment hardening phases are complete.

## Product scope

- Organize SSH hosts into folders and groups.
- Store reusable SSH identities and encrypted credentials.
- Open browser terminal sessions with xterm.js over authenticated WebSockets.
- Support multiple terminal tabs and session lifecycle management.
- Maintain host-key fingerprints and require explicit trust on first connection.
- Add SFTP file browsing/transfers, snippets, and port-forwarding in later phases.
- Support multiple users, organizations, roles, audit events, and cloud synchronization.
- Deploy as an isolated Docker Compose stack behind a reverse proxy configured separately.

## Planned stack

- Web: Next.js, React, TypeScript, Tailwind CSS, xterm.js.
- API / SSH worker: NestJS, Node.js, ssh2, WebSockets.
- Persistence: PostgreSQL + Prisma.
- Ephemeral coordination: Redis.
- Runtime: Docker Compose.

## Security baseline

- SSH private keys and passwords are never stored in plaintext.
- Application secrets and the vault master key are injected at runtime and are not committed to Git.
- SSH host-key verification is mandatory; unknown or changed keys require explicit user action.
- SSH execution happens on the server, never directly in browser JavaScript.
- Enforce tenant ownership and authorization on every API and WebSocket operation.
- Do not log passwords, private keys, session payloads, or decrypted secrets.
- Use TLS at the reverse proxy and restrict the application listener to loopback by default.

## Repository layout

See [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md), and [docs/development-roadmap.md](docs/development-roadmap.md).

## Development

The first implementation slice will establish the monorepo, local infrastructure, API contracts, and a usable host-management/terminal workspace. See the per-package READMEs as they are added.

## Deployment

Production deployment instructions will be added after the first tested application slice. The application will use a dedicated Compose project, network, and named volumes. It will not modify existing containers, firewall rules, or Nginx configuration automatically.
