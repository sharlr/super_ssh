# API reference

All HTTP API endpoints are prefixed with `/api`. JSON bodies are used. Protected routes require `Authorization: Bearer <token>`. The Socket.IO namespace uses `auth: { token }` during connection.

## Authentication

### POST /api/auth/register

Body: `{ "email": "admin@example.com", "name": "Admin", "password": "at-least-12-characters", "organizationName": "Operations" }`. Creates a user and OWNER membership in a new organization.

### POST /api/auth/login

Body: `{ "email": "admin@example.com", "password": "..." }`. Returns a token for the user's first organization membership.

## Hosts

- `GET /api/hosts` — list hosts scoped to the authenticated organization.
- `POST /api/hosts` — create with `{ name, hostname, port?, username, groupName?, notes?, identityId? }`.
- `PUT /api/hosts/:id` — update supplied host fields, organization-scoped.
- `DELETE /api/hosts/:id` — delete a host in the active organization.
- `GET /api/hosts/:id/host-keys` — list key fingerprints and trust status.
- `POST /api/hosts/:id/host-keys/:keyId/trust` — approve a previously observed key.
- `POST /api/hosts/:id/host-keys/:keyId/reject` — reject a key.

## Identities

- `GET /api/identities` — metadata only; ciphertext is never returned.
- `POST /api/identities` — `{ name, type: "PASSWORD" | "PRIVATE_KEY", username?, secret }`. Encrypts secret with AES-256-GCM.
- `DELETE /api/identities/:id` — refuses deletion while assigned to a host.

## Terminal socket

Connect to Socket.IO namespace `/terminal` with handshake auth `{ token }`.

- Client emits `terminal:start` with `{ hostId }`.
- Server emits `terminal:authenticated`, `terminal:ready`, `terminal:data`, `terminal:closed`, `terminal:error`, or `terminal:host-key-required`.
- Unknown host keys are recorded as PENDING and the SSH connection is rejected. The client must display the SHA-256 fingerprint and obtain independent verification before calling the trust endpoint. After trust, the client can retry the connection.
- Client emits `terminal:input` with `{ data }`, `terminal:resize` with `{ cols, rows }`, and `terminal:stop`.

## Audit

- `GET /api/audit` — latest 100 metadata-only events.

## Limitations

MFA, secure cookie sessions, refresh-token rotation, organization switching, invitations, SFTP, snippets, tunnels and comprehensive rate limiting are not implemented yet. The initial bearer-token session mechanism is for development only and must not be exposed publicly.
