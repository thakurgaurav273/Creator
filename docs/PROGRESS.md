# PROGRESS.md

| Phase | Status | Gate result | Notes |
|---|---|---|---|
| P0 Audit | **Done, waiting for founder review** (2026-12-12) | Gate = founder has seen it. Not yet passed. | FRONTEND_CONTRACT.md rewritten and verified against the code; 8 VERIFY markers resolved; Q17–Q35 added (Q18, Q19, Q20, Q22 block P0.5); ADR-009 logged. |
| P0.5 Monorepo + React conversion (UI only, still on mock data) | **Done** (2026-12-12). Q18, Q19, Q20, Q22 use the documented defaults (ADR-010 §9) pending founder confirmation. | **Passed:** typecheck 7/7 packages, lint 7/7, parity 453/453 screens. Migrations and unit tests: none exist yet (P1). | See P0.5 log. Landing not prerendered yet (ADR-003, moves to P3). |
| P1 Foundation | **Done locally** (2026-12-12). The "CI green" part waits for a GitHub remote and push approval (Q38). | **Passed locally:** compose up (8 services healthy); migrate up → down → up (standalone PG17, compose, integration test); lint 8/8; typecheck 8/8; 51 unit + 33 integration tests; production builds; actionlint 0 errors. **Not run:** the workflow on GitHub. | See P1 log. ADR-011; Q36–Q39 added. |
| P2 Auth, applications, admission, staff MFA, outbox | **Done** (2026-12-12) | **Passed:** scenario 1 up to login, both as an integration test and against the running compose stack (real SMTP to Mailpit, through the nginx proxies). Also passed: lint 8/8, typecheck 8/8, OpenAPI drift check, 111 unit + 113 integration tests, migrate up → down → up with 5 migrations, seed run twice (second unchanged), production builds, actionlint. | See P2 log. ADR-012; Q40–Q41. The P1 "CI on GitHub" item is still open (Q38). |
| P3 Profile and presence | **Done** (2026-12-14) | **Passed:** scenario 1 complete (apply → approve → claim → login → onboarding → publish → staff approve → public profile, HTML page, directory card, sitemap) and the leak tests. Also passed: lint 8/8, typecheck 8/8, OpenAPI drift check, 149 unit + 132 integration tests, migrate up → down → up with 6 migrations, an S3 test against SeaweedFS, and API image build with sharp. | See P3 log. ADR-013. |
| P4 Workspace core | **Done** (2026-12-14) | **Passed:** scenario 2 up to the collaboration (log enquiry → stages → win, double-clicked → collaboration with deliverables, Today and brand history) and every state-machine test (deals 24 allowed transitions, inbox 3, tasks 9, collaboration and deliverable rules). Also passed: lint 8/8, typecheck 8/8, OpenAPI drift check, 171 unit + 150 integration tests, migrate up → down → up with 7 migrations. | See P4 log. ADR-014. |
| P5 Money | **Done** (2026-12-14) | **Passed:** scenario 2 complete (log enquiry → stages → win → collaboration with deliverables → advance invoice issued (double-clicked, one number) → partial payment (double-submitted, recorded once) → balance invoice → full payment → money summary, brand, collaboration and Today totals match). Also passed: lint 8/8, typecheck 8/8, OpenAPI drift check, 191 unit + 159 integration tests, migrate up → down → up with 8 migrations. | See P5 log. ADR-015. |
| P6 Network and directory | **Done** (2026-12-14) | **Passed:** scenario 3 (search finds the two creators in English, Devanagari and Hinglish → discover → connection request → New for you → accept → collaboration request → decline → block removes the connection and hides both from each other). Also passed: lint 8/8, typecheck 8/8, OpenAPI drift check, 205 unit + 175 integration tests, migrate up → down → up with 9 migrations. | See P6 log. ADR-016. |
| P7 Opportunities, enquiries, notifications, settings, privacy, admin APIs | **Done** (2026-12-15) | **Passed:** scenario 4 (brand enquiry with shortlist → idempotent replay, Q30 duplicate 409, thank-you email → lead manager takes it and marks it contacted → matches → route → creator notified in app and by email, inbox without contact, Today task → accept → deal source GROVYN_ENQUIRY, contact revealed → audited) and scenario 5 (export through the worker → owner-only zip download with JSON + CSV, decrypted, no secrets → deletion needs password, hides the profile, can be cancelled → staff hold stops the worker → after release the worker deletes the data and anonymises the account; login fails; consents and audit kept). Also passed: lint 8/8, typecheck 8/8, OpenAPI drift check, 588 unit + 190 integration tests, migrate up → down → up with 10 migrations. | See P7 log. ADR-017. |
| P8a Wire web app | **Done** (2026-12-15) | **Passed:** every mock source removed (demo adapter, sample data, demo banner and controls, `dev:demo`, `VITE_DEMO_MODE`, the legacy client model; the production build contains none); Playwright scenarios 1–5 green against the compose stack (`pnpm test:e2e`, 5/5, 28 s); click-through checklist below, every screen passes. lint 9/9, typecheck 9/9, openapi:check and client:check up to date, 588 unit, 190 integration (forced), web build. | ADR-018. Two UI bugs found and fixed by the checks (directory count vs list when signed in; modal remount wiping input). Draft invoices gained an Issue button. |
| P8b Wire admin panel | **Done, e2e pending** (2026-12-16) | **Passed:** all 13 console views and 4 drawers on the admin API, mock sources deleted (ADR-019); scenario 6 (console UI: sign-in with 2FA, approve in the review queue, creator note, suspend with step-up and reinstate, every screen opens) green against the rebuilt admin container; lint 9/9, typecheck 9/9, openapi:check, client:check, unit tests, 190 integration tests, web and admin builds. **Not run:** scenarios 1–6 together on a fully rebuilt stack (Docker's build storage failed with an I/O error and the daemon stayed down) and the browser click-through checklist; both must be run before P9. | |
| P9 Hardening | **Docs done; verification pending** (2026-12-16) | **Written:** README, DEPLOY, RUNBOOK, CAPACITY (no measurements yet), ASVS L1 checklist (first pass, from the code), load-test script `tests/load/run.mjs`; dependency audit (prod: clean; 4 moderate in test-only testcontainers deps, accepted). **Also written (untested):** CHANGELOG, QA_PROCESS, ALPHA_BETA_PLAN (lists what is not built: invite codes, maintenance mode, metrics and alerts, Turnstile, bounce handling, staging), SECURITY_REVIEW, `scripts/post-deploy-smoke.sh`, nginx proxy for `/healthz` and `/readyz`. **Open:** Docker was down, so P8b's full e2e run and click-through, the load measurements, the restore drill and axe are not done; gitleaks not in CI; ZAP is P10. | |
| P10 Staging and alpha | **In progress** (2026-12-16) | **Built, not run:** invite codes (migration 0011, API, console card, form field, integration test `modules/invites/invites.int.test.ts`, ADR-020). Passed without a database: lint 9/9, typecheck 9/9, openapi and client checks, 591 unit tests, builds. **Also built, not run (ADR-021):** maintenance mode (migration 0012), `/metrics` and `infra/monitoring/alerts.yml`, Turnstile on the application and brand enquiry forms. **Also built, not run (ADR-022):** bounce/complaint webhook and suppression list (migration 0013), unsubscribe link and page, Turnstile on the report form, CI performance tripwire; unit tests now 601. **Also written, not run:** `suppression.int.test.ts` and `apps/api/scripts/query-plans.ts` (writes `docs/QUERY_PLANS.md` from a database with real data). **Skipped by the founder (2026-12-16):** staging and production deploys, and with them the ZAP scan, soak test, restore drill on staging and the Resend webhook setup. **Not built:** staging deploy, restore drill, ZAP, soak (need a host). | |
| P11 Beta readiness | **Docs written, founder review pending** (2026-12-16) | ALPHA_BETA_PLAN (with launch checklist), QA_PROCESS, SECURITY_REVIEW written from the code; nothing in them has been verified on a running system. Gate is the founder's review. | |

## P0 log (2026-12-12)
No application code written, no files moved, no packages installed. The folder is not a git repository yet (`git status` → "fatal: not a git repository"), so there is no commit for P0; `git init` is the first step of P0.5 (BUILD_SPEC §0A).

What was done:
- Read every source file in full: LP, WS, DIR, the Vite shell, SQL003 and all of ADM `src/` (types, data, helpers, App, views, drawers, modals, primitives).
- Rewrote `docs/FRONTEND_CONTRACT.md` (§0–§10): every route, tab, action, form field (id, label, type, limit, default, exact validation message), enum, list (columns, filters, sorts, paging, empty states), derived formula, mock/localStorage source with file + line + shape, full screen → endpoints → tables matrix (public, workspace, admin) and the scope diff.
- Added Q17–Q35 to `docs/OPEN_QUESTIONS.md` and ADR-009 to `docs/DECISIONS.md`.

Commands run (read-only) and results:
- `wc -lc` on all sources → LP 1,094 lines / 92,910 B; WS 1,982 / 222,651 B; DIR 480 / 54,519 B; SQL003 108 lines; ADM App.tsx 1,848, types.ts 278, initialData.ts 599, helpers.ts 193, Drawers 947, Modals 1,014, Primitives 452, views 69–508.
- `grep -n` for function and constant definitions in WS → 80 definitions mapped (L207–L1560); used for every line reference in the contract.
- `grep -n "verif"` across WS and DIR → WS L1385, L1408, L1409, L1410, L1453; DIR L285, L286. ADM occurrences listed in contract §4.7.
- `sed -n` spot checks: WS L538–556 (nav object), L1474–1497 (insights formulas), L1500–1504 (notifications), L1506–1518 (settings; confirmed preference order is [email, in-app]).
- Tests: none apply to P0 (documentation phase).

## P0.5 log (2026-12-12)
What was done:
- `git init`, first commit "chore: import original sources as-is (pre-monorepo)" (e5c69e1), tag `pre-monorepo`.
- Originals moved with `git mv` into `legacy/` (landing, workspace, directory HTML; `db/003_network.sql`; `admin/`; `dashboard-shell/`).
- pnpm + Turborepo monorepo: `apps/web`, `apps/admin`, `packages/{config,contracts,ui,api-client}`, `tests/parity`.
- Admin copied into `apps/admin` (config cleaned, ports 5174/4174); behaviour and look unchanged.
- Landing, workspace (every route, tab, drawer and modal) and directory converted to React in `apps/web` with the legacy CSS ported verbatim. Mock data only through the dev-only demo adapter.
- Q20 screens added: `/login`, `/claim`, `/forgot-password`, `/reset-password`, `/apply/status`, `/apply/confirm`, gate states waiting/onboarding/review, Sign out. Without an API they say so and send nothing.
- Decisions in ADR-010.

Commands run and results (all from the repo root unless noted):
- `pnpm -r --no-bail typecheck` → all 7 projects "Done", 0 errors (web, admin, contracts, ui, api-client, config, parity).
- `pnpm -r --no-bail lint` → all 7 projects "Done", 0 problems.
- `pnpm --filter @grovyn/web build` → built; `grep -rlE "Aarohi|makeSample|createDemoWorkspaceSource|Harsh Yadav|makeDirectorySample" apps/web/dist` → no matches (the first build did contain two demo chunks; fixed by checking `import.meta.env.DEV` at each dynamic import, ADR-010 §6).
- `VITE_DEMO_MODE=true pnpm --filter @grovyn/web build` → fails as intended: "VITE_DEMO_MODE=true is not allowed in a build."
- `grep -oiE "verif" apps/web/dist/assets/*.js` → only the landing FAQ denials ("not identity verification", "Does Grovyn verify…"); no "verified". Source grep for "verified" outside comments → none.
- `cd tests/parity && npx playwright test` → **453 passed (3.5 min)**. 115 screens × 360/390/430/1280 px, minus the 7 quick-add screens at 1280 (the + button does not exist on desktop in either version).
  - 405 comparisons with no intended difference: 281 identical, 401 at ≤ 0.1 %, worst 0.40 % (ws-collabs-collab-money @360; gate 0.5 %).
  - 48 comparisons with a documented difference (worst ratio per screen): dir-enquiry 4.26 % (Q22 form fields), ws-profile-visibility 1.78 %, dir-as-creator 1.76 %, dir-connect 1.76 %, dir-profile-other 1.67 %, dir-profile 1.29 %, dir-report 1.29 %, dir-share 1.30 % (Q19 copy; the shorter text moves the page up 42 px at 390 px), ws-settings 0.54 % (Q20 Sign out card), ws-kit 0.02 %, ws-profile 0.03 %, ws-profile-desktop-preview 0.02 % (Q19 copy).
  - Screenshots and diffs: `.parity/<width>/<screen>.{legacy,react,diff}.png` (git-ignored).
- Harness fixes during the run: the React dev server now runs on its own port 5183 with `--strictPort` (another app had taken 5173 and caused 24 false failures); screenshots are taken from the top of the page; mobile navigation uses the tab bar; the collab-request screen opens a creator who is open to collaborations; the admin lead screen clicks `.lc` cards.

Not done in P0.5 (by plan):
- Landing prerender (ADR-003) → P3.
- Per-resource query hooks and the real API client wiring → P8a. The admin still runs on its own mock data → P8b.
- Unit and integration tests, migrations → from P1.

## P1 log (2026-12-12)
What was done:
- **`apps/api`** (Express 5, Kysely, pino, zod), laid out per BUILD_SPEC §5. It has:
  - `config/`: zod-validated environment per process. Bad config stops the process and names the variable, never its value.
  - `lib/`: errors, logger with redaction, route registry, OpenAPI builder.
  - `db/`: pool with statement and idle timeouts, migration runner and status, reference seeds.
  - `modules/system`: `/healthz`, `/readyz`.
  - `modules/reference`: `GET /api/v1/public/reference`, with repo, service and routes split.
  - `jobs/`: Postgres job queue and runner.
  - CLIs: `migrate up|down|status` and `seed-reference`. The API and worker refuse to start while a migration is pending.
- **Migrations** (plain SQL with up and down sections):
  - `0001_foundation`: citext, pg_trgm, unaccent, the `set_updated_at()` trigger function, runtime-role privileges.
  - `0002_reference_data`: 14 reference tables.
  - `0003_jobs`.
- **Reference seeds**: idempotent and versioned, never deleting rows or overriding staff choices.
  - 18 categories, 6 subcategories, 7 formats, 5 collab types, 7 content platforms, 7 social platforms, 10 industries, 6 budget ranges, 4 timelines, 10 languages.
  - 250 countries and 37 states with GST codes, from the GST e-invoice portal.
  - 33 Chhattisgarh districts with Devanagari names, from cgstate.gov.in. Sources and dates are in the seed files and ADR-011.
- **Contracts**: the error catalogue, the out-of-scope path list and the reference, health and readiness DTOs (`packages/contracts`).
- **OpenAPI 3.1**: generated from the same route list that Express mounts, committed at `packages/api-client/openapi.json`, with a drift check.
- **Docs**: `docs/ERRORS.md` and `docs/CONFIG.md`.
- **Docker**:
  - `apps/api/Dockerfile`: one image for the API, worker and CLIs. Non-root, healthcheck.
  - `infra/static/Dockerfile`: web and admin served by unprivileged nginx, which proxies `/api/`.
  - `docker-compose.yml`: postgres 17, SeaweedFS (S3), mailpit, one-shot migrate + seed, api, worker (heartbeat healthcheck), web, admin. Ports bind to 127.0.0.1 only.
  - `infra/postgres/init/10-roles.sh` creates the app_migrator and app_runtime roles.
- **CI**: `.github/workflows/ci.yml` runs install, lint, typecheck, OpenAPI drift, roles, migrate up/down/up, seed twice (the second run must change nothing), unit, integration, builds, the no-demo check in the web build, image builds and a compose smoke test.
- **Root scripts**: start, start:worker, migrate:up, migrate:down, seed:reference, openapi:generate, openapi:check, test, test:unit, test:integration. bootstrap:admin, client:generate and test:e2e arrive with the phases that implement them.

Commands run and results:
- `pnpm install --frozen-lockfile` → up to date.
- `pnpm lint` → 8 tasks successful. `pnpm typecheck` → 8 tasks successful.
- `pnpm openapi:check` → "openapi.json is up to date". A mutation check (editing the committed file and `docs/ERRORS.md`) made the two drift tests fail, as intended.
- `pnpm test:unit` → **51 passed** in 6 files: config, app/HTTP behaviour, OpenAPI validity and drift, logger redaction, reference data, backoff.
- `pnpm test:integration` → **33 passed** in 4 files, on PostgreSQL 17 via Testcontainers. Covered:
  - migrations up / no-op / down 1 / down all / up, and role privileges;
  - seeds: counts, idempotent, staff choices kept, version bump, two concurrent runs;
  - `/readyz` (pending, ok, database down) and `/public/reference` (schema, Hindi names, ETag 304, hidden rows, no "verif");
  - job runner: success, run_at, retry and dead-letter, unknown type, two workers with no double runs, stale lock reclaimed, fenced owner, dedupe, stop.
- Standalone PostgreSQL 17.6 (Postgres.app, throwaway data dir on port 5440, since removed), running the workflow's commands:
  - `pnpm migrate:up` applied 0001–0003; `pnpm --filter @grovyn/api migrate:down -- --all` reverted 0003, 0002, 0001. After that only `pgmigrations` and `plpgsql` remained; `pnpm migrate:up` applied all three again.
  - `pnpm seed:reference` applied 13 datasets; a second run reported 13 "unchanged".
  - Built server: it refused to start with a pending migration (exit 1). `/healthz`, `/readyz` 200, reference 200 (18,915 B, ETag), 404 and 501 envelopes, OpenAPI 200; SIGTERM → exit 0.
  - Worker: dead-lettered an unknown job, heartbeat updated, SIGTERM → exit 0.
  - This run found one bug: pnpm passes a literal `--` to the CLI, so `down -- --all` printed the usage and did nothing. Fixed; the CLI now ignores a bare `--`.
- `docker compose build` → grovyn-api 299 MB, grovyn-web 92.5 MB, grovyn-admin 91.8 MB.
- `docker compose up -d --wait` on a fresh volume → all 7 long-running services healthy; migrate exited 0 (migrations run, 13 datasets applied). Through the stack:
  - api `/readyz` 200;
  - web `/` and `/creators` 200 (SPA fallback); web → api `/api/v1/public/reference` 200 with 33 districts; web → api `/api/v1/feed` 501;
  - admin `/` and admin → api 200; nginx's `X-Request-Id` reaches the API;
  - storage anonymous access 403 (private bucket); mailpit UI 200;
  - database owner `app_migrator`; `app_runtime` cannot create in `public`; the web HTML has no demo strings.
- Inside compose:
  - `migrate down --all` reverted 0003–0001 and `/readyz` turned 503; `migrate up` re-applied them and the seed applied 13 datasets; `/readyz` back to 200.
  - `docker compose down` then `up --wait` → migrate reported "nothing to run" and 13 "unchanged".
- `pnpm build` → 3 tasks successful. `grep` for demo code in `apps/web/dist` → none.
- `actionlint` 1.7.12 on `.github/workflows/ci.yml` (shellcheck included) → 0 errors.
- Not re-run in P1: the P0.5 screenshot parity suite. `apps/web` code did not change; its typecheck, lint and build pass.

Environment incident: the Mac's data volume reached 490 MB free during the first image build. Docker's VM then hit I/O errors and the daemon hung. I deleted my own `.parity/` artifacts (274 MB, regenerable), stopped the hung Docker backend and restarted Docker Desktop. Your other containers came back on their own. Builds then ran one at a time. Docker's build cache from other projects (37 GB) was not touched. Free space at the end: 13 GB.

What is left for P1:
- Run the workflow on GitHub (Q38).

Carried to later phases: the generated typed client (P2, from `openapi.json`); `bootstrap:admin` (P2); per-app `.env.example` files (Q37); coverage thresholds (§12 final gate).

## P2 log (2026-12-12)
What was done (details in ADR-012):
- **Migrations**
  - `0004_identity_platform`: users (status gains SUSPENDED, Q29), sessions, staff_members, staff_login_events, policy_versions, audit_log (append-only for the runtime role), idempotency_keys, rate_limit_buckets, email_log.
  - `0005_admission`: applications (one active per email, CHECKs for every state), application_events, application_notes, review_rubric_items, admission_settings (single row), admission_slots, auth_tokens, consents.
- **Seeds:** review rubric (4 items from the admin data) and the policy version `2026-11-v1` (placeholder text, D10).
- **Contracts:** the application state machine and enums, staff roles and permissions (Q1), and the request/response DTOs for every P2 endpoint. 23 new error codes, in `docs/ERRORS.md`.
- **46 API operations.** OpenAPI 3.1 now includes request bodies, query and path parameters, the CSRF and Idempotency-Key headers, cookie security schemes, and the permission and step-up rules.
  - Public applications: submit (idempotent by submissionId), confirm email, status link, status, respond.
  - Creator auth: csrf, session, claim, login, logout, logout-all, password forgot/reset/change, email change/confirm, `GET /me`.
  - Staff auth: invite accept, login, MFA setup/enroll/verify, step-up, logout, `GET /admin/me`.
  - Review queue (12 operations): list, detail, start-review, approve, request-info, reject, back-to-review, reconsider, assign, resend-confirmation, rubric, notes.
  - Waiting room (5 operations): settings get/patch, emergency pause (step-up), release batch, summary.
- **Security:** argon2id plus a common-password list (117,572 entries, SecLists MIT), server-side sessions with rotation, CSRF (Origin + double submit), rate limits and lockout without account enumeration, AES-256-GCM field encryption with key ids, HMAC pseudonyms for IPs and emails, and an audit log for staff and sensitive creator actions.
- **Worker:** `email.send` (SMTP/Resend/log adapters, 5 attempts), `admission.release` every minute (expire unclaimed slots, admit waiting), `cleanup.purge` hourly. Recurring jobs are scheduled through the jobs table.
- **CLIs:** `bootstrap-admin` (D7) and `rotate-keys`.
- **Compose:** the api and worker get the security settings and the worker sends to Mailpit. `apps/api/scripts/smoke-scenario1.ts` runs scenario 1 against a running stack; CI runs it after the compose smoke test.

Commands run and results:
- `pnpm lint` → 8/8 successful (one unused import fixed). `pnpm typecheck` → 8/8 successful. `pnpm openapi:check` → up to date.
- `pnpm test:unit` → **111 passed**, 9 files. New in P2:
  - all 441 application transitions (15 allowed, 426 forbidden);
  - token lifetimes 72 h / 30 min / 24 h;
  - crypto: round trip, tampering, key ring;
  - passwords: argon2id, common list, email part;
  - IST date boundary, canonical idempotency hash, permission map;
  - every email template (links present, HTML escaped, no "verif", no wait times in the waiting email);
  - the landing request schema (normalisation, Devanagari names);
  - CSRF and cookie flags.
- `pnpm test:integration` → **113 passed**, 10 files, PostgreSQL 17 via Testcontainers. New in P2:
  - Scenario 1 end to end through HTTP and the worker.
  - Applications (25): validation messages, idempotent replay, concurrent duplicates, one active per email, consent version, pause 503, duplicate-network flag, per-email rate limit, CSRF and origin, confirm/used/expired links, status link with no enumeration, information request → response.
  - Creator auth (13): claim password rules, generic login errors, lockout also for unknown emails, staff-only accounts refused, suspension, cookie flags, logout and logout-all, idle timeout, reset revoking sessions, change password, email change with notice.
  - Staff (9): invitation → MFA-only session → enroll, cookie scope, MFA required, code replay refused, 5 wrong codes → 429, failed login event, suspension, permissions per role, step-up for pause (5 minutes).
  - Review and waiting room (20): pagination and search, 409 version conflict, 422 transitions, approval needs a confirmed email, rubric note rule, reject → cooldown → reapply, no reapply, duplicate needs an internal note, reconsider, assign, resend confirmation, notes stay internal, approval waits with no room, release order and batch, onboarding closed, slot expiry → waiting → re-admitted, per-minute cap, two releases at once, settings version and audit, real summary counts.
  - Platform (12): audit log append-only for the runtime role and free of emails/tokens, email failure → retry → SENT, 5 failures → DEAD, encrypted job payload, log provider → SKIPPED, recurring jobs deduplicated, cleanup, key rotation (rerun changes nothing), bootstrap CLI (first admin, refuses a second, bad arguments, config errors that do not echo secrets).
- Mutation check: switching the approval email to the waiting template made scenario 1 fail ("no /claim link"); restored → pass.
- Standalone PostgreSQL 17.6 (throwaway, port 5441, removed): migrate up (0001–0005), down --all (only `pgmigrations` left), up; seed 15 applied, second run 15 unchanged. The bootstrap CLI run here found a real bug: the super-admin check sent the role array wrongly ("malformed array literal"). Fixed, then it created the first invitation and refused the second.
- `docker compose build` (one at a time) → api 310 MB, web 92.5 MB, admin 91.8 MB. argon2 (native, musl) runs in the image.
- `docker compose up -d --wait` on a fresh volume → all services healthy; migrate applied 0001–0005; worker started with `email.send, admission.release, cleanup.purge` and provider smtp.
- `docker compose run --rm api node dist/cli/bootstrap-admin.js …` then `ADMIN_INVITE_URL=… tsx scripts/smoke-scenario1.ts` → 10/10 checks, "scenario 1 (up to login) passed". Mailpit received 3 emails (staff invite, application confirmation, approval); email_log shows all 3 SENT; audit log: team.invite, team.mfa_enabled, application.approve, auth.claim, auth.login; recurring jobs SUCCEEDED.
- Inside compose: migrate down --all (0005…0001) → up (0001…0005) → seed 15 applied → stack up again, `/readyz` 200.
- `pnpm build` → 3/3; no demo code in `apps/web/dist`. `actionlint` → 0 errors.

What is left:
- P1's "CI green on GitHub" still needs a remote and push approval (Q38). The workflow now also runs scenario 1 against the stack.
- The web and admin screens still use the demo adapter and mock data; P8a/P8b wire them. P8a also changes the landing form to read 400 field errors (ADR-012 §14).
- Admin endpoints for settings lists, team, email log and audit views come in P7. Creator profile rows start in P3.

## P3 log (2026-12-14)
What was done (details in ADR-013):
- **Before starting:** the P0–P2 gates were rerun on this tree and passed.
- **Migration `0006_profiles`:** 15 tables.
  - creators, with a profile state machine and CHECKs.
  - The creator's presence: social_accounts, bio_links, audience_snapshots, services, portfolio_items, media_assets, media_kits.
  - History and analytics: profile_events, profile_edits, profile_view_daily, profile_referrer_daily.
  - The remaining tables are in the migration.
- **Contracts:**
  - Rules: profile states and actions, slugs (with Devanagari transliteration), the publish checklist, profile strength, referrer buckets and audience-line parsing.
  - DTOs for every P3 endpoint.
- **51 new API operations (137 total):**
  - Profile (`/me/profile`, preview, publish, unpublish, onboarding, trust summary).
  - CRUD and ordering for socials, bio links, audience, services and portfolio.
  - Media kit (settings, preview, share link, public read by token).
  - Uploads (presign, confirm, get, delete) and image serving.
  - Insights (event intake, creator dashboard).
  - The public directory list, profile JSON, the profile HTML page and the sitemap.
  - Staff profile review (list, detail, approve, request changes, edits reviewed).
- **Media pipeline:** presigned PUT → confirm → `media.process` job.
  - The job checks magic bytes, re-encodes to WebP (400/1600 px) without EXIF and deletes the original.
  - Images are served through the API: public ones unsigned, others with HMAC-signed URLs.
  - Hourly `media.cleanup`.
- **Claim hook:** claiming the account creates the DRAFT profile in the same transaction. `GET /me` returns `profile {slug, status}`. `rotate-keys` also covers `creators.phone_encrypted`.
- **Emails:** `profile_published` and `profile_changes_requested`.
- **Infrastructure:**
  - nginx sends `/creators/<slug>` and `/sitemap.xml` to the API; `/creators` and `/creators/shortlist` stay in the SPA.
  - Compose gives the api and worker the S3 settings and `WEB_INDEX_URL`.
  - `docs/CONFIG.md` documents the S3 variables and `WEB_INDEX_URL`.

Commands run and results:
- `pnpm lint` → 8/8. `pnpm typecheck` → 8/8. `pnpm openapi:generate` then `pnpm openapi:check` → up to date.
- `pnpm test:unit` → **149 passed**, 10 files. New in P3 (36): all 288 profile state × action × state combinations (14 allowed), slugs (Latin, accented, Devanagari, reserved, length, clash candidates), referrer buckets, publish checklist and strength, audience lines, signed media URLs (variant, id, expiry, key), image sniffing, SSR escaping and shell injection.
- `pnpm test:integration --force` → **132 passed**, 12 files. New in P3:
  - Scenario 1 extended to the full P3 path.
  - Profiles (17):
    - Lifecycle, versions, slugs, the publish checklist and consent version.
    - The review flow, with emails, edit records, events, audit and unpublish/republish.
    - Permissions per role, bio link limit and order, featured limit, validation, socials ownership reset, audience.
    - IDOR: another creator's item → 404.
    - Uploads: WebP, EXIF removed, signed and public access, forged signature, rejects, delete, 503 when storage is down.
    - Leak tests: every private field seeded with markers, checked against profile JSON, cards, HTML page, sitemap and shared media kit.
    - SSR escaping, insights dedupe, media kit settings, key rotation of the creator phone.
  - S3 (2, SeaweedFS 4.57 via Testcontainers): presigned PUT with signed headers, head, size-capped get, delete; a PUT with a different content type → 403.
  - Migrations up → down → up with 0006.
- `docker build -f apps/api/Dockerfile` → sharp re-encodes inside the Alpine image. `nginx -t` on the new template → ok.
- `docker compose up -d --wait` → all services healthy; through nginx: `/sitemap.xml` 200 XML, an unknown `/creators/<slug>` 404 with `noindex` rendered into the real web shell, `/creators` and `/creators/shortlist` served by the SPA, `GET /api/v1/public/creators` → empty list. SeaweedFS answers the browser's CORS preflight for a PUT from the web origin. Stack stopped afterwards (volumes kept).

What is left:
- `scripts/smoke-scenario1.ts` (run in CI against the stack) still stops at login; the full P3 path is covered by the integration test.
- The R2 bucket needs a CORS rule for PUT from `APP_ORIGIN` (P10 staging setup, CONFIG.md).
- Directory filters, search and featured (P6); staff hide/restore and `/me/application` (P7); the web profile editor, uploads and public page (P8a); the admin profile review screens (P8b).
- P1's "CI green on GitHub" still needs a remote and push approval (Q38).

## P4 log (2026-12-14)
What was done (details in ADR-014):
- **Migration `0007_workspace`:** 17 tables: brands, brand_contacts, brand_enquiries, brand_enquiry_creators, reports, deals, deal_activities, collaborations, deliverables, deliverable_revisions, usage_rights, exclusivities, barter_items, campaign_metrics, content_plan_items, tasks, setup_call_requests. Also four creator settings (follow-up days, pay-within days, checklist shared/hidden) and the `portfolio_items.collaboration_id` foreign key. Stage, status and money CHECKs mirror the rules.
- **Contracts:** `workspace-rules.ts` (deal, inbox, task, collaboration and deliverable rules; deliverable-line parsing; calendar months; rights and exclusivity windows; Today buckets; setup items) and DTOs for every P4 endpoint. Error codes BRAND_EXISTS, BRAND_IN_USE, DEAL_CLOSED, LIVE_URL_REQUIRED.
- **67 new API operations (204 total):** Today, tasks and the setup checklist/call; deals (CRUD, quick log, stage, win, lose, reopen, follow-up done, activities, pipeline); the routed-enquiry inbox (list, accept, decline, report); brands and contacts (CRUD, detail, summary); collaborations (detail, status, terms, usage rights, exclusivity, barter, deliverables with status and change requests, campaign figures); the content planner (CRUD, calendar, add to portfolio).
- **Jobs:** hourly `tasks.sync`.
- **Presence:** `portfolio.create` can join a caller's transaction (used by "Add to portfolio").

Commands run and results:
- `pnpm lint` → 8/8. `pnpm typecheck` → 8/8. `pnpm openapi:generate` then `pnpm openapi:check` → up to date.
- `pnpm test:unit` → **171 passed**, 11 files. New in P4 (22): every deal stage × action × stage combination (24 allowed), stage after an activity, the win request (barter-only needs an item; defaults), inbox (3 allowed), collaboration and deliverable rules, deliverable lines, calendar months (31 Jan, leap years, year end), calendar days, rights and exclusivity windows (44/45 days), money text, task transitions (9 allowed), Today buckets, the same instant in Kolkata and Los Angeles, snooze visibility, range nesting.
- `pnpm test:integration --force` → **150 passed**, 14 files. New in P4 (18):
  - Scenario 2 up to the collaboration.
  - Workspace (17): log enquiry (brand find-or-create ignoring case, follow-up task); stages, stale version 409, lose/DEAL_CLOSED/reopen with activities; conversation logging moves stages; win (parallel same key → identical replay, one collaboration, parsed deliverables, rights end 30 Apr, barter text; reused key 409; second win DEAL_CLOSED; no key 400); double-click with two keys → one collaboration; IDOR (another creator's deal, brand, collaboration, deliverable, metrics → 404); cursor pages; brands (BRAND_EXISTS with id, one primary contact, search, BRAND_IN_USE, soft delete frees the name); inbox (no contact before accept, accept creates brand/contact/deal once and is audited, replay, decline and report reach the reports table); deliverable flow (tasks follow status, change requests over the limit, LIVE_URL_REQUIRED, all published); rights/exclusivity/barter/terms/figures and completion; manual and automatic tasks (snooze, dismiss, reopen on a new due date); the `tasks.sync` job; planner (calendar, add to portfolio once, links to the collaboration); setup checklist and call (encrypted phone); 401 without a session.
  - Migrations up → down → up with 0007 (64 tables).

What is left:
- The advance invoice on win, brand paid/outstanding, invoice tasks (P5).
- Network requests in "New for you" (P6); staff routing of enquiries and the reports desk (P7).
- The workspace screens (P8a).
- P1's "CI green on GitHub" still needs a remote and push approval (Q38).

## P5 log (2026-12-14)
What was done (details in ADR-015):
- **Migration `0008_money`:** 7 tables: creator_payment_details, invoice_number_counters, invoices, invoice_line_items, payments, expenses, reminders. Also creator invoicing settings (prefix, GST registration and state, business name and address, encrypted PAN and GSTIN), brand billing fields (state, address, GSTIN), task kinds INVOICE/PAYMENT/REMINDER and the MONEY audit category. CHECKs keep totals, numbers and statuses consistent.
- **Contracts:** `money-rules.ts` (rounding, Indian FY, numbering, GST totals and split, TDS, balance and status, display status, uninvoiced, rupee and date text, reminder text, UPI link, CSV cells, payment-detail formats) and `api/money.ts` DTOs. Error codes INVOICE_LOCKED, INVOICE_NOT_ISSUED, INVOICE_HAS_PAYMENTS, PAYMENT_EXCEEDS_BALANCE. Win gains `createAdvanceInvoice` and returns `advanceInvoice`; collaborations gain `money`; brand summary gains paid/outstanding; Today gains the `money` strip.
- **26 new API operations (230 total):** invoices (list, create, get, edit, delete draft, issue, void, print), payments (list, record, delete), reminder text and copy log, scheduled reminders (CRUD), expenses (CRUD), money summary, barter, CSV export, payment details (get, put).
- **Jobs:** `reminders.send` every 5 minutes; email template `invoice_reminder` (to the creator only).
- **Fixed from P4:** `rotate-keys` was missing two encrypted phone columns.

Commands run and results:
- `pnpm lint` → 8/8. `pnpm typecheck` → 8/8. `pnpm openapi:generate` then `pnpm openapi:check` → up to date.
- `pnpm test:unit` → **191 passed**, 12 files. New in P5 (20): fast-check properties (rounding within half a unit, every date inside its FY, CGST = SGST and total = subtotal + taxes within a paisa, IGST/NONE, default TDS never passes the balance, CSV cells never start with a formula character) and examples (31 Mar/1 Apr, numbering, ₹1,00,000 at 18 %, status and overdue, Indian grouping, reminder text, UPI link, CSV quoting).
- `pnpm test:integration --force` → **159 passed**, 15 files. New in P5 (9): eight drafts issued in parallel get INV-…/0001–0008 with no gaps; GST split from states and default TDS; two parallel payments that fit only alone → one 201, one 422 with the balance; draft edit/delete, issued lock, void only without payments, audit; IDOR (invoice, print, payment, reminder → 404/400); print view escaped with QR, headers and decrypted details, account masked in the API and encrypted at rest; CSV injection neutralised and export audited; copied and scheduled reminders (Today task, one email to the creator, sent once, locked after sending); expenses paging and the summary. Scenario 2 now runs the full money flow. The migration test covers 0008.

What is left:
- The Money screens, invoice editor, print view link and Settings › Invoicing and payments (P8a).
- P1's "CI green on GitHub" still needs a remote and push approval (Q38).

## P6 log (2026-12-14)
What was done (details in ADR-016):
- **Migration `0009_network`:** search columns on creators (text, keys, name, stale flag) with trigram indexes and stale-marking triggers on creators, their child tables and reference names; 6 tables: featured_creators, network_settings (one row), connections (one active row per pair), saved_creators, blocks, collab_requests. Collaborations get a foreign key to their request (one per creator). Reports accept an IP pseudonym as the reporter. Task kinds CONNECTION/COLLAB_REQUEST.
- **Contracts:** `search-rules.ts` (folding, Devanagari romanisation, phonetic keys, Hindi/Hinglish category words, documents and query matching), `network-rules.ts` (connection and collaboration-request state machines, labels, tracked collaboration, relationship, report reasons, featured window) and `api/network.ts` DTOs. Directory filters on `GET /public/creators`. Error codes NOT_ALLOWED, PUBLISH_FIRST. Today gains `network`.
- **27 new API operations (257 total):** facets, suggestions, reports; discover; connections (list, remove), connection requests (list, send, accept, decline, withdraw); saved (list, add, remove); blocks (list, add, remove); collaboration requests (list, send, get, accept, decline, withdraw, track); staff featured placements (list, start, end). The directory list moved from the public module to `network/directory.ts` and now filters, searches and marks featured cards.
- **Jobs:** `search.refresh` every minute, `network.expire` hourly.

Commands run and results:
- `pnpm lint` → 8/8. `pnpm typecheck` → 8/8. `pnpm openapi:generate` then `pnpm openapi:check` → up to date.
- `pnpm test:unit` → **205 passed**, 13 files. New in P6 (14): folding and romanisation; Hinglish and Devanagari spellings share keys (Raipur, khana, Bilaspur, Chhattisgarh, sangeet, safar); fast-check: any string folds to the allowed alphabet and never throws; matching in three scripts, every word required, short/long key rules; every category has Hindi/Hinglish words; every connection and collaboration-request status × action × side (5 and 4 allowed); tracked collaboration; relationship; featured window.
- `pnpm test:integration --force` → **175 passed**, 17 files. New in P6 (16):
  - Scenario 3 (above).
  - Network (15): search in English/Devanagari/Hinglish, multi-word and handles; the index follows a profile edit; unlisted creators hidden but their page public; each filter and facet counts without their own filter; name sort with cursor, relevance, bad cursor 400; suggestions (district, category from Devanagari, creator with handle, <2 chars empty); featured start/duplicate/403 for a reviewer/end, audited; PUBLISH_FIRST, self, settings off and blocked all give the same NOT_ALLOWED, hidden and draft creators 404; send/repeat/ask-back accepts, New for you task and Today card, third-party 404, wrong side 422, remove; decline cooldown (the one who declined may still ask); daily limits 429 with Retry-After for both kinds; saved and discover relationship; block hides both ways, ends requests, removes saved, refuses sends, clears tasks, unblock keeps the cooldown; collaboration request accept + track (connects, partner collaboration, other side tracks once), withdraw = Cancelled, expiry job; reports from visitors (IP pseudonym) and recipients only (declines the request); no email, phone, full name, user id, visibility or "verified" in any directory or network response.
  - Migrations up → down → up with 0009; the platform test lists the two new recurring jobs.

What is left:
- Email notifications for new requests and the reports desk (P7).
- The directory, Discover, person drawer, request modals and Today network card (P8a).
- P1's "CI green on GitHub" still needs a remote and push approval (Q38).

## P7 log (2026-12-15)
What was done (details in ADR-017):
- **Migration `0010_platform`:** brand enquiry reference, source, consent, close reason, contacted/closed times, blocked flag; requested creators, events, notes, blocked emails; notifications and preferences; feature_flags (6 kill switches, 1 feature); platform_settings (profile review, guidelines, deletion grace, export link, privacy target); message_templates (founder text); creator_notes; users suspension columns; social ownership note; privacy_requests; feedback; feature_interest; PRIVACY_POLICY consents; opportunities and applications; safety_cases and their reports; the relaxed PUBLISHED check.
- **Contracts:** `platform-rules.ts` (notification types, flags, leads LNEXT, safety, privacy and opportunity state machines, retention), `api/platform.ts`, `api/leads.ts`, `api/admin-ops.ts`. Error codes FEATURE_OFF, DUPLICATE_ENQUIRY, REQUEST_OPEN, EXPORT_EXPIRED, APPLY_CLOSED, LAST_SUPER_ADMIN, FEATURE_PAUSED.
- **106 new API operations (363 total):** brand enquiry form; notifications (6); settings, sessions, consents, feedback, notify me, flags, nav counts, search (12); Your data (6); opportunities (5 creator, 9 staff); admin brand enquiries (6), creators and profiles (11), reports and safety cases (7), privacy (3), overview/search/insights/health (4), email log and templates (5), audit log, team (7), settings (17), feature flags (2), inboxes (3).
- **Jobs:** `notifications.due` and `privacy.process` hourly, `privacy.export` on demand. The runner gains `JobDeferred` (outgoing email kill switch). 9 new email templates.
- **Changed earlier behaviour:** network requests notify the recipient and respect kill switches; uploads and the directory respect kill switches; accounts pending deletion can sign in (to cancel); publishing honours the profile-check rule.

Commands run and results:
- `pnpm lint` → 8/8. `pnpm typecheck` → 8/8. `pnpm openapi:generate` then `pnpm openapi:check` → up to date.
- `pnpm test:unit` → **588 passed**, 14 files. New in P7 (383, including 9 new email-template cases): every lead move (64, each with and without admin), safety manual moves, decisions and closing status, every privacy kind × status × status × actor (225), every opportunity listing and application move, apply-by in IST, budget text, flag rule, zip round-trip (fast-check, UTF-8 names) and unsafe names.
- `pnpm test:integration --force` → **190 passed**, 21 files. New in P7 (15): scenarios 4 and 5; notifications (preferences per channel, due-task job once); account (settings, encrypted phone, devices, consents, feedback, notify me, nav counts, search scoped and block-aware); kill switches (directory, requests, brand form, uploads, outgoing email deferred then sent; audited); opportunities (flag, drafts hidden, publish, PUBLISH_FIRST, apply/again/withdraw/reapply, shortlist, APPLY_CLOSED, closed listing); lead rules (close reason, admin-only reopen, honeypot, consent, permissions); admin permissions; creators (badge, ownership check, notes, suspend with step-up, reinstate, CSV with step-up, take-down and restore); safety (reports → case → REMOVE_CONTENT, appeal, step-up for suspension, NO_ACTION, BLOCK_BRAND stops routing); overview, search by permission, health UNKNOWN, template preview and test send, failed email retry, audit paging; team (step-up invite, last super admin, suspend signs out); settings (categories, locations, rubric, templates, guidelines version, profile check off publishes directly, network limits, audit); inboxes. The P2 suspension test now sets the suspension columns the new CHECK requires.

What is left:
- The creator screens for notifications, settings, Your data, feedback, notify me, search and opportunities, and the brand forms (P8a); the admin views (P8b).
- Invite codes and the BETA cohort flag (P10).
- Counsel to confirm retention, including whether invoices must survive account deletion (ADR-017.6).
- P1's "CI green on GitHub" still needs a remote and push approval (Q38).

## P8a log (2026-12-15)
What was done (details in ADR-018):
- **Typed client:** `packages/api-client/scripts/generate.mjs` → `src/generated.ts` (334 types, 359 operations) and `src/transport.ts` (CSRF double-submit with one retry, Idempotency-Key, `ApiError`/`NetworkError`). `pnpm client:generate` and `pnpm client:check`. The P0.5 placeholder transport is removed.
- **Web data layer:** `apps/web/src/api.ts` (client, `useApi`, error messages), Vite `/api` proxy for development. Workspace helpers: `workspace/data/server.ts` (money in paise, DATE parsing, reference labels, paging) and `workspace/data/labels.ts` (API codes ↔ legacy labels).
- **Public pages:** landing application and brand forms (server field errors shown on the fields); sign-in, claim, forgot/reset password, application status by emailed link with the information-request answer form, email confirmation, new `/confirm-email`; the directory (list, facets, suggestions, cursor paging, profile, shortlist, enquiry with chosen creators, connect, collaboration request, save, report).
- **Workspace:** every view, drawer and modal on per-resource hooks: shell (badges, search, real sign-out), gate (waiting / setup and publish / review), Today, Deals and inbox, Brands, Collaborations (brief, deliverables, rights and terms, money and barter), Planner (board and calendar), Opportunities (behind the flag), Money (invoices with Issue for drafts, payments, reminders from the server, printable invoice, barter, expenses), Discover, My network, Collaboration requests, person card, Profile (with the server's preview), Portfolio, Media kit (the server's kit), Insights, Notifications, Settings (account, password, email change, payment details, notification preferences, export, correction, deletion and its cancellation).
- **API changes:** directory filters take several values (`a|b`, tested); tasks carry `collaborationId`; collaborations carry `with.partnerSlug`; fixed links to non-existent routes in workspace search, task notifications and collaboration-request notifications.
- **Removed:** `apps/web/src/demo/`, `workspace/DemoBanner.tsx`, `workspace/data/actions.ts`, `directory/types.ts`, `src/config.ts`, `packages/contracts/src/workspace.ts`, the `dev:demo` script, the demo build guard and Dockerfile setting. The parity harness keeps landing and admin screens only.
- **End-to-end tests:** new package `tests/e2e` (scenarios 1–5; staff through the admin API with a TOTP-enrolled super admin; Mailpit for links). `pnpm test:e2e` needs `docker compose up -d --build --wait`.

Commands run and results:
- `pnpm lint` → 9/9. `pnpm typecheck` → 9/9. `pnpm openapi:check` and `pnpm client:check` → up to date.
- `pnpm test:unit` → **588 passed**, 14 files. `pnpm test:integration --force` → **190 passed**, 21 files (the network test gained multi-value filter assertions).
- `pnpm --filter @grovyn/web build` → OK; `grep` for demo names in `apps/web/dist` → none.
- `pnpm test:parity` (landing and admin screens) → **84 passed**.
- `docker compose up -d --build --wait` → 8 services healthy; `pnpm test:e2e` → **5 passed** (scenario 1 apply → publish → directory; 2 enquiry → won → advance issued → part payment → balance → paid, summary matches; 3 connect → collab request → decline → block; 4 brand enquiry → routed → notified → accepted, source GROVYN_ENQUIRY; 5 export download → deletion by the worker → sign-in refused).

### P8a click-through checklist (2026-12-15, built-in browser against the compose stack, signed in as an e2e creator with a won deal, a collaboration and two paid invoices)
| Screen | Result | What was checked |
|---|---|---|
| Landing `/` | Pass | Apply form (two steps) and brand form submit for real (scenarios 1, 4). The optional hero and preview images 404 by design until real ones are added (legacy behaviour: the labelled illustration stays). |
| Sign in `/login` | Pass | Signs in to `/app/today`; `?signedOut=1` message; wrong password refused (scenario 5). |
| Claim `/claim`, confirm `/apply/confirm` | Pass | From the real emails (scenario 1). |
| Application status `/apply/status` | Pass | Email form; `?token=` view covered by the API scenario. |
| Directory `/creators` | Pass | Search, facets with counts, chips; signed-in count and list agree (bug fixed). |
| Creator profile `/creators/<slug>` | Pass | Server-rendered title; trust lines; own profile shows "Edit my profile"; unknown slug → HTTP 404 page. |
| Shortlist `/creators/shortlist` | Pass | Empty state; enquiry for the shortlist covered by scenario 4's form. |
| Gate (setup / review) | Pass | Checklist, Edit my profile, Add work, publish with consent, "with the Grovyn team" (scenario 1). |
| Today | Pass | Greeting, server money strip (₹40,000 received), task buckets, setup checklist, network, active collaboration. No console errors. |
| Deals | Pass | Board with pipeline counts, list, inbox Accept (scenario 4). |
| Deal drawer | Pass | Won ₹40,000, link to the collaboration, templates, history. |
| Brands, brand drawer | Pass | "Paid you ₹40,000" from the server; contact added and shown at once. |
| Collaborations, drawer | Pass | Steps (Invoiced ✓, Paid ✓); tabs; Issue draft, record payments (scenario 2). |
| Content planner | Pass | Board, "Publishing next", calendar. |
| Opportunities, Instagram automations | Pass | Coming-soon panels with Notify me (flag off). |
| Money | Pass | KPIs from the summary; two paid invoices; barter; expenses. |
| Discover, person card | Pass | Server search and facets; card with Connect / Request / Save / Report / Block. |
| My network, Collaboration requests | Pass | Tabs and counts; accept, decline, block (scenario 3). |
| My profile | Pass | Real public address; edit and save; strength from the server; server preview. |
| Portfolio | Pass | Item listed; add (scenario 1). |
| Media kit | Pass | Server kit; wording fixed when only the about text is missing. |
| Insights | Pass | Grovyn-tracked totals (0), won 1 of 1, ₹40,000 won, received by month. |
| Notifications | Pass | List and "Brand enquiries" item (scenario 4). |
| Settings | Pass | Account, sign out → `/login?signedOut=1`; protected page → `/login?next=`; Your data export and deletion (scenario 5). |

What is left:
- Run the full `pnpm test:e2e` (scenarios 1–6) on a rebuilt stack and do the admin click-through; skipped at the P8b commit because Docker was down.
- Uploads (avatar, cover, portfolio images) are wired in the API but have no picker in the web yet; the profile shows initials and plain tiles until then (P8b/P9).
- Optional landing images to be supplied by the founder.

## API ready, no UI yet
See FRONTEND_CONTRACT.md §8.2 ("API ready, no UI yet"). Will be copied here as each endpoint is built.
- Since P8a every creator, brand and public endpoint is called by the web app. Still without a screen: the admin console APIs (P8b), media uploads (`/me/uploads`, avatar and cover; P8b/P9), campaign metrics, reminders and sessions lists (API only), and the feedback, setup-call and notify-me inboxes (staff side, P8b).

## Out of scope (returns 501)
public feed, messaging, AI features, payment settlement, e-signatures, team accounts, gamification, official social API integrations, Instagram automations, emails to brands on a creator's behalf.

## Verification run (2026-12-17)
The runs that P8b, P9 and P10 left open because Docker was down, done on one fresh stack with nothing mocked: PostgreSQL 16, SeaweedFS 4.57 (`weed mini`, the compose image's binary), a Mailpit-compatible SMTP catcher, the API and worker from `dist/`, and the built web and admin apps behind a proxy with the nginx template's routes. Docker Hub was unreachable from the machine, so the services ran natively.

Commands run and results:
- `pnpm install --frozen-lockfile` → OK. `pnpm typecheck` → 9/9. `pnpm lint` → 9/9. `pnpm openapi:check`, `pnpm client:check` → up to date. `pnpm build` → OK.
- `migrate up` → all 13 migrations, including 0011 invites, 0012 maintenance and 0013 email suppressions, which had not run against a database before; three `down` then `up` → OK; reference seed → applied.
- `pnpm test:unit` → **601 passed**, 18 files.
- Integration (`TEST_PG_ADMIN_URL=…` `TEST_S3_ENDPOINT=…`) → **206 passed**, 23 files, including `invites.int.test.ts` and `suppression.int.test.ts` (first run) and the S3 adapter against SeaweedFS.
- `pnpm test:e2e` → **6 passed** (scenarios 1–6 together, 1.1 min), including scenario 5's export through the worker to object storage and scenario 6 in the admin console.

Test harness changes:
- `apps/api/test/global-setup.ts`: `TEST_PG_ADMIN_URL` (a superuser URL) uses an existing PostgreSQL instead of a Testcontainers one; the two roles are created or reset to the test passwords. Without it nothing changes.
- `apps/api/src/lib/storage.int.test.ts`: `TEST_S3_ENDPOINT` (with `TEST_S3_BUCKET`, `TEST_S3_KEY_ID`, `TEST_S3_SECRET`) uses a running S3 server instead of a container.

Still open: the browser click-through checklist for the admin console, the load measurements, the restore drill, axe; staging and production deploys (skipped by the founder); the GitHub CI run (Q38).

## Restore rehearsal, accessibility and load (2026-12-19)
- Restore: `scripts/restore-drill.sh` passed on the local stack (97 tables, row counts and Overview totals match).
- Accessibility: fixed low-contrast grey text, creator card link names, a checkbox nested inside a button in the review queue, and tables that could not be scrolled by keyboard. Brand orange contrast kept by decision (QA_PROCESS.md).
- Load: local baseline in CAPACITY.md. Fixed 502s under load (nginx connection reuse).
- Still open: soak test, staging runs, manual keyboard and screen-reader pass, GitHub CI.
