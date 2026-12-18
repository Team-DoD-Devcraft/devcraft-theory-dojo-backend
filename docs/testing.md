# Testing Guide

## Test Organization

- `tests/unit/` — Pure business logic, asymmetric `RS256`/JWKS verification, `requirePermission`, DTO answer-stripping, strict Zod + 3-tier URL validation, and mocked Supertest admin lifecycle / recovery suites (runs completely offline).
- `tests/integration/` — Express + Supertest suites verifying health/readiness probes, auth guards, grading/XP idempotency, concurrent Counter allocations, archive/restore hierarchy, and crash recovery against an **isolated** MongoDB instance (`MONGO_URI_TEST`).

## Commands

```bash
npm run lint           # Run ESLint across src/, tests/, and scripts/
npm run format:check   # Verify Prettier formatting
npm test               # Run Jest unit + integration suites (--runInBand)
npm run test:debug     # Diagnose open handles if tests ever hang
```

## Isolated Database Integration Testing Configuration

Full database integration testing runs against an **isolated local or CI MongoDB database** (`mongodb://127.0.0.1:27017/...` in CI via GitHub Actions `mongo:7` service container):

1. **Isolated Local / CI Database (`MONGO_URI_TEST`):** Use an isolated local MongoDB database (see `.env.test.example`), never production or staging `MONGO_URI`. Automated tests **strictly read `MONGO_URI_TEST` only** (zero fallback to `MONGO_URI`) and refuse `mongodb+srv://` / `.mongodb.net` hosts by default unless `ALLOW_REMOTE_TEST_DB=true` is explicitly set for a dedicated remote test DB.
2. **Restricted Remote Test DB (Optional):** If running against a dedicated remote Atlas test database (`devcraft_theory_dojo_test` with a scoped user restricted solely to `devcraft_theory_dojo_test`), keep Network Access restricted to approved runner IPs (**never `0.0.0.0/0`**) and set `ALLOW_REMOTE_TEST_DB=true` explicitly.
3. **Offline Fallback Behavior:** When `MONGO_URI_TEST` is unset locally, unit tests and HTTP/auth/validation integration assertions still run, while DB-dependent integration tests are skipped. Do not report live DB integration validation as complete unless `MONGO_URI_TEST` connected cleanly.
