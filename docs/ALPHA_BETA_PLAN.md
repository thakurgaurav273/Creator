# ALPHA_BETA_PLAN.md

Status: a plan for humans to run. **Nothing here has been done:** there is no staging or production deploy yet, no invite-code system, and no measured capacity. Numbers marked (assumption) are starting points to confirm with the founder.

## What is already built for it

- Feature flags with per-user targeting and kill switches for directory, connection requests, collaboration requests, brand enquiries, uploads and outgoing email; **opportunities** is a flag that starts off (Console › Settings › Rules and retention).
- The waiting room: admission limits and pause/release in Console › Waiting room, every change audited.
- **Invite codes** (ADR-020): created and revoked in Console › Waiting room › Invite codes; the application form takes a code (or `/?apply=1&invite=CODE`). **Written without a running stack: the migration and its integration tests have not been run.**
- **Maintenance mode** (the `writes` switch), **metrics** (`/metrics`, `infra/monitoring/alerts.yml`) and **Turnstile** on the application, brand and report forms (ADR-021, ADR-022). **All written without a running stack.**
- **Bounces, complaints and unsubscribe** (ADR-022): a signed Resend webhook (set `RESEND_WEBHOOK_SECRET`) suppresses a bounced or complaining address; non-essential email carries an unsubscribe link. **Written without a running stack; migration 0013 and the integration run are pending.**
- Feedback and setup-call and notify-me inboxes (API; see PROGRESS.md for what has a screen).
- Version in `/healthz` and the `X-Grovyn-Version` header; CHANGELOG and tags; rollback by redeploying the previous tag.

## What is not built yet (needed before a closed beta)

(Invite codes, maintenance mode, metrics, Turnstile and bounce handling are built but unverified, see above. Still needing a monitoring host: Prometheus, dashboards and routing alerts to a person. Nothing reports or filters by cohort.)

| Item | Note |
|---|---|
| **Resend webhook set up** | Create the webhook in Resend for `email.bounced` and `email.complained`, put its signing secret in `RESEND_WEBHOOK_SECRET`, then send to Resend's bounce test address and confirm the suppression row. Founder step. |
| **SPF, DKIM, DMARC** for the sending domain | DNS, done by the founder. |
| **Staging and production deploys** | docs/DEPLOY.md. |
| **Restore drill, ZAP scan, soak test, query plans** (`docs/QUERY_PLANS.md`) | docs/RUNBOOK.md, docs/ASVS.md, docs/CAPACITY.md. |

## Stages

**Alpha (internal, about 1 week, assumption).** The founder and a few trusted people use staging as creators and as staff, with the flags set per user. Goal: find S1 and S2 problems.

Exit: no open S1 or S2; scenarios 1–6 pass on staging; post-deploy smoke passes; restore drill done; performance targets in BUILD_SPEC §17 met in `docs/CAPACITY.md`.

**Closed beta (batches of 10, up to about 50 creators; assumption).** Production. Admit a batch from the waiting room (or by invite code once built). Watch the email log, the audit log, feedback and the health block for a few days before the next batch.

Move to the next batch when: no S1, no open S2 older than two days, email failures under 1%, and every feedback item has been read and tagged.

Exit to public launch: three consecutive batches meeting that, privacy and retention items confirmed by counsel (OPEN_QUESTIONS), and the launch checklist below done.

## Launch checklist

- [ ] CI green; `pnpm test:e2e` green on a rebuilt stack; admin and web click-through recorded in PROGRESS.md
- [ ] Production `ENCRYPTION_KEYS`, `HASH_KEY`, R2 and Resend keys set in the host's secret manager (never the local defaults)
- [ ] Email domain: SPF, DKIM, DMARC pass; a real test email arrives
- [ ] First super admin created with `bootstrap-admin`; a second super admin exists
- [ ] Backups on and a restore drill passed and written up in RUNBOOK.md
- [ ] Alerts set and routed to a person
- [ ] Load, burst and soak figures in CAPACITY.md; admission defaults set from them
- [ ] ZAP baseline scan and `docs/SECURITY_REVIEW.md` reviewed; no open S1/S2
- [ ] Guidelines and message templates reviewed by the founder (Console › Settings)
- [ ] Counsel has confirmed retention, deletion and the privacy copy
- [ ] Kill switches tested once (turn one off and on in staging)
- [ ] Rollback rehearsed on staging

## Roles

Founder: decides admission pace and reads feedback. Staff: review queue, leads, safety, privacy, daily health check (Console › Overview). Engineering: S1/S2 response, releases, backups.
