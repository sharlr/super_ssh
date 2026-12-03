# Initial API reference

All endpoints are prefixed with `/api`. JSON bodies are used. Protected routes require `Authorization: Bearer <token>`.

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

## Identities

- `GET /api/identities` — metadata only; ciphertext is never returned.
- `POST /api/identities` — `{ name, type: "PASSWORD" | "PRIVATE_KEY", username?, secret }`. Encrypts secret with AES-256-GCM.
- `DELETE /api/identities/:id` — refuses deletion while assigned to a host.

## Audit

- `GET /api/audit` — latest 100 metadata-only events.

## Limitations

MFA, secure cookie sessions, refresh-token rotation, organization switching, invitations, host-key enrollment, terminal sessions, SFTP, snippets, tunnels and comprehensive rate limiting are not implemented in this increment. Do not expose the initial bearer-token session mechanism publicly.
