# Testing Guide

## Test Organization

- `tests/unit/` — Pure business logic, asymmetric `RS256`/JWKS verification, `requirePermission`, DTO answer-stripping, and mocked concurrent XP race guards (runs completely offline).
- `tests/integration/` — Express + Supertest route specs verifying `/api/health`, `/api/ready`, strict Zod `400` mass-assignment rejection, `401`/`403` access control, `404` checks, and live MongoDB grading/XP persistence when connected.

## Commands

```bash
npm run lint           # Run ESLint across src/ and tests/
npm run format:check   # Verify Prettier formatting
npm test               # Run Jest unit + integration suites (--runInBand)
npm run test:debug     # Diagnose open handles if tests ever hang
```

## Dedicated Database Integration Testing Configuration

Full database integration testing runs against an **isolated test database** after organization/repository setup:

1. **Dedicated Database & Scoped User:** Create a dedicated MongoDB Atlas test database (`devcraft_theory_dojo_test`) and a scoped test DB user (`theory_dojo_test_user` with `readWrite` restricted to `devcraft_theory_dojo_test` only).
2. **Environment Variable (`MONGO_URI_TEST`):** Integration tests prefer `MONGO_URI_TEST` before falling back to `MONGO_URI` (see `.env.test.example`). Store CI test credentials only in GitHub Actions Repository Secrets (`MONGO_URI_TEST`) — never commit real test credentials.
3. **Restricted Atlas Network Access:** Keep MongoDB Atlas Network Access restricted to approved developer/runner IPs (or private/peered runners). **Never open Atlas to `0.0.0.0/0` just to make tests pass.**
4. **Offline Fallback Behavior:** When neither `MONGO_URI_TEST` nor `MONGO_URI` is reachable, unit tests and HTTP/auth/validation integration assertions still run, while DB-dependent checks return cleanly under `if (!dbReady) return;`. Do not report full database integration validation as complete unless `dbReady === true`.
