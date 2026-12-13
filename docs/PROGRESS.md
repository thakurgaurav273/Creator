# PROGRESS.md

| Phase | Status | Gate result | Notes |
|---|---|---|---|
| P0 Audit | **Done, waiting for founder review** (2026-12-12) | Gate = founder has seen it. Not yet passed. | FRONTEND_CONTRACT.md rewritten and verified against the code; 8 VERIFY markers resolved; Q17–Q35 added (Q18, Q19, Q20, Q22 block P0.5); ADR-009 logged. |
| P0.5 Monorepo + React conversion (UI only, still on mock data) | **Done** (2026-12-12). Q18, Q19, Q20, Q22 use the documented defaults (ADR-010 §9) pending founder confirmation. | **Passed:** typecheck 7/7 packages, lint 7/7, parity 453/453 screens. Migrations and unit tests: none exist yet (P1). | See P0.5 log. Landing not prerendered yet (ADR-003, moves to P3). |
| P1 Foundation | Not started | | |
| P2 Auth, applications, admission, staff MFA, outbox | Not started | | |
| P3 Profile and presence | Not started | | |
| P4 Workspace core | Not started | | |
| P5 Money | Not started | | |
| P6 Network and directory | Not started | | |
| P7 Opportunities, enquiries, notifications, settings, privacy, admin APIs | Not started | | |
| P8a Wire web app | Not started | | |
| P8b Wire admin panel | Not started | | |
| P9 Hardening | Not started | | |
| P10 Staging and alpha | Not started | | |
| P11 Beta readiness | Not started | | |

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

## API ready, no UI yet
See FRONTEND_CONTRACT.md §8.2 ("API ready, no UI yet"). Will be copied here as each endpoint is built.

## Out of scope (returns 501)
public feed, messaging, AI features, payment settlement, e-signatures, team accounts, gamification, official social API integrations, Instagram automations, emails to brands on a creator's behalf.
