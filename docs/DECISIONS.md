# DECISIONS.md (ADR log)

Format per entry: Context · Decision · Consequences. Add new entries at the bottom; never rewrite old ones (supersede them).

## ADR-001 Monorepo with pnpm workspaces + Turborepo
**Context:** Four separate frontends (landing HTML, workspace HTML, directory HTML, admin React) plus a new backend must share types, design tokens and an API client.
**Decision:** One repo, `pnpm` workspaces, Turborepo for task orchestration. Layout:
```
apps/web        React app: landing, public directory, public profile, creator workspace
apps/admin      React admin panel (moved from "Creators admil panel UI")
apps/api        Express 5 API + worker + CLI (one codebase, two entry points)
packages/contracts   zod schemas (inputs + output DTOs), enums, error codes; OpenAPI generated from here
packages/api-client  typed client generated from OpenAPI (used by web + admin)
packages/ui          design tokens, fonts, shared primitives (Button, Badge, Modal, Drawer, Empty, KPI)
packages/config      tsconfig, eslint, prettier presets
legacy/              original HTML/React sources, read-only reference, excluded from builds
docs/
```
**Consequences:** One install, one CI. Contract drift caught at compile time because web/admin import types from `packages/contracts`.

## ADR-002 Convert the HTML apps to React, keep the look
**Context:** Workspace and directory are single-file vanilla JS apps in an iframe. Requirement: "proper React code" without restyling.
**Decision:** React 19 + TypeScript strict + Vite + React Router (data routers, `createBrowserRouter`). Port the original CSS (custom properties + class names) into `packages/ui` / app stylesheets nearly verbatim; do NOT rewrite into Tailwind utility classes. One route per hash route (`#deals` → `/app/deals`). Each `v*()` view function becomes a route component; each `openModal()` becomes a typed modal component; `drawer()` becomes a Drawer component. Server state via TanStack Query over the generated client; no global mutable `S` object. Hash links keep working through a redirect shim.
**Consequences:** Pixel parity is checked with Playwright screenshots (legacy vs React) at 360/390/430/1280 px before mock data is removed.

## ADR-003 One web app, landing prerendered
**Context:** Landing and public profiles need SEO; the workspace does not.
**Decision:** `apps/web` serves `/` (landing, prerendered to static HTML at build), `/creators` (directory), `/app/*` (workspace, client-rendered). Public profile pages `/creators/:slug` are server-rendered by the API (BUILD_SPEC §8 "Pages") so OG tags work without client JS; the React directory links to them. If Kiro finds a cleaner standard way (e.g. React Router framework-mode prerender), it may switch and must log a new ADR.
**Consequences:** No Next.js. Single origin in prod via reverse proxy: `creator.grovyn.in/` → web, `/api/*` and `/creators/:slug` → api.

## ADR-004 Enums follow the UI where the UI is more specific
**Context:** UI statuses differ from the original spec (collab, deliverable, contract, sources).
**Decision:** Use the UI's sets (FRONTEND_CONTRACT §2.3) mapped to UPPER_SNAKE enums; add spec-only values where they don't conflict (AGENCY, OTHER sources). Revision limit lives on the deliverable (UI) with an optional collaboration default.
**Consequences:** Spec text in BUILD_SPEC §6 is updated accordingly.

## ADR-005 Money model: spec model, UI-compatible
**Decision:** Invoices store line items, GST split (NONE/CGST_SGST/IGST) and TDS rate in basis points. The UI's single-amount invoice becomes one line item. Balance = total − Σpayments − Σtds_deducted. When the creator enters a TDS % on the invoice, the expected TDS is shown and pre-filled on payment recording. All in paise (BIGINT).
**Consequences:** Matches the UI's "net" number when TDS is deducted in full; tested by property tests.

## ADR-006 "Verification" wording
**Decision:** No field, label, enum or response anywhere says "verified" for socials, followers or profiles. Admin's check is `OWNERSHIP_CHECKED` (method, by, at). Admin UI labels are renamed.

## ADR-007 Stack versions
**Decision:** Node = current Active LTS at build time (check nodejs.org, record the version here). Express 5, PostgreSQL 17, Kysely, node-pg-migrate, zod, argon2, otplib, pino, Vitest, Supertest, Testcontainers, Playwright. Drop `@google/genai`, `express@4`, `dotenv` from frontends.

## ADR-008 Defaults D1–D10
As listed in BUILD_SPEC §15; each is configurable.

## ADR-009 Phase 0 mapping decisions (cheap, reversible)
**Context:** The Phase 0 audit (FRONTEND_CONTRACT.md, 2026-12-12) found small mismatches between the UI, SQL003 and BUILD_SPEC that do not need the founder.
**Decision:**
1. Availability enum is OPEN | LIMITED | NOT_AVAILABLE (UI "Not available right now", SQL003), replacing CLOSED in BUILD_SPEC §6.
2. `brand_enquiry_creators.creator_status` adds REPORTED (UI inbox status "Reported").
3. UI "Cancel"/"Cancelled" on connection and collaboration requests maps to WITHDRAWN.
4. Notification preferences are named fields `{inApp, email}` in the API; the legacy UI tuple order is `[email, inApp]`.
5. Insights periods: `days=7|30|90` (UI has three options).
6. Public directory URLs: the API takes slugs; the web app maps legacy label parameters (`?cat=Food and Culinary&city=Raipur`, `|` for multiple values) to slugs and keeps `|` as the separator.
7. Applications carry `email_confirmed_at`; confirmation uses `auth_tokens` purpose APPLICATION_CONFIRM (24 h, single use, hashed). Approval is blocked until confirmed (admin UI rule).
8. Staff step-up: `POST /admin/auth/step-up` (password + TOTP) grants a 5-minute elevation, required for export, emergency pause, suspend, staff invite and role change.
9. Every deal stage change writes a deal_activity, including changes from the drawer's Stage select.
10. Setting a deliverable to PUBLISHED without a live link returns 422 `LIVE_URL_REQUIRED`; the UI shows the message.
11. Copying a payment reminder writes a `reminders` row with channel COPIED.
12. The creator's own shares are not counted as SHARE insight events; "Share your profile link" in the setup checklist is a stored flag.
13. Admin "Profile complete %" uses the workspace profile-strength formula, with "Profile photo" true only when an avatar exists.
14. Undated manual tasks get their own group "No date" instead of falling into "Waiting on brands".
15. "Export everything (CSV)" produces the BUILD_SPEC §9 export (JSON + CSV zip via the worker); the button label becomes "Export everything".
**Consequences:** BUILD_SPEC §6/§8 are read with these amendments. Each item is covered by a test in the phase that builds it.

