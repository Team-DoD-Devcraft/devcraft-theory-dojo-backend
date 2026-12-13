# Contributing to DevCraft Backend Services

Thank you for contributing to **Team DoD DevCraft**! Every backend microservice follows these shared GitHub Flow, code quality, and Jira integration conventions.

---

## 1. Branching Strategy (GitHub Flow)

Keep `main` stable and deployable at all times. **Never commit directly to `main` for feature or bug work.**

Always create a branch from `main` using a Jira task ID where applicable:

| Work Type | Branch Pattern | Example |
| :--- | :--- | :--- |
| New feature | `feature/<jira-id>-<short-slug>` | `feature/DOD-123-course-filter` |
| Bug fix | `fix/<jira-id>-<short-slug>` | `fix/DOD-245-jwt-validation` |
| Refactoring | `refactor/<short-slug>` | `refactor/progress-service` |
| Documentation | `docs/<short-slug>` | `docs/openapi-endpoints` |
| Maintenance / CI | `chore/<short-slug>` | `chore/update-eslint` |

---

## 2. Commit Message Convention (Conventional Commits)

Use clear prefixes (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `ci`):

```text
feat(api): add pagination to courses endpoint
fix(auth): reject expired RS256 access tokens
refactor(progress): make XP rewards atomic
test(unit): cover concurrent puzzle submissions
docs(openapi): document 403 error responses
chore(ci): enforce prettier check on pull requests
```

---

## 3. Required Local Checks Before Opening a Pull Request

Run all checks locally and verify zero failures:

```bash
npm run lint
npm run format:check
npm test
docker build -t devcraft-theory-dojo-backend:local .
```

---

## 4. Pull Request Rules

1. Fill out the PR template (`.github/pull_request_template.md`) and link the related Jira issue ID.
2. Ensure ESLint, Prettier, automated tests, and Docker build pass in GitHub Actions CI.
3. Confirm `.env` and real database/JWT credentials are **not** staged or committed.
4. Request at least **1 teammate review** and resolve all review comments before merging.
