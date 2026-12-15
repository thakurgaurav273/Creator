# Changelog

Versions follow semver; `APP_VERSION` carries the version (or git SHA) into `/healthz` and the `X-Grovyn-Version` header. Tag a release as `vX.Y.Z` after the post-deploy smoke check (`scripts/post-deploy-smoke.sh`) passes. Rollback is redeploying the previous tag (docs/DEPLOY.md).

## Unreleased (0.1.0, pre-alpha)

Everything built through phase P9, in the order the phases were built:

- P0–P1: monorepo, contracts, API foundation, database roles, migrations.
- P2: applications, admission (waiting room), auth, staff 2FA, outbox emails.
- P3: profiles, portfolio, uploads, public profile pages, sitemap.
- P4–P5: workspace (deals, collaborations, planner, tasks, Today) and money (invoices, payments, expenses).
- P6: directory, search in English, Devanagari and Hinglish, connections, collaboration requests, blocks.
- P7: brand enquiries and routing, notifications, settings, privacy export and deletion, feature flags, admin APIs.
- P8a/P8b: web app and admin console on the API; mock data removed.
- P10 (partly): invite codes for the closed beta (single use, hashed, expiring; staff screen; field on the application form). Not yet run against a database.
- P10 (partly): maintenance mode (`writes` switch), Prometheus metrics and alert rules, Turnstile on the application and brand enquiry forms. Not yet run.
- P10 (partly): bounce and complaint webhook (Resend, signed), suppression list, unsubscribe link and page for non-essential email, Turnstile on the public report form, a CI performance tripwire. Not yet run (ADR-022).
- P9: README, DEPLOY, RUNBOOK, CAPACITY (no measurements yet), ASVS checklist, load-test script, CI audit and secret scan.

Not released: no staging or production deploy has happened (docs/ALPHA_BETA_PLAN.md).
