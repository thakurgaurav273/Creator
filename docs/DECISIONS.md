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
