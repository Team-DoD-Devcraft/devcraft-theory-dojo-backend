# Deployment, Rollout & Migration Guide

## 1. Deployed Environment Variables (`staging`, `production`, and non-dev/test modes)

Outside `development` and `test`, `src/config/env.js` fails closed at startup unless all required variables are configured:
- `MONGO_URI` — Isolated `devcraft_theory_dojo` connection string (least-privilege user)
- `CLIENT_URL` — Exact approved frontend origin for CORS (no `localhost` wildcard in production)
- `JWKS_URI` or `JWT_PUBLIC_KEY` — Public verification key(s) from `devcraft-auth-backend`
- `JWT_ISSUER` / `JWT_AUDIENCE` — Token issuer and audience (`devcraft-auth` / `devcraft-services`)
- `ENABLE_CONTENT_ARCHIVING` — Optional rolling-cutover gate (`true` by default; set to `false` during phase-1 blue/green rollout while draining pre-v1.1 pods)

> `/api/auth/session`, ephemeral dev RSA keys, and `scripts/printDevAdminToken.js` are strictly disabled outside `development` and `test`. Deployed tokens must include an immutable non-empty `sub` claim.

---

## 2. Soft-Archive Rollout & Rollback Compatibility Procedure

Soft-archiving is enforced by the v1.1+ API reader queries (`{ isArchived: { $ne: true } }`), not by destructive deletion in MongoDB. Follow this two-step deployment discipline whenever sharing a MongoDB datastore across instances:

1. **Rolling Upgrade (Drain Pre-v1.1 Readers First):**
   - Deploy v1.1+ instances with `ENABLE_CONTENT_ARCHIVING=false` so all active readers filter archived items while `PATCH .../:id/archive` returns `503`.
   - Confirm 100% of pre-v1.1 (`< v1.1`) instances are drained from load balancers.
   - Set `ENABLE_CONTENT_ARCHIVING=true` to enable archive/restore mutations.
2. **Rollback Fence (`npm run check:rollback`):**
   - The first committed archive write sets a permanent datastore fence (`counters._id = "schema:archive_active"`).
   - Before routing traffic to any rollback image, run `npm run check:rollback` against `MONGO_URI`. If it exits non-zero, **do not** roll back to a pre-v1.1 archive-unaware image against that datastore; roll back only to an archive-aware `>= v1.1` build or restore an isolated pre-archive database snapshot.

---

## 3. JWT Subject (`sub`) Cutover & Reconciliation

- Runtime endpoints match learner `Progress` and `PuzzleAttempt` records **strictly by immutable `req.user.userId` (`decoded.sub`)**.
- Theory Dojo **never** automatically associates historical records using unverified email equality, because pre-cutover local `/api/auth/session` tokens accepted arbitrary self-asserted email strings without verifying mailbox ownership.
- When cutting over from verified legacy user identifiers to `devcraft-auth-backend` canonical `sub` UUIDs:
  1. Export an Auth-verified JSON mapping file (`[{ "legacyUserId": "...", "canonicalSub": "...", "verifiedEmail": "..." }]`).
  2. Run a dry-run audit first:
     `npm run migrate:subjects -- ./verified-mappings.json`
  3. Apply reconciliation once verified:
     `npm run migrate:subjects -- ./verified-mappings.json --apply`

---

## 4. Container Build & Runtime

`Dockerfile` uses a multi-stage `node:20-alpine` build:
1. Installs production dependencies via `npm ci --omit=dev`.
2. Runs as non-root `USER node`.
3. Exposes port `5001` with a built-in Docker `HEALTHCHECK` probing `/api/health`.
4. Handles `SIGINT` / `SIGTERM` gracefully by closing incoming HTTP connections before calling `disconnectDB()`.