## ADR-010 Phase 0.5 decisions (monorepo + React conversion)
**Context:** P0.5 converts the legacy HTML apps to React with pixel parity, on mock data, before any API exists. The founder had not answered Q18, Q19, Q20 and Q22 when P0.5 started, so the documented defaults were applied (02-how-to-work: conservative option, log it). Each can be changed cheaply until P8a.
**Decision:**
1. **Tool versions (ADR-007 record, 2026-12-12).** Node Active LTS is v26.15.0; `.nvmrc` = 26, `engines.node` = `>=24` because the local machine runs 24.1.0. pnpm 11.9.0, Turborepo 2.11, React 19.3, React Router 8.5, TanStack Query 5.108, zod 4.6, Vite 8.4. TypeScript is pinned to 6.0.3 because typescript-eslint 8.75 supports `<6.1`; TS 7 is rejected until it does.
2. **Legacy layout.** `git mv` of the originals: `legacy/landing.html`, `legacy/workspace.html`, `legacy/directory.html`, `legacy/db/003_network.sql`, `legacy/admin/`, `legacy/dashboard-shell/`. Tag `pre-monorepo` marks the untouched import. The admin was copied (not moved) into `apps/admin` so `legacy/admin` stays a buildable reference for parity.
3. **CSS.** Each surface's legacy CSS is ported verbatim into `apps/web/src/styles/{landing,workspace,directory}.css` and mounted only while its route is active (`useStyleSheet(id, css?inline)`), because the three files use the same selectors with different rules. No Tailwind in `apps/web`. The admin keeps Tailwind v4 only for the preflight its `index.css` already imported; removing it would change the look.
4. **Admin strictness.** `apps/admin` sets `noUncheckedIndexedAccess: false` (53 errors, all in mock data that P8b deletes). It is switched back on in P8b.
5. **Data layer until P8a.** The workspace reads one snapshot query (`['workspace']`) and writes through a typed `WorkspaceAction` union; every action invalidates the snapshot. P8a replaces this with per-resource hooks over `@grovyn/api-client`. Derived values (invoice totals, task lists, usage status, insights) live in `@grovyn/contracts` as pure functions, not in components.
6. **Demo adapter.** Sample data loads only when `import.meta.env.DEV && VITE_DEMO_MODE === 'true'`, through a dynamic import that checks `import.meta.env.DEV` inline so production builds contain no sample data (checked by grepping `dist/`). `vite.config.ts` throws if a build runs with `VITE_DEMO_MODE=true`. Without the demo, `/app` and `/creators` show an honest "not connected" page.
7. **No fake behaviour carried over.** Removed: the directory's fake 180 ms skeleton, and the "(sample)" success toasts. Directory connect, collab and report requests toast "This needs the Grovyn API, which isn't connected yet. Nothing was sent." Landing forms say the same instead of showing a success screen.
8. **Parity harness.** `tests/parity` compares legacy and React at 360/390/430/1280 px with a fixed clock (2026-12-12 10:30 IST), Asia/Kolkata, en-IN and reduced motion. pixelmatch threshold 0.1, gate ≤ 0.5 % of pixels per screen; documented intentional differences carry their own limit and reason in `screens.ts`. React runs on its own Vite dev server (port 5183, `--strictPort`) because the demo adapter is dev-only. The sidebar `.side-foot` is hidden on both sides because React adds "Sign out" there (Q20).
9. **Defaults applied for the open questions.**
   - Q17 (not blocking, applied anyway): insights figures come from the demo adapter's labelled `insights` sample, not computed in components.
   - Q18: a pending applicant uses `/apply/status` (status link by email, read-only status plus the response form) and `/apply/confirm`; there is no account before approval. The `/app` gate screens are for signed-in users only.
   - Q19: every "verified" in creator and public copy is replaced: preview audience note → "Not checked by Grovyn."; visibility review row → "A review is not an endorsement."; social badge → "Added by creator"; visibility footer → "Grovyn does not check follower counts."; media kit → "Not checked."; directory "About this profile" → "A review is not an endorsement." and "Ownership not checked." The landing FAQ keeps its denials ("not identity verification").
   - Q20: new screens `/login`, `/claim`, `/forgot-password`, `/reset-password`, `/apply/status`, `/apply/confirm`; new `/app` gate states `waiting`, `onboarding` (publish with consent) and `review`; "Sign out" in the sidebar footer and in Settings › Account. With no API they say so and send nothing.
   - Q22: the directory enquiry form has the landing enquiry fields plus `creatorSlugs`; the collab request modal adds type and budget.
   - Q34: the media kit respects "Show audience figures".
**Consequences:** Screens differ from legacy only where listed in `tests/parity/screens.ts` with a reason. If the founder answers Q18–Q22 differently, the copy and screens change in one place each and the parity limits are updated with them. The landing is not prerendered yet (ADR-003); that lands with P3 when it has real data to render.

