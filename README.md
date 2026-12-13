# DevCraft - Theory Dojo Backend

Reference microservice for the **Theory Dojo** module in DevCraft (`devcraft-theory-dojo-backend`, Port `5001`). It handles curriculum delivery, video checkpoint verification, canonical server-side puzzle batch grading, and atomic XP/progress tracking.

---

## Tech Stack

- **Runtime:** Node.js (v20+)
- **Framework:** Express.js + Zod validation + Helmet + Rate Limiting
- **Database:** MongoDB (via Mongoose with isolated `devcraft_theory_dojo` DB)
- **Authentication:** Asymmetric `RS256` / `ES256` JWT verification (JWKS or public key) + permission checks
- **Testing & Quality:** Jest, Supertest, ESLint, Prettier
- **Docs & DevOps:** OpenAPI 3.0 ([docs/openapi.yaml](docs/openapi.yaml)), multi-stage non-root `Dockerfile`, GitHub Actions CI

---

## Getting Started

### 1. Prerequisites
- Node.js v20+
- MongoDB Atlas connection string (`devcraft_theory_dojo` scoped DB user)

### 2. Installation & Environment Setup
```bash
npm ci
```
Copy `.env.example` to `.env` (never commit `.env`):
```env
PORT=5001
NODE_ENV=development
MONGO_URI=your_scoped_theory_dojo_mongodb_uri
JWT_ISSUER=devcraft-auth
JWT_AUDIENCE=devcraft-services
CLIENT_URL=http://localhost:5173
```

### 3. Seed Starter Curriculum Data
```bash
npm run seed
```

### 4. Run Server
```bash
npm run dev
```
Server runs at `http://localhost:5001`.

---

## Quality Checks & Tests

```bash
npm run lint    # ESLint checks across src/ and tests/
npm test        # Unit + integration tests (jest --runInBand)
```

---

## Docker & Full Platform Stack

Build standalone container image:
```bash
docker build -t devcraft-theory-dojo-backend:local .
```
To run the complete multi-service DevCraft stack locally, use the central infrastructure file at `../devcraft-infrastructure/compose.yaml`.

---

## API Endpoints

Full OpenAPI specification: [docs/openapi.yaml](docs/openapi.yaml)

| Method | Endpoint | Auth / Permission | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Liveness probe (`200 ok`) |
| `GET` | `/api/ready` | Public | Readiness probe (`200` / `503` DB check) |
| `POST` | `/api/auth/session` | Dev/Test only | Issues RS256 dev token (`404` in production) |
| `GET` | `/api/auth/me` | `Bearer` JWT | Returns verified token user claims |
| `GET` | `/api/courses` | Public | List courses |
| `POST` | `/api/courses` | `course:create` | Create course |
| `GET` | `/api/lessons` | Public | List lessons (`?courseId=...`) |
| `GET` | `/api/lessons/:lessonId` | Public | Get lesson details (answers omitted) |
| `POST` | `/api/lessons/:lessonId/checkpoint/verify` | `Bearer` JWT | Grade checkpoint answer server-side |
| `POST` | `/api/lessons` | `lesson:create` | Create lesson |
| `GET` | `/api/puzzles` | Public | List puzzles (answers & explanations omitted) |
| `POST` | `/api/puzzles/submit` | `Bearer` JWT | Canonical batch grading + atomic XP |
| `GET` | `/api/progress` | `Bearer` JWT | Get authenticated learner progress (`userId`) |
| `POST` | `/api/progress/complete-lesson` | `Bearer` JWT | Mark lesson completed atomically |
