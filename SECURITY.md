# Security Policy

## Supported Versions

Only the latest state of `main` is actively maintained for security fixes.

---

## Reporting a Vulnerability (Private Only)

**Never open a public GitHub Issue for security vulnerabilities, exposed credentials, or authorization flaws.**

To report a security issue privately:
1. Open the repository **Security → Advisories → Report a vulnerability** page on GitHub (Private Vulnerability Reporting).
2. If you do not have access to GitHub Advisories, notify a repository Owner privately via direct internal team communication.

---

## Mandatory Security Rules for Contributors

- **Secrets Management:** Never commit `.env` files, MongoDB Atlas credentials, private keys, or API tokens to Git history. Keep `.env.example` strictly limited to placeholders.
- **Credential Rotation:** If a credential is ever committed or exposed, revoke/rotate it immediately and purge it before continuing work.
- **Authentication & Authorization:**
  - Verify `RS256` / `ES256` JWT signatures, `iss`, `aud`, `exp`, and `nbf` on all protected endpoints.
  - Derive user ownership strictly from verified JWT claims (`req.user.userId`) — never trust user IDs or emails passed freely in request bodies.
  - Enforce granular permissions (`course:create`, `lesson:create`) on privileged mutations.
- **Input & Response Safety:** Validate all body, param, and query inputs with strict Zod schemas (`.strict()`) and return explicit DTOs without exposing answers, explanations, or stack traces in production.

---

## Dependency Security & Audit Policy

- **Production Blocking Gate:** `security.yml` runs `npm audit --omit=dev --audit-level=high` as a blocking check without `continue-on-error: true`.
- **Remediated Production Risk:** `mongoose` was upgraded to `^9.13.6` (bundled `mongodb` driver `~7.9`), resolving critical/high/moderate driver advisories (`GHSA-qmhq-mh7j-xr7c`, `GHSA-77w5-j825-v4qm`, `GHSA-c5cf-gf4q-92vj`).
- **Documented Dev-Tooling Exception:** Remaining moderate `glob`/`minimatch` advisories in `jest@30.5.2` affect test-runner development dependencies only (`--omit=dev` reports 0 vulnerabilities) and are monitored via grouped weekly Dependabot PRs.

