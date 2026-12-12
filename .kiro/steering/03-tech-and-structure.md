---
inclusion: always
---
# Tech and structure

Monorepo: pnpm workspaces + Turborepo.
- `apps/web`: React 19 + TS strict + Vite + React Router + TanStack Query. Landing (prerendered), directory, creator workspace (`/app/*`).
- `apps/admin`: React admin panel.
- `apps/api`: Express 5 API + worker + CLI. Kysely, node-pg-migrate (plain SQL up/down), PostgreSQL 17 (citext, pg_trgm, unaccent).
- `packages/contracts`: zod schemas for every input/output DTO, enums, error codes, shared pure functions (money, tasks). OpenAPI 3.1 generated from here.
- `packages/api-client`: generated typed client. Frontends never call fetch directly.
- `packages/ui`: design tokens + shared primitives. `packages/config`: tsconfig/eslint/prettier.
- `legacy/`: original HTML/React, read-only.

Design (do not restyle): paper #F4EEE1, ink #16130E, vermilion #FF4A1C, cobalt #2A3BF5, lime #D6FF3F; Bricolage Grotesque + Plus Jakarta Sans. Port legacy CSS; do not rewrite it into Tailwind.

API conventions: `/api/v1`, camelCase JSON, error envelope `{error:{code,message,fields?,requestId}}`, cursor pagination `{items,nextCursor}`, `version` + 409 VERSION_CONFLICT, Idempotency-Key on submit/issue/pay/win/accept. Money is BIGINT paise. Calendar dates are DATE; timestamps UTC; buckets in the creator's timezone (default Asia/Kolkata).

Layering: routes (parse + call) → services (rules + transactions) → repos (SQL) → policies (authz). Creator ID always comes from the session.

Tests: Vitest, Supertest, Testcontainers (real Postgres), Playwright, fast-check, axe.
