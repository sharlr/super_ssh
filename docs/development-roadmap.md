# Development roadmap

## Phase 0 — Repository foundation (current)

- Monorepo and package boundaries
- Local PostgreSQL / Redis development services
- Web workspace shell and host inventory preview
- API health endpoint
- Architecture, threat model and delivery gates

## Phase 1 — Identity and inventory

- Prisma schema and migrations
- User authentication, organization membership and RBAC
- Host CRUD, groups, tags and connection profiles
- SSH identities and encrypted vault service
- Audit events and input validation

Acceptance: users can create and organize hosts; cross-organization access tests pass; no secret is returned by inventory endpoints.

## Phase 2 — SSH terminal

- Dedicated SSH worker using ssh2
- Strict known-host verification and explicit trust workflow
- Authenticated WebSocket terminal gateway
- xterm.js terminal tabs, resize and reconnect handling
- Session lifecycle, timeouts and audit metadata

Acceptance: end-to-end terminal tests against a disposable SSH test server; host-key mismatch blocks connection; disconnect releases resources.

## Phase 3 — SFTP and productivity

- SFTP browser, upload/download and transfer progress
- Snippets with variable validation and execution confirmation
- Host search, folders, favorites and bulk operations

Acceptance: path traversal tests, file size limits, transfer interruption and permission tests.

## Phase 4 — Port forwarding

- Remote forwarding first; local forwarding only where the server-side topology supports it
- Strict destination allowlists and policy controls
- Tunnel lifecycle and audit trail

A browser-only product cannot bind a listener on the user's local workstation. Local SOCKS/local port forwarding that must listen on the user's computer requires a separately installed desktop companion or agent. Do not label server-side forwarding as equivalent.

## Phase 5 — Team and synchronization

- Multi-user organizations, invitations and role management
- Device/session management and encrypted cloud sync
- Optional shared vault entries with explicit access grants

Acceptance: authorization matrix tests, revocation propagation and concurrent update tests.

## Phase 6 — Production hardening

- Docker images, health checks, non-root runtime and isolated networks
- Reverse-proxy integration guide (manual, separate from app deployment)
- Backups, restore drills, monitoring, rate limits and security review
- Upgrade and rollback procedures

## Working rules

- Implement in small reviewable commits on a feature branch.
- Add unit and integration tests alongside each security-sensitive feature.
- Never use real production credentials in fixtures or CI.
- Keep deployment changes isolated from other applications on the VPS.
- Do not merge to main or deploy to production without explicit approval.
