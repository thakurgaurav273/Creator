# SECURITY_REVIEW.md

Status: a first review written at P9 from the code and the checks that exist. It is **not** an independent audit and nothing here was tested against a deployed host. The control-by-control list is `docs/ASVS.md`; this page is the summary and the open risks.

## Scope

API (`apps/api`), worker, web app, admin console, compose stack and CI. Not covered: the host (Dokploy), Postgres and R2 configuration, DNS and email provider setup, the founder's accounts.

## What the design does

- Two origins and two session types; staff sessions are SameSite=Strict with a second factor and a step-up for sensitive actions.
- Sessions are opaque and stored hashed; passwords use Argon2; email-link tokens are random, hashed and single-use.
- Writes need a CSRF token and a matching Origin. Every input is schema-validated; queries are parameterised.
- The runtime database role has data access only; schema changes run as a separate role.
- Sensitive fields are encrypted with rotating keys. IPs and emails in rate limits and logs are pseudonymised with a separate key.
- Logs redact by key name. Responses carry request ids, not stack traces.
- Uploads go to a private bucket and are served only as processed variants.
- Staff actions are audited with reasons; the last super admin cannot be removed.

## Automated checks

| Check | Where | Result at P9 |
|---|---|---|
| Production dependency audit | `pnpm audit --prod` (CI) | No known vulnerabilities |
| Full dependency audit | `pnpm audit` | 4 moderate in `glob`/`minimatch` under `testcontainers`; test-only, not shipped; accepted |
| Secret scan | gitleaks (CI) | Added; not yet run in CI |
| Lint with security rules | `pnpm lint` | Passes |
| ZAP baseline | staging | Not run (no staging) |

## Open risks

| # | Risk | Severity (QA_PROCESS) | Plan |
|---|---|---|---|
| 1 | No staging host, so TLS, headers as served and cookie flags in production are unverified | S2 until checked | Deploy staging, run ZAP baseline |
| 2 | Turnstile is built for the application, brand enquiry and report forms (ADR-021, ADR-022) but untested; off until keys are set | S3 | Verify on staging, set both keys before public launch |
| 3 | Bounce/complaint webhook and unsubscribe are built (ADR-022) but untested; the webhook is off until `RESEND_WEBHOOK_SECRET` is set | S3 | Run migration 0013 and the integration tests; try Resend's bounce test address on staging |
| 4 | Local compose keys are public defaults | S4 locally; S1 if used elsewhere | Production refuses insecure settings; use real keys from the secret manager |
| 5 | Rate limits do not cover every route | S3 | Review after load tests |
| 6 | Restore has never been drilled | S2 | RUNBOOK drill before beta |
| 7 | IDOR tests were written per resource during P4–P7 and have not been re-audited | S2 | Re-audit all `/me/*` routes before beta |
| 8 | Retention and deletion rules are placeholders awaiting counsel | S2 | OPEN_QUESTIONS |

## Reporting

Security issues go to the support address in `SUPPORT_EMAIL` with "security" in the subject. Treat any suspected exposure as S1 (docs/QA_PROCESS.md) and follow the incident basics in docs/RUNBOOK.md.
