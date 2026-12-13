# Testing Guide

## Test Organization

- `tests/unit/` — Pure business logic, asymmetric `RS256`/JWKS verification, `requirePermission`, DTO answer-stripping, and mocked concurrent XP race guards (runs completely offline).
- `tests/integration/` — Express + Supertest route specs verifying `/api/health`, `/api/ready`, strict Zod `400` mass-assignment rejection, `401`/`403` access control, `404` checks, and live MongoDB flows when connected.

## Commands

```bash
npm run lint           # Run ESLint across src/ and tests/
npm run format:check   # Verify Prettier formatting
npm test               # Run Jest unit + integration suites (--runInBand)
npm run test:debug     # Diagnose open handles if tests ever hang
```

## Database Notes for Integration Tests

- Never point automated tests at a production database or open MongoDB Atlas to `0.0.0.0/0` just for CI.
- When `MONGO_URI` is unreachable (such as sandboxed/CI runs without Atlas allowlisting), offline tests and HTTP/auth/validation assertions still run, while DB-dependent integration specs check `dbReady` cleanly without hanging.