## ADR-011 Phase 1 foundation decisions
**Context:** P1 builds the backend foundation: layout, config, logging, errors, database, migrations, reference seeds, health, OpenAPI, CI and docker-compose (BUILD_SPEC §14). These choices are cheap to change.
**Decision:**
1. **Libraries (2026-12-12).** Express 5.3, Kysely 0.29, pg 8.23, node-pg-migrate 9.0 (plain `.sql` migrations with `-- Up Migration` / `-- Down Migration`), pino 10 + pino-http 11, helmet 9, cors 2.8, zod 4.6. Tests: Vitest 5.1, Supertest 7, Testcontainers 12.2 on `postgres:17-alpine`. Images use `node:26.15.0-alpine` (Active LTS) and `postgres:17.12-alpine`. tsx is pinned to 4.23.15 via `overrides`, because 4.23.16 is younger than pnpm's minimum release age and fails `pnpm fetch` in Docker.
2. **Build.** esbuild bundles our code and the `@grovyn/*` TypeScript sources into `apps/api/dist`; npm dependencies stay external and the image installs them with `pnpm deploy --prod`. One image runs the API, worker and CLIs.
3. **Routes and OpenAPI from one list.** Every route is a `RouteSpec` (path, method, response schemas, handler). Express mounts the list and the OpenAPI 3.1 document is generated from it with `z.toJSONSchema`; schemas with `.meta({ id })` become `components.schemas`. The document is committed at `packages/api-client/openapi.json` (the P2 client is generated from it); `pnpm openapi:check` and a unit test fail on drift. The document also lists the 501 out-of-scope paths.
4. **Errors.** `ERROR_CATALOGUE` in `@grovyn/contracts` is the single list of codes; `docs/ERRORS.md` mirrors it (a test checks both). Unknown errors become 500 `INTERNAL_ERROR` with no message or stack; the real error is logged with the request ID. Malformed JSON → 400 `INVALID_JSON`, oversize body → 413 `PAYLOAD_TOO_LARGE`, unknown route → 404 `NOT_FOUND`, out-of-scope features (`OUT_OF_SCOPE_PATHS`) → 501 `OUT_OF_SCOPE` for every method and sub-path.
5. **Logging.** JSON with request ID, service and version. Request lines carry method, path without the query string, status and time; no headers or bodies. Keys such as password, token, email, phone, pan, gstin, accountNumber, upiId, cookie and authorization are redacted up to three levels deep. A 501 is logged as a warning, not an error.
6. **Database roles.** `app_migrator` owns the database and runs migrations and seeds. `app_runtime` (API and worker) gets SELECT/INSERT/UPDATE/DELETE through default privileges set in migration 0001, and read-only access to `pgmigrations`. A test proves it cannot create, alter or drop tables or touch the migrations table. Locally, `infra/postgres/init/10-roles.sh` creates both roles. A managed Postgres needs the same three statements run once by an admin (P10 DEPLOY.md). Migration 0001 skips the grants when `app_runtime` does not exist.
7. **IDs.** `gen_random_uuid()`: PostgreSQL 17 has no built-in uuidv7. Revisit if we move to PostgreSQL 18.
8. **Readiness.** `/healthz` is liveness only (no database). `/readyz` reports `{database, migrations}` and is 503 unless both are ok. The API and worker refuse to start while a migration is pending (BUILD_SPEC §20). Migrations take an advisory lock, so two concurrent `migrate up` runs serialise.
9. **Caching.** Every `/api` response is `Cache-Control: no-store` unless the route opts in. `GET /public/reference` is `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` with a weak ETag (304 on a match).
10. **Reference data.** Each dataset has a version and a SHA-256 checksum recorded in `reference_seed_runs`; unchanged datasets are skipped, and runs are serialised by an advisory lock. Upserts change labels and order only, so staff choices (`active`, `shown_in_forms`) survive a re-seed, and seeds never delete rows. Sources:
    - Chhattisgarh districts (33, English and Devanagari): https://cgstate.gov.in/en and /hi, retrieved 2026-12-12. The four UI spellings that differ are kept as aliases (Q36).
    - Indian states and GST state codes (37): the GST e-invoice portal master codes, https://einvoice1.gst.gov.in/Others/MasterCodes, retrieved 2026-12-12. Codes 96/97/99 are place-of-supply codes and are left out; 25 and 26 are listed separately, as the portal lists them.
    - Countries (250, ISO 3166-1 alpha-2): the same portal page. Names are kept exactly as published.
    - UI lists (categories, formats + "Editing", collab types, content platforms, industries, budget ranges, timelines) are imported from `@grovyn/contracts`. Social platforms and languages use the Q23 defaults; the 6 subcategories follow the Q32 default.
    Only districts of Chhattisgarh are seeded: no official list was loaded for other states, and the location choices stay "Elsewhere in India" / "Outside India" (Q31).
