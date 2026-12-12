# Prompts for Kiro

Use the **Default** agent with Autopilot on. Start a **new session for each phase** so the context stays small.
The rules in `.kiro/steering/` are loaded automatically; the full spec is in `docs/BUILD_SPEC.md`.

---

## Prompt 1 — start (paste this first)

You are the CTO and full-stack engineer for Grovyn (creator.grovyn.in), "the professional network and business workspace for creators".

Goal: turn this folder into a production-grade monorepo. Convert the existing HTML frontends to proper React, build the backend from scratch, wire everything (creator web app and admin panel), and prove it works with automated tests.

Read these files before you do anything:
1. `docs/BUILD_SPEC.md` (the full spec: principles, scope, stack, schema, API, security, phases and gates)
2. `docs/FRONTEND_CONTRACT.md` (first-pass audit of the current frontends)
3. `docs/DECISIONS.md`, `docs/OPEN_QUESTIONS.md`, `docs/PROGRESS.md`

Current folder contents: `Landing page` (single HTML file), `creator dasboard UI/` (Vite shell that iframes `public/grovyn-creator-workspace.html` and `public/grovyn-creators-directory.html`), `Creators admil panel UI/` (React admin with mock data), `docs/`, `.kiro/steering/`.

Do only **Phase 0** now:
- Verify FRONTEND_CONTRACT.md against the actual code. Resolve every `VERIFY` marker, correct anything wrong, and add anything missing (every route, tab, action, form field, enum, list, empty state, mock data source with file and line, derived formula).
- Complete the screen → endpoints → tables matrix and the scope diff.
- Add any new conflicts to OPEN_QUESTIONS.md.
- Do not write application code, do not move files, do not install packages.
- When done, update PROGRESS.md and give me a short summary: what you changed in the contract, the scope diff, and the open questions that block Phase 0.5. Then stop and wait for me.

---

## Prompt 2 — Phase 0.5 (new session, after you reviewed Phase 0)

Continue Grovyn. Read `docs/BUILD_SPEC.md` §0A, §0B, §4 and ADR-001 to ADR-003, plus `docs/PROGRESS.md`.
Answers to open questions: <paste your answers, or write "use the defaults in OPEN_QUESTIONS.md">.

Do **Phase 0.5** only: git init and tag `pre-monorepo`, move originals into `legacy/` with `git mv`, create the pnpm + Turborepo monorepo, move the admin into `apps/admin`, convert the landing, directory and workspace HTML into React in `apps/web` with the same look (port the CSS, don't restyle), using a dev-only demo adapter for data. Run the Playwright screenshot comparison (legacy vs React at 360/390/430/1280 px). Gate: typecheck, lint and parity checks pass. Commit, update PROGRESS.md, report, stop.

---

## Prompt 3+ — every later phase (new session each time)

Continue Grovyn. Read `docs/PROGRESS.md`, then the sections of `docs/BUILD_SPEC.md` for **Phase <N>** (§14 lists them) and any ADRs they reference.
Do **Phase <N>** only. Follow the gate exactly: run typecheck, lint, migrations and the tests the gate names, and fix failures until they pass. Never report something as working unless you ran it. Commit at the gate, update PROGRESS.md (what was done, commands run, test counts, what is left), then give me a short report and stop.

Order: P1 Foundation → P2 Auth/applications/admission/staff MFA/outbox → P3 Profile and presence → P4 Workspace core → P5 Money → P6 Network and directory → P7 Opportunities/enquiries/notifications/settings/privacy/admin APIs → P8a Wire web → P8b Wire admin → P9 Hardening → P10 Staging and alpha → P11 Beta readiness.

---

## If Kiro gets stuck or drifts
"Stop. Re-read `.kiro/steering/02-how-to-work.md` and the gate for this phase in `docs/BUILD_SPEC.md` §14. List what is done, what is failing (with the actual error output), and your plan to fix it. Do not move on until the gate passes."
