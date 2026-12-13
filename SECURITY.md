# Security Policy

## Supported Versions

Only the latest state of `main` is actively maintained for security fixes.

---

## Reporting a Vulnerability

**Do not open a public GitHub Issue for security bugs, leaked credentials, or authorization flaws.**

If you discover a security vulnerability in this service:
1. Notify the Team Lead and repository Owners privately through internal team communication.
2. Create a private internal tracking item tagged as **Security (Critical/High)** with reproduction steps and affected files.

---

## Mandatory Security Rules for Contributors

- **Secrets Management:** Never commit `.env` files, MongoDB Atlas credentials, private keys, or API tokens to Git history. Always use placeholders in `.env.example`.
- **Credential Rotation:** If a credential is ever pushed to Git, revoke/rotate it immediately and purge it before continuing work.
- **Authentication & Authorization:**
  - Verify `RS256` / `ES256` JWT signatures, `iss`, `aud`, `exp`, and `nbf` on all protected endpoints.
  - Derive user ownership strictly from verified JWT claims (`req.user.userId`) — never trust user IDs or emails passed freely in request bodies.
  - Enforce granular permissions (`course:create`, `lesson:create`) on privileged mutations.
- **Input & Response Safety:** Validate all body/param/query inputs with strict Zod schemas (`.strict()`) and return explicit DTOs without exposing answers, explanations, or stack traces in production.
