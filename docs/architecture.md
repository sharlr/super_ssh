# Architecture

## System boundaries

The browser is an untrusted client. It never opens raw SSH sockets and never receives stored private keys or vault master keys. All SSH protocol work runs in a dedicated backend worker boundary. The web UI communicates with the API over HTTPS and authenticated WebSockets.

```text
Browser (Next.js + xterm.js)
  | HTTPS / WSS
  v
API (NestJS: auth, tenancy, host inventory, policy, audit)
  | PostgreSQL / Redis
  +---------------------------+
  |                           |
  v                           v
PostgreSQL                 Redis
(control-plane data)       (ephemeral session coordination)
  |
  v
SSH execution workers (ssh2; isolated runtime)
  |
  +--> SSH hosts / bastions / SFTP endpoints
```

## Monorepo boundaries

- `apps/web`: Next.js user interface; terminal rendering with xterm.js.
- `apps/api`: NestJS HTTP API and WebSocket gateway.
- `apps/worker` (planned): SSH connection lifecycle, terminal streams, SFTP and forwarding.
- `packages/database` (planned): Prisma schema, migrations and database client.
- `packages/shared` (planned): validated API DTOs and shared domain types.

The API and SSH worker should run with separate service identities and least-privilege permissions. The worker should not have broad access to the API's signing secrets.

## Core domain

- User, Organization, Membership, Role and Permission
- Host, HostGroup, HostTag and HostAccessGrant
- Identity, EncryptedSecret, KnownHostKey
- TerminalSession, SessionEvent and AuditEvent
- Snippet, Tunnel and SftpTransfer
- VaultKeyVersion and RecoveryMetadata

Every organization-owned row has an organization identifier. Authorization is checked server-side for every read, write, terminal operation and transfer. Never trust a tenant or user identifier supplied by the browser without resolving it from the authenticated principal.

## Data and session flow

1. User authenticates and selects an organization.
2. API resolves membership and policy; host inventory returns metadata only.
3. User requests a connection. API checks host access and identity access.
4. Worker retrieves the minimum secret material through a narrowly scoped vault operation, decrypts in memory, verifies the SSH host key, then connects.
5. Terminal bytes flow worker -> authenticated WebSocket -> xterm.js. Input flows in the reverse direction.
6. Session close destroys the SSH transport, releases ephemeral resources and writes a metadata-only audit event.

## SSH host-key policy

Use strict host-key checking. An unknown key produces a pending trust decision showing the fingerprint and algorithm; a changed key blocks connection and raises a security warning. Do not silently accept keys and do not implement an "accept all" production mode. Store keys per host/port and support controlled key rotation.

## Deployment topology

Development Compose currently starts only dedicated PostgreSQL and Redis services. Application containers and production Compose profiles will be added after health checks and build verification. Production should use a dedicated Compose project, network and named volumes, with only the web ingress bound to loopback (planned `127.0.0.1:18081`, subject to a fresh port check). Nginx configuration is deliberately outside this repository's automatic deployment steps.

## Scale and availability

Start with one API instance and one worker for the first self-hosted installation. Redis coordinates ephemeral session ownership and pub/sub; PostgreSQL is the durable source of truth. Horizontal worker scaling requires explicit session affinity and worker leases. Never persist live terminal buffers or decrypted credentials.
