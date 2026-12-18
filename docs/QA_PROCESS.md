# QA_PROCESS.md

How a change gets from "done" to "released", how problems are ranked, and what must pass.

## Severity

| Level | Meaning | Examples | Response |
|---|---|---|---|
| **S1** | Data loss or exposure, security hole, or the product is down | One creator can read another's data; invoices numbered twice; login broken for everyone; private fields on a public profile | Stop the release or roll back now; fix first; write the regression test; tell the founder the same day |
| **S2** | A main flow is broken for many people, with no workaround | Cannot apply; staff cannot approve; emails not sending; payments cannot be recorded | Fix before the next release; hotfix if it is live |
| **S3** | A flow is broken or wrong but there is a workaround, or it affects few people | A filter returns the wrong count; a toast says the wrong thing; one screen fails on one browser | Fix in the next regular release |
| **S4** | Cosmetic or wording | Spacing, a typo, an icon | Batch and fix when convenient |

Every S1 and S2 fix gets a test that fails before the fix and passes after (BUILD_SPEC §18.13).

## Levels (each must exist and pass before launch)

| # | Level | Where | Status at P9 |
|---|---|---|---|
| 1 | Static: strict TypeScript, ESLint, Prettier | `pnpm lint`, `pnpm typecheck` | Lint and typecheck pass. `pnpm format:check` flags 146 older files; not enforced yet. |
| 2 | Unit and property tests | `pnpm test:unit` | Passing. |
| 3 | Integration (real Postgres) | `pnpm test:integration` | 190 passing at P8b. |
| 4 | Contract: no drift | `pnpm openapi:check`, `pnpm client:check` | In CI. |
| 5 | Migrations up, down, up | CI step | In CI. Realistic-volume migration test not built. |
| 6 | Concurrency | integration tests | Invoice issue, payments, double-click win, duplicate application covered by P4–P5 tests. |
| 7 | Failure injection | integration tests | Partly (email and storage down). DB restart mid-request and worker killed mid-job not tested end to end. |
| 8 | Playwright scenarios | `pnpm test:e2e` | Scenarios 1–6 exist. Last full run was P8a (1–5); scenario 6 ran alone. Only Chromium at one viewport. 360/390/430 and WebKit not built. |
| 9 | Accessibility (axe) | not built | Open. |
| 10 | Security | `docs/ASVS.md`, `docs/SECURITY_REVIEW.md`, CI audit and gitleaks | First pass; ZAP needs staging. |
| 11 | Load, burst, soak | `tests/load/run.mjs`, `docs/CAPACITY.md` | Script exists; nothing measured. |
| 12 | Post-deploy smoke | `scripts/post-deploy-smoke.sh` | Written; not yet run against a host. |
| 13 | Regression tests for fixes | every fix | Practice. |

## Before every release

1. CI is green on the commit being released.
2. `pnpm test:e2e` passes on a rebuilt local stack.
3. Click through the changed screens in the browser (the checklist pattern in `docs/PROGRESS.md`).
4. Deploy to staging, run `scripts/post-deploy-smoke.sh`, then to production and run it again.
5. Update `CHANGELOG.md`, tag the release.

## Test data

Test and staging data is obviously synthetic ("Test Creator 001", `example.com` addresses). Never copy real personal data into staging. The e2e setup clears rate-limit counters with `psql`; it must only ever run against the local stack.

## Reporting a bug

What you did, what you expected, what happened, the time, and the request id (shown in error toasts and in the `X-Request-Id` header). Give it a severity from the table.

## Accessibility

`tests/e2e/a11y.spec.ts` runs axe-core (WCAG 2.0 and 2.1, A and AA) on the public pages, every creator workspace screen and every console section. It is part of `pnpm test:e2e`. It does not open dialogs or side panels, and it does not replace a keyboard and screen-reader pass.

Decided 2026-12-19: keep the brand orange. Accepted exception: the brand orange `#ff4a1c` fails AA contrast as small text on light backgrounds (about 2.9 to 3.3) and behind white text (3.36); AA needs 4.5 for normal text. The check leaves this colour out.