11. **Jobs.** The `jobs` table and runner arrive in P1 so the worker exists in compose. Jobs are claimed with `FOR UPDATE SKIP LOCKED`. Failures retry with exponential backoff (30 s doubling, capped at 6 h, ±20 % jitter) and go DEAD after `max_attempts`. Locks older than `WORKER_LOCK_TIMEOUT_S` are reclaimed, and a worker whose lock was taken over cannot overwrite the new owner. An optional `dedupe_key` allows one queued or running job per key. No job types exist yet: a job with an unknown type goes DEAD with a clear error. P2 adds the outbox email handler. The worker container is healthy while it touches its heartbeat file at least every 30 s.
12. **Local stack.** docker-compose runs postgres, storage, mailpit, migrate (one-shot: migrations then reference seed), api, worker, web and admin. Web and admin are static builds behind unprivileged nginx, which proxies `/api/` to the API (same origin, `TRUST_PROXY_HOPS=1`) and passes nginx's request ID. Every host port binds to 127.0.0.1; Postgres uses 5434 to avoid a local 5432.
13. **Object storage: SeaweedFS instead of MinIO.** This deviates from BUILD_SPEC §4/§11. MinIO's community images were removed from Docker Hub and the project was archived in April 2026, so `minio/minio` cannot be pulled ([Encore](https://encore.dev/articles/run-s3-locally), [pinggy](https://pinggy.io/blog/minio_archived_self_hosted_s3_alternatives/)). SeaweedFS 4.57 `weed mini` serves the S3 API on :8333 with a private bucket created at start (anonymous requests get 403). Production stays on Cloudflare R2. The app will use only the S3 API (P3), so this choice is reversible. (Q39)
14. **Config documentation.** The workspace's permission rules block writing `.env.*` files, so the per-app `.env.example` files from §11 are replaced by `docs/CONFIG.md` for now (Q37).
**Consequences:** P2 adds auth tables, the outbox handler and the generated client on top of this without changing these layers. Changing the storage backend, ID type or district spelling later is a config or seed change.

## ADR-012 Phase 2 decisions (auth, applications, admission, staff MFA, outbox)
**Context:** P2 builds the account and admission backbone (BUILD_SPEC §3A–B, §7, §9) and passes scenario 1 up to login. These choices are reversible.
**Decision:**
1. **Libraries (2026-12-12).** @node-rs/argon2 2.2 (prebuilt binaries; no build scripts), otplib 13.6, nodemailer 10.6, cookie-parser 1.4. argon2id uses the OWASP baseline (19 MiB, t=2, p=1).
2. **Passwords.** At least 10 characters for creators and 12 for staff. Passwords from the common-password list (117,572 entries of 10+ characters from SecLists, MIT; `apps/api/data/README.md`) are rejected, and so are passwords containing the email's local part. Unknown accounts are checked against a dummy hash so timing is uniform.
3. **Sessions.** Opaque 32-byte tokens stored as SHA-256. Every login and every MFA or password change creates a new session.
   - Creator cookie `grovyn_session`: httpOnly, SameSite=Lax, path `/`. Idle 30 days, absolute 90 days.
   - Staff cookie `grovyn_admin_session`: httpOnly, SameSite=Strict, path `/api/v1/admin`. Idle 30 minutes, absolute 12 hours, as the admin footer says.
   - Password reset revokes every session of the account. Password change revokes the others and renews the current one.
   - Suspended users (Q29: `users.status` gains SUSPENDED) lose their sessions on their next request.
4. **CSRF.** Every POST/PUT/PATCH/DELETE under `/api` needs:
   - `X-CSRF-Token` equal to the `grovyn_csrf` cookie (double submit; `GET /api/v1/auth/csrf`);
   - and, when the browser sends `Origin`, an origin in {APP_ORIGIN, ADMIN_ORIGIN, CORS_ORIGINS}.
   This applies to public forms too, so login CSRF is covered.
5. **Rate limits and lockout.** Fixed windows in `rate_limit_buckets` (`lib/rate-limit.ts`). Login locks an email after 5 failures in 15 minutes from any network, and emails without an account are counted the same way, so the lock reveals nothing. Per-IP limits use an HMAC pseudonym of the IP, never the raw address. The limits are placeholders to tune from load tests (P9).
6. **Applicant access (Q18 default, as built).** There is no account before approval.
   - The confirmation link (24 h, single use) confirms the email.
   - `POST /public/applications/status-link` emails a status link. It is 24 h and reusable until it expires, so the status page can reload. It also carries a fresh confirm link while the email is unconfirmed, and a fresh claim link while APPROVED that ends with the onboarding slot.
   - The status token is sent in a POST body, never in an API URL.
   - The information-request answer (`/respond`) keeps the state at ADDITIONAL_INFORMATION_REQUIRED and sets "Creator replied"; the reviewer moves it back to review.
7. **States not stored.** NOT_STARTED and REGISTRATION_STARTED (§3B) have no rows: the landing form keeps step 1 in the browser. The 7 stored states, the actions and the transition table live in `packages/contracts/src/applications.ts`. Besides the staff actions there are three system actions: ADMIT, EXPIRE and CLAIM. A unit test covers all 441 state × action × state combinations (7 × 9 × 7): 15 allowed, 426 forbidden.
8. **Waiting room.** Approval admits the applicant only when onboarding is open and there is room. "Room" means active slots < `max_active_onboarding` and admissions in the last minute and hour are under `per_minute` and `per_hour`; with the waiting room off, every approval is admitted.
   - Admission creates an ACTIVE slot and a claim link that both end after 72 h.
   - Claiming the account completes the slot. An unclaimed slot expires and the application goes back to WAITING_FOR_CAPACITY (EXPIRE).
   - Releases run every minute (worker) or on demand (admin). They admit up to `batch` in approval order, serialised by a row lock on `admission_settings`; a test runs two releases at once.
   - Applicants see only real state: the waiting email has no position or wait time.
   - P3 may keep the slot open until the profile is set up; for now "setting up now" means approved but not yet claimed.
9. **Claim.** The claim link proves the applicant controls the inbox, so `email_verified_at` is set at claim and the application consents are linked to the new user. Creator sign-in requires an ACTIVATED application, so staff-only accounts cannot sign in to the creator app.
10. **Staff MFA (D7, ADR-009.8).**
    - The first admins come from `bootstrap-admin`. It refuses when a super admin exists unless `--allow-additional` is passed, prints the one-time 24 h link and also emails it.
    - Invitation → password → the session reaches only the MFA endpoints → TOTP setup (secret stored AES-256-GCM, shown once) → first code confirms setup → the member is ACTIVE.
    - Each sign-in is password, then code. A code is accepted once (the last time step is stored and updated atomically), with ±30 s drift.
    - 5 wrong codes in 15 minutes return 429.
    - Step-up (password + code) elevates the session for 5 minutes. P2 requires it for the emergency pause.
    - Staff login events record PASSWORD, MFA and INVITE steps with hashed email and IP.
