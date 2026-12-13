# Theory Dojo Architecture

## Overview

`devcraft-theory-dojo-backend` is the microservice responsible for Theory Dojo curriculum delivery, interactive video checkpoint verification, canonical puzzle batch grading, and atomic XP progress tracking (`Port 5001`, MongoDB `devcraft_theory_dojo`).

## Request Flow

```text
Client Request
   -> Express App (Helmet, CORS, Request-ID Logger, Rate Limiters)
   -> Route + Middleware (RS256/ES256 JWT requireAuth, requirePermission, strict Zod validate)
   -> Controller (HTTP parsing & response shaping)
   -> Service (gradingService.js, progressService.js business rules)
   -> Mongoose Model -> MongoDB (devcraft_theory_dojo)
   -> Explicit Response DTO (src/utils/dtos.js)
```

## Security & Cross-Service Contract

- **Asymmetric Auth:** Tokens are verified locally via `JWKS_URI` or `JWT_PUBLIC_KEY` (`RS256` / `ES256`, validating `iss`, `aud`, `exp`, `nbf`). No runtime calls to `devcraft-auth-backend` are required per request.
- **Permissions:** Protected curriculum mutations enforce granular permissions (`course:create`, `lesson:create`).
- **Single-Writer Data Isolation:** Only Theory Dojo reads or writes `devcraft_theory_dojo`.
