# Grovyn

A creator network: creators apply, get reviewed, publish a profile, run their deals, collaborations and money, and find each other. Brands send enquiries that staff route to creators. Staff run it all from an operations console.

| Part | Where | What |
|---|---|---|
| API | `apps/api` | Node, Express, Postgres (Kysely). Server (`dist/server.js`) and worker (`dist/worker.js`). |
| Web app | `apps/web` | React 19 + Vite: landing, public directory and profiles, the creator workspace. |
| Admin console | `apps/admin` | React 19 + Vite: review queue, creators, leads, safety, privacy, team, settings. |
| Contracts, client | `packages/contracts`, `packages/api-client` | Shared zod schemas and rules; typed client generated from the OpenAPI document. |
| End-to-end tests | `tests/e2e` | Playwright against the compose stack (scenarios 1–9). |
| Load test | `tests/load` | Dependency-free script; see `docs/CAPACITY.md`. |

## Run it from a fresh clone

Needs Node (see `.nvmrc`), pnpm 11, and Docker.

```bash
pnpm install
docker compose up -d --build --wait     # postgres, storage, mailpit, migrate, api, worker, web, admin
```

| Address | What |
|---|---|
| http://127.0.0.1:8080 | Web app (landing, directory, workspace) |
| http://127.0.0.1:8082 | Admin console |
| http://127.0.0.1:8025 | Mailpit (every email the stack sends) |

The first staff member is created from the command line (staff are never self-registered):

```bash
docker compose exec api node dist/cli/bootstrap-admin.js --email you@example.com --name "You" --roles SUPER_ADMIN
```

It prints an invitation link for the admin console; accepting it sets a password and enrols two-factor.

## Everyday commands

| Command | What |
|---|---|
| `pnpm lint`, `pnpm typecheck` | Static checks for every package |
| `pnpm test` | Unit and integration tests (integration uses a real Postgres through Testcontainers, so Docker must run) |
| `pnpm openapi:check`, `pnpm client:check` | Fail when the OpenAPI document or the generated client is stale (`pnpm openapi:generate`, `pnpm client:generate` fix it) |
| `pnpm build` | Production builds |
| `pnpm test:e2e` | Playwright scenarios against the running compose stack |

## More

`docs/CONFIG.md` (every environment variable), `docs/DEPLOY.md`, `docs/RUNBOOK.md`, `docs/CAPACITY.md`, `docs/ASVS.md`, `docs/ERRORS.md` (error codes), `docs/DECISIONS.md` (why things are the way they are), `docs/PROGRESS.md` (what is built and verified).
