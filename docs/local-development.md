# Local Development Guide

## Prerequisites

- Node.js v20+
- npm v10+
- MongoDB Atlas connection string (`devcraft_theory_dojo`) or local MongoDB instance

## Setup Steps

1. Install dependencies reproducibly:
   ```bash
   npm ci
   ```
2. Copy `.env.example` to `.env` (never commit `.env`):
   ```env
   PORT=5001
   NODE_ENV=development
   MONGO_URI=your_scoped_devcraft_theory_dojo_uri
   JWT_ISSUER=devcraft-auth
   JWT_AUDIENCE=devcraft-services
   CLIENT_URL=http://localhost:5173
   ```
3. Seed starter course, lessons, and puzzles (`npm run seed` uses idempotent upserts and is blocked when `NODE_ENV=production` unless `ALLOW_PROD_SEED=true`):
   ```bash
   npm run seed
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Verify probes:
   - Liveness: `GET http://localhost:5001/api/health`
   - Readiness: `GET http://localhost:5001/api/ready`