11. **Transactional outbox.** An email is an `email_log` row plus an `email.send` job, written in the same transaction as the change that causes it. The recipient and variables (which can include one-time links) are encrypted in the job payload.
    - The worker sends through SMTP (Mailpit locally) or Resend (Idempotency-Key = email_log id).
    - There are 5 attempts with backoff, then the job is DEAD and the email FAILED.
    - The `log` provider sends nothing and records SKIPPED; it is refused in production.
    - Delivery is at least once.
    - No separate `outbox` table: the jobs table is the outbox (§6 lists both; one is enough).
12. **Email templates in code** (`modules/email/templates.ts`, versioned; email_log records key + version) instead of an `email_templates` table. Wording changes go through code review, as the admin panel says. The copy is English only for now (Q40).
13. **Idempotency.** `withIdempotency()` stores the response with the key in the same transaction; a concurrent duplicate waits on the primary key, then replays. For applications the `submissionId` is the key; an `Idempotency-Key` header, if sent, must match it.
14. **Validation status.** Field errors are 400 VALIDATION_FAILED, as BUILD_SPEC §8 says. The legacy landing code expects 422 for field errors; P8a changes the client, not the API.
15. **Naming.** No API field or public text says "verified". The confirmed-email flag is `emailConfirmed`, and the rejection reason "Unverifiable identity" became IDENTITY_NOT_CONFIRMED ("Identity not confirmed"). The endpoint paths `/auth/email/verify` and `/admin/auth/mfa/verify` are the spec's names and describe an action, not a status. The email-change link goes to `/confirm-email`.
16. **Rotation and cleanup.** `rotate-keys` re-encrypts applications.phone, staff TOTP secrets and queued email payloads. It is idempotent and works in batches. `cleanup.purge` (hourly) deletes auth tokens 7 days after expiry, sessions 30 days after they end, expired idempotency keys, rate-limit windows older than 1 day, and finished jobs older than 14 days.
17. **Local stack.** The compose api and worker run with `NODE_ENV=development` and `COOKIE_SECURE=false`, because the stack is plain http. Production rules (https origins, Secure cookies, a real email provider) are enforced only when `NODE_ENV=production`. The compose file holds public, local-only keys.
**Consequences:** The admin endpoints beyond the review queue and waiting room (settings lists, team, email log) come in P7. The web and admin screens are wired in P8a/P8b. Creator profiles (`creators` rows) start in P3 at onboarding.

## ADR-013 Phase 3 decisions (profile, presence, media, public pages, insights)
**Context:** P3 builds the creator profile and everything public about it (BUILD_SPEC §3C–F, §3K, §6 Profile, §7 "Profile publish") and finishes scenario 1. These choices are reversible.
**Decision:**
1. **Profile states.** The six states and eight actions live in `packages/contracts/src/profiles.ts`. A unit test checks every state × action × state combination (6 × 8 × 6): 14 allowed. The admin "Unpublished" label is HIDDEN_BY_ADMIN (Q29). Only staff lift HIDDEN_BY_ADMIN; RESTORE (P7) returns a profile that was never approved to DRAFT.
2. **Review once, then edits go live (D4).** The first publish goes to IN_REVIEW, and staff approve or request changes, which emails the creator. After the first approval, unpublish/republish needs no review. Public edits publish immediately and are recorded in `profile_edits`, so staff can review them afterwards (`POST /admin/profiles/{id}/edits/reviewed`).
3. **Publish requirements.** These are display name, category, city, headline, and one piece of work or one enabled link (§7). Publishing also needs explicit publication consent at the current consent version; an old version returns 422 CONSENT_VERSION_OUTDATED. Profile strength is the 8 workspace checks (ADR-009.13).
4. **Profile created at claim.** Claiming the account creates the DRAFT profile in the same transaction, copying the application's name, category, city and phone. The phone stays encrypted, and `rotate-keys` covers `creators.phone_encrypted`. The slug comes from the name; Devanagari is transliterated to ASCII, and on a clash the next candidate is `-2`, `-3`, …
5. **Private stays private.** Public serializers are explicit allowlists (`profiles/load.ts toPublicProfile`, directory cards). A PRIVATE rate hides the amount, not the service name, because the spec lists "private rates" as private, not services. `rate_from` shows on a card only when the creator turned rates on. Integration leak tests seed every private field with marker values and search every public response for them.
6. **Media.**
   - Upload flow: the browser PUTs to a presigned URL (content type and length are signed, 15 min). `confirm` queues `media.process`.
   - Processing: the worker checks magic bytes (JPEG/PNG/WebP only, no SVG), rejects images under 100 px, auto-rotates, strips EXIF and writes WebP variants: small 400 px and large 1600 px, quality 82. The original is then deleted.
   - Serving: the bucket stays private. Images are served by `GET /api/v1/media/{id}/{variant}` on the app origin, with `nosniff`, `CSP: default-src 'none'` and CORP headers.
   - Who can see an image: public images (avatar, cover, public portfolio of a PUBLISHED, ACTIVE profile) need no signature and are cached publicly. Others need an HMAC-signed URL valid for 1–2 h, aligned to the hour so it stays cacheable.
   - Cleanup: hourly `media.cleanup` rejects stale uploads.
7. **Public pages.** `/creators/<slug>` and `/sitemap.xml` are served by the API (nginx routes them); `/creators` and `/creators/shortlist` stay in the SPA.
   - The API injects the head (title, description, canonical, Open Graph, Twitter, JSON-LD Person) and an escaped `grovyn-profile` JSON block into the web app's built `index.html` (`WEB_INDEX_URL`, cached 5 min). If the shell is unavailable, it serves a complete standalone page.
   - Unknown or non-public slugs get a 404 page with `noindex`.
