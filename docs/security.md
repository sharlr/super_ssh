# Security baseline and threat model

## Assets to protect

SSH private keys, passwords, API/session signing keys, organization data, host inventory, terminal streams, audit records and backup archives.

## Secret storage

- Encrypt passwords, private keys and passphrases using envelope encryption with AES-256-GCM and a unique random nonce per encryption operation.
- The vault master key must be supplied at runtime from a secret manager or root-readable host secret file. It must never be stored in PostgreSQL, Git, a container image, frontend configuration or logs.
- Persist ciphertext, nonce, authentication tag, key version and non-sensitive metadata only.
- Use authenticated encryption; reject tampered ciphertext. Plan key rotation and tested recovery before production.
- Decrypt only in worker memory immediately before use. Zero buffers where practical; understand that garbage-collected runtimes cannot guarantee complete memory erasure.

## Authentication and authorization

- Use secure, HttpOnly, SameSite cookies; enable Secure in production.
- Hash passwords with Argon2id. Support MFA before production release.
- Apply rate limits and account lockout protections to authentication and sensitive actions.
- Enforce organization membership, role and host-level grants on every API and WebSocket action.
- Use short-lived, scoped session tickets for terminal WebSockets. Never put bearer tokens in query strings.
- Protect state-changing cookie-authenticated routes against CSRF.

## SSH transport

- Verify server host keys against a known-host store. Unknown keys require explicit fingerprint confirmation; changed keys fail closed.
- Restrict algorithms to currently supported secure choices; do not re-enable deprecated algorithms for convenience.
- Apply connection, authentication, idle and total-session timeouts.
- Never expose arbitrary worker filesystem access, unrestricted shell execution through the API process, or user-controlled executable paths.
- Treat terminal output and SFTP filenames as untrusted content.

## Application and infrastructure

- Validate all request DTOs; use parameterized database access.
- Apply CSP and standard security headers. Restrict CORS to configured origins.
- Do not log credentials, private-key content, decrypted secrets, terminal payloads or session tokens.
- Run containers as non-root, drop capabilities, use read-only filesystems where feasible and pin production image versions.
- Keep PostgreSQL and Redis private to the application network. Do not publish database ports publicly.
- Back up encrypted data and vault key material separately. Test restore procedures and key recovery.
- Record security-relevant metadata: actor, organization, host, action, timestamp, outcome and source address where appropriate.

## Release gates

No production credentials or public exposure until authentication, tenant isolation, host-key verification, vault tests, dependency scanning, backup/restore, rate limiting and security review are complete.
