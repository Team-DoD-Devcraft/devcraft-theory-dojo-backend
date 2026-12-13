# Deployment Guide

## Production Environment Variables

In `NODE_ENV=production`, `src/config/env.js` fails fast at startup unless all required variables are set:
- `MONGO_URI` — Isolated `devcraft_theory_dojo` connection string (least-privilege user)
- `CLIENT_URL` — Exact approved frontend origin for CORS (no `localhost` wildcard in production)
- `JWKS_URI` or `JWT_PUBLIC_KEY` — Public verification key(s) from `devcraft-auth-backend`
- `JWT_ISSUER` / `JWT_AUDIENCE` — Token issuer and audience (`devcraft-auth` / `devcraft-services`)

> `/api/auth/session` automatically returns `404` in production.

## Container Build & Runtime

`Dockerfile` uses a multi-stage `node:20-alpine` build:
1. Installs production dependencies via `npm ci --omit=dev`.
2. Runs as non-root `USER node`.
3. Exposes port `5001` with a built-in Docker `HEALTHCHECK` probing `/api/health`.
4. Handles `SIGINT` / `SIGTERM` gracefully by closing incoming HTTP connections before calling `disconnectDB()`.