8. **Directory list (P3 part).** `GET /public/creators` lists PUBLISHED profiles sorted new, updated or name, with keyset cursors. `featured` is always false until staff curation arrives (P6). Filters and search come in P6.
9. **Insights.**
   - `POST /public/insights-events` always answers 204 and never shows whether an event counted.
   - Counted: PUBLISHED profiles only, and the owner's own views are skipped.
   - De-duplication: one event per IP, creator and kind in a fixed 30-minute window, stored in `rate_limit_buckets` (hashed IP, no raw IP kept).
   - Storage: counts go in `profile_view_daily` per creator-local day; referrers are bucketed (Instagram, WhatsApp, YouTube, search, Grovyn, direct, other). These are GROVYN_TRACKED numbers, and the series starts at `trackingSince`, with no back-filled zeros before it.
10. **Media kit share link.** The link is `${APP_ORIGIN}/kit/<token>`. Only the SHA-256 of the token is stored. Creating a new link revokes the old one, and the link does not expire. It shows nothing unless the profile is PUBLISHED and ACTIVE (404 otherwise, with no hint why). "Made with Grovyn" defaults to off.
11. **Links in emails.** The "changes requested" email links to `${APP_ORIGIN}/app/profile`. The P8a router must keep that path.
12. **Deferred.** `GET/PATCH /me/application` (editing the application after claim) comes in P7 with settings. Staff hide/restore and featured curation come in P6/P7. Both answer 404 today because the routes do not exist.
**Consequences:** P4 builds the workspace on `creators.id`; P6 adds search, filters and featured to the same directory query; P8a wires the profile editor, uploads and the public page to these endpoints.

## ADR-014 Phase 4 decisions (workspace core)
**Context:** P4 builds the private workspace (BUILD_SPEC §3C–F, §3H, §7 Deals/Tasks/Enquiry inbox, §8): brands, deals, the routed-enquiry inbox, collaborations with deliverables, rights, exclusivity, barter and figures, the content planner, tasks and Today. It passes scenario 2 up to the collaboration. These choices are reversible.
**Decision:**
1. **One task system, derived and kept in step.** Manual tasks belong to the creator. Automatic tasks are rows keyed by `dedupe_key` (`deal:{id}:followup`, `deliverable:{id}:work|publish|waiting`, `rights:{collabId}:ending`, `exclusivity:{collabId}:ending`, `plan:{id}`, `enquiry:{routingId}`) with a `fingerprint` of what makes them due.
   - `syncTasks` runs inside every workspace write, when Today is read, and in the hourly `tasks.sync` job (for date-driven reminders).
   - A source that no longer needs anything closes its task (`closed_by = SOURCE`).
   - A task the creator completed or dismissed stays closed until its fingerprint changes (a new due date, a new change request); then it reopens with the same id.
   - Automatic tasks cannot be edited or deleted (422); they can be completed, snoozed or dismissed.
2. **Today.** Buckets are computed in the creator's timezone (`users.timezone`): overdue, today, new for you (enquiries), next 7 days, later, waiting on brands (undated automatic) and no date (undated manual). Ranges today/week/all show nested sets of buckets. Snoozed tasks come back on their date.
3. **Rights and exclusivity reminders.** Usage rights end at start + months in calendar months (31 Jan + 1 → 28/29 Feb). "Ending soon" means fewer than 45 days left; the rights task is due 30 days before the end, the exclusivity task on its end date.
4. **Deals.** Free movement among the open stages; LOST needs a reason and only reopens (to an open stage); WON is terminal. Every stage change writes an activity. Logging a conversation on a Lead makes it Pitched; "They replied" moves Lead/Pitched to Talking. The default next follow-up is today + the creator's follow-up days (3). A closed deal answers 422 DEAL_CLOSED to stage, follow-up and win.
5. **Win is one transaction** (Idempotency-Key required): deal WON with the agreed fee as its value, brand ACTIVE, the collaboration with one deliverable per line ("2 x Reel" → quantity 2; Instagram; one revision included), usage rights starting at publish-by, else first due, else today; barter when given; a WON activity. Two clicks with one key replay the same response; two keys give one 201 and one 409 VERSION_CONFLICT. The advance invoice is added in P5.
6. **Brands.** Names are unique per creator, ignoring case and surrounding spaces (409 BRAND_EXISTS with `details.brandId`). Deal creation and accepted enquiries find or create the brand by name. A brand with deals or collaborations cannot be deleted (422 BRAND_IN_USE); deletes are soft. "Agreed fees" in the brand summary sums collaboration fees; paid and outstanding come with invoices (P5).
7. **Routed enquiry inbox.** Contact details (name, email, decrypted phone, website) appear only after ACCEPT. Accept (idempotent, audited) creates the brand, an email contact and a deal at Talking with source GROVYN_ENQUIRY and two activities. Decline records a reason; report creates a `reports` row (target BRAND_ENQUIRY) for the safety desk. Each routed enquiry is answered once. Routing by staff arrives in P7; tests insert the rows it will write.
8. **Collaborations.** The creator may set any status (as the UI does). COMPLETED and CANCELLED record when. Leaving To do starts production; a change request brings a collaboration waiting on the brand back into production. PUBLISHED needs the live link (422 LIVE_URL_REQUIRED) and records `published_at`. Change requests over the agreed number are flagged (`overLimit`), never blocked. Campaign figures are SELF_REPORTED with a date. Barter carries "Barter can count as income for tax. Check with your CA."
9. **Planner.** "Add to portfolio" creates the portfolio item through the presence service in the same transaction, linked to the collaboration (the FK `portfolio_items.collaboration_id` is added in 0007), and marks the plan item published; doing it twice is 422. The calendar returns plan items and deliverable due/publish dates, at most 92 days per request.
10. **Setup checklist and call.** Items are computed from real data (profile strength 100 %, three featured pieces, link shared, a brand or deal, a call requested). One open setup-call request at a time: asking again returns it (200). The phone is stored encrypted.
11. **Concurrency.** Child writes lock the parent row (deal, collaboration, routing) `FOR UPDATE`; versioned resources (deals, brands, collaborations, plan items) answer 409 VERSION_CONFLICT with `details.currentVersion`. Activities are stamped with `clock_timestamp()` so several written in one transaction keep their order.
12. **OpenAPI.** Request bodies inline the link shape instead of nesting the named `NamedLink` schema, because a named schema inside a request would be emitted as an output and leave an unresolved reference.
**Consequences:** P5 adds invoices to win (advance invoice), brand money totals and invoice tasks to `syncTasks`; P6 adds network requests to "New for you"; P7 adds staff routing of enquiries and the reports desk; P8a wires the workspace screens.

## ADR-015 Phase 5 decisions (money)
**Context:** P5 builds Money (BUILD_SPEC §3G, §7 Invoices/Payments, §8 Money): invoices with server-computed GST, payments with TDS, reminders, expenses, summaries, CSV export, the print view and the creator's invoicing/payment details. It completes scenario 2. Grovyn keeps records only; it never moves money. These choices are reversible.
**Decision:**
1. **Numbering (Q6).** `{prefix}{FY}/{seq}`, at least four digits (INV-2026-27/0001), per creator and Indian financial year. The number and issue date are taken when the invoice is issued, from a counter row (`invoice_number_counters`) updated with `INSERT … ON CONFLICT DO UPDATE … RETURNING` in the issuing transaction, so numbers are gapless and unique under concurrency. The issue date and FY are in Asia/Kolkata. Drafts have no number; numbers are never reused (issued invoices are voided, not deleted).
2. **Create = issue (Q25).** "New invoice" creates and issues in one request (`issueNow` defaults to true; Idempotency-Key required). Winning a deal with an advance creates the advance invoice as a **draft** ("{title}: {pct}% advance", due today + payment terms) so the creator reviews it before it gets a number. `createAdvanceInvoice: false` skips it.
3. **GST.** Totals are always computed on the server. Default rate: 18 % when the creator is GST-registered, else none. Default split: IGST when both states are known and differ, else CGST + SGST (each half the rate, rounded half up, so always equal). The creator may override both. All text says "Check with your CA".
4. **TDS (Q5, Q26).** Expected TDS is the rate on the amount before GST. A payment without TDS gets the TDS still expected, capped so amount + TDS never passes the balance. Balance = total − received − TDS deducted.
5. **Payments.** Amount + TDS above the balance is 422 PAYMENT_EXCEEDS_BALANCE with `details.balancePaise`, checked under a row lock (two payments that each fit only alone: one 201, one 422). Not on drafts (INVOICE_NOT_ISSUED) or void invoices; not dated in the future. Status (ISSUED → PARTIALLY_PAID → PAID) is recomputed in the same transaction as every payment write, including deletes. Overdue is derived in the creator's timezone, never stored.
6. **Editing.** A draft changes freely and can be deleted. An issued invoice changes only its due date and notes (INVOICE_LOCKED otherwise). Void needs a reason and no payments (INVOICE_HAS_PAYMENTS); it keeps its number.
7. **Uninvoiced.** A collaboration's "not invoiced" is fee − subtotals of its non-void invoices; drafts count as invoiced (so the advance is not invoiced twice) but not as due.
8. **Reminders go only to the creator.** "Copy reminder" returns text the creator sends themself and logs a COPIED row ("Last reminded …"). Scheduled reminders are IN_APP (a Today task) or EMAIL_TO_CREATOR (an email to the creator's own address through the outbox). The `reminders.send` job (every 5 minutes) claims due rows with SKIP LOCKED and marks them sent once; paid or void invoices get no email. Grovyn never emails a brand.
9. **Payment details are one resource** (`GET/PUT /me/payment-details`): invoice prefix, payment terms, GST registration and state, business name and address, PAN, GSTIN, UPI and bank account. PAN, GSTIN and the account number are encrypted; only the last four digits of the account leave the server (except on the creator's own print view). IFSC is required with an account. Format checks only; nothing is called verified.
10. **Print view.** `GET /me/invoices/{id}/print` is server-rendered HTML with everything escaped, a UPI QR code (inline SVG) for the balance, no script, `Cache-Control: no-store`, `X-Robots-Tag: noindex` and a strict CSP. "Save as PDF" is the browser's.
11. **Summaries and export.** KPIs (Money and the Today strip): received this month, outstanding (not yet due), overdue, won-not-invoiced, barter received. The period defaults to the current FY; groups by month, client or status. The CSV holds invoices, payments, expenses and barter, neutralises formula injection and is audited (EXPORTS `money.export`).
12. **Tasks.** `syncTasks` adds `collab:{id}:invoice` (completed collaboration with money not invoiced), `invoice:{id}:due` (issued with a balance; "Payment due"/"Payment overdue") and `reminder:{id}` (IN_APP reminders).
13. **Audit.** A new MONEY category: invoice issue, void, payment record/delete. Payment-details changes are SETTINGS and record which kinds of detail are set, never their values.
14. **Key rotation.** `rotate-keys` now also covers `brand_enquiries.phone_encrypted` and `setup_call_requests.phone_encrypted` (missed in P4) and the three new encrypted columns.
**Consequences:** P7 adds staff views (none for money: private data); P8a wires the Money screens, the invoice editor, the print view and Settings › Invoicing and payments.

## ADR-016 Phase 6 decisions (network and directory)
**Context:** P6 builds the network and the directory (BUILD_SPEC §3J, §3N, §5 Network, §8 Network): search with facets and suggestions, connections, saved creators, blocks, collaboration requests, reports and featured placements. Its gate is scenario 3 and search in English, Devanagari and Hinglish. These choices are reversible.
**Decision:**
1. **Search without a search engine.** Each creator has a folded search document (`search_text`), one spelling-tolerant key per word (`search_keys`) and the folded name, link and handles (`search_name`), all with trigram GIN indexes. The rules live in `@grovyn/contracts` `search-rules.ts`, so the server and the tests share them. Folding: NFKD, Latin accents removed, lower case, only `a–z`, `0–9` and the Devanagari block kept. Devanagari words are also stored romanised (consonants carry an inherent "a"; matras, virama, anusvara and the nukta forms ड़ ढ़ ज़ फ़ क़ handled). Phonetic key: chh/ch → c, sh → s, kh/gh/th/dh/ph/bh/jh lose the h, w → v, z → j, q → k, x → ks; then vowels, y and h are dropped and repeats collapsed, with a leading "0" for a word that starts with a vowel. So Raipur, रायपुर and "raipr" share "rpr", and khana, khaana and खाना share "kn". A query matches when **every** word is found, either as text (in either script) or by key. Keys of up to 3 letters must equal a whole word's key; longer keys may match the start of one. One-letter Latin words are ignored. A name, link or handle match ranks first; then the newest.
2. **What is searchable.** Only public fields: display name, link, handles shown on the profile, headline, city, district (English, Hindi and the UI spellings), state, country, category with Hindi and Hinglish words (`CATEGORY_SEARCH_ALIASES`, one list per category, unit-tested to cover all 18), subcategories, formats, and languages (label and native name) only when "Show my languages" is on. Never the bio, email, phone, rates or private notes.
3. **Freshness.** Triggers mark a creator's document stale when a searchable field, child row (subcategories, languages, formats, socials) or reference name changes. Every directory read rebuilds stale documents first. It locks with `FOR UPDATE SKIP LOCKED`, so a concurrent edit re-marks the row instead of being lost. A `search.refresh` job every minute catches up the rest.
4. **Directory rules.** Only PUBLISHED profiles of ACTIVE users with "Listed in the creator directory" on. Filters combine with AND. `rmin`/`rmax` are whole rupees on the public "from" price (only when the creator shows rates). Facets count with every filter except their own. Suggestions need 2 characters and return up to 8: categories, then districts and cities that have listed creators, then up to 5 creators ("Name · @handle"). An unlisted profile stays reachable by its link.
5. **Discover** (`/me/network/discover`) is the directory without yourself and without anyone in a block with you, plus your relationship to each card (NONE, REQUESTED, INCOMING, CONNECTED), the pending request id and whether you saved them.
6. **One answer for refusals.** A send to yourself, across a block in either direction, within the decline cooldown, or to a creator who turned that request off returns 422 `NOT_ALLOWED` with one message. A creator who is not public is a 404. Another creator's request or connection is a 404 unless you are one of its two sides. Sending needs your own published profile (`PUBLISH_FIRST`), so the other creator can see who is asking.
7. **Connections.** One active row (pending or accepted) per pair in either direction (unique index). Sending again returns the open request (200). Sending to someone who already asked you accepts their request. A declined requester cannot ask the same creator again for `decline_cooldown_days` (30). Either side can remove an accepted connection (REMOVED, with who and when).
8. **Limits** are configurable in the single-row `network_settings` (20 connection requests and 10 collaboration requests a day, 30-day cooldown, 30-day expiry). They count rows created in the last 24 hours (rolling). Over the limit is 429 `RATE_LIMITED`, with `Retry-After` set to when the oldest counted request leaves the window. The sender's row is locked while sending, so parallel sends are counted correctly.
9. **Blocks** are silent and one-sided to create. They hide the two creators from each other's discover and lists. They remove an accepted connection, withdraw your pending requests, decline theirs (a declined connection keeps its cooldown) and delete saved entries both ways. Tasks are kept in step for both. Unblocking restores nothing. The public profile page stays public, as it is for any visitor.
10. **Collaboration requests (Q24).** Statuses PENDING → ACCEPTED | DECLINED | WITHDRAWN (shown as "Cancelled") | EXPIRED (job, after `collab_request_expiry_days`). Sending again while one is pending returns it. Accepting also connects the two creators. `track` (on by default when accepting, and available to the sender later) creates a collaboration in the caller's own workspace with the other creator as partner. It is titled "<type> with <name>", with fee 0, the idea as the brief, one deliverable due in 14 days, no revision limit, no usage-rights row and 0/0 terms. Each side can track once (unique index).
11. **Tasks and Today.** Pending incoming connection and collaboration requests are CONNECTION / COLLAB_REQUEST tasks in "New for you", synced in the same transaction as each change. Today gains a `network` card: connections, requests to answer, saved.
12. **Reports (Q21)** go through `POST /public/reports`. A profile can be reported by anyone (IP pseudonym kept, 10 per hour per IP, 20 per hour per user). A connection or collaboration request can be reported only by the creator who received it, and reporting a pending one declines it. Every reason is from the single `REPORT_REASONS` list. Reports wait for the reports desk (P7).
13. **Featured (Q33).** Staff with the `admin` permission feature a published creator with a reason, a start (default today in Asia/Kolkata) and an optional end. One open placement at a time. Ending needs a reason. Both are audited under PROFILES. A placement counts as active between its dates until it is ended.
14. **No email notifications yet.** New requests appear as tasks and on the Today card. Emails and the notification settings that control them arrive with notifications in P7.
**Consequences:** P7 adds the reports desk, staff views of network settings and notifications. P8a wires the directory, Discover, the person drawer, the request modals and the Today card.
