# BUILD_SPEC.md — Grovyn (creator.grovyn.in)

"The professional network and business workspace for creators."
You are CTO, solution architect, frontend engineer, backend/API engineer, database engineer and DevOps engineer.
Build a production-grade monorepo: convert the existing frontends to proper React, build the backend from
scratch, wire everything, and prove it works with automated tests. Correctness, security and honesty beat
speed. **Never claim something works unless you ran it and it passed.**

Companion docs: `FRONTEND_CONTRACT.md` (audit, first pass done), `DECISIONS.md` (ADRs), `OPEN_QUESTIONS.md`,
`PROGRESS.md`. Steering files in `.kiro/steering/` hold the always-on rules.

---

## 0. How you work
1. Frontend code is the source of truth for screens, fields, flows and data shapes. §1 principles are the source of truth for product rules. On conflict: follow the principles, log it in OPEN_QUESTIONS.md, choose the conservative option.
2. Work in the phases of §14. Each phase ends at a gate: typecheck, lint, migrations, tests. Do not start the next phase until the gate passes. Commit at every gate (`feat(p3): …`).
3. Never invent data. Seed only reference data. Never seed fake creators, brands, opportunities, metrics, testimonials or money.
4. Before any destructive or irreversible action (dropping data, force-push, deleting files you did not create, changing deploy settings) stop and ask.
5. Ambiguous and cheap to change → decide, log an ADR in DECISIONS.md, continue. Expensive to change → ask.
6. Keep docs/PROGRESS.md current: phase, done, tested, left.
7. No placeholders, TODO stubs or "implement later" in code reported as done. Out-of-scope → 501 with a documented error code, listed in PROGRESS.md.
8. Work in small verified steps. After each step run the relevant tests. If a command fails, read the error and fix the cause; do not paper over it.

## 0A. Repository restructure (first action of P0.5)
Current folder `Creator/` holds: `Landing page` (HTML), `creator dasboard UI/` (Vite shell + two HTML apps in `public/`), `Creators admil panel UI/` (React admin), `docs/`.
1. `git init` (if not a repo), commit everything as-is EXCEPT `node_modules` (add `.gitignore` first). Tag `pre-monorepo`.
2. Move originals with `git mv` into `legacy/` (`legacy/landing.html`, `legacy/workspace.html`, `legacy/directory.html`, `legacy/admin/`, `legacy/db/003_network.sql`). Do not delete anything.
3. Create the monorepo per ADR-001. Move `legacy/admin` source into `apps/admin` (it is already React) and clean it (remove AI Studio template deps).
4. `pnpm install` at the root; `pnpm -r typecheck` must pass.

## 0B. React conversion rules (P0.5)
- React 19, TypeScript strict, Vite, React Router, TanStack Query, zod. No Tailwind rewrite of the legacy CSS: port the CSS (custom properties, class names) so the result looks identical. Fonts: Bricolage Grotesque + Plus Jakarta Sans. Colours: paper #F4EEE1, ink #16130E, vermilion #FF4A1C, cobalt #2A3BF5, lime #D6FF3F.
- Mapping: each `v*()` view → a route component; `openModal(...)` → typed modal component with react-hook-form + zod; `drawer()` → Drawer; `toast()` → toast provider; `ic()` + `P` → Icon component; `allTasks()` and money helpers → pure functions in `packages/contracts` (shared with the API for parity tests).
- Routes: `/` landing, `/creators` directory, `/creators/shortlist`, `/apply`, `/login`, `/claim`, `/app/<route>` for every workspace route in FRONTEND_CONTRACT §2.2, `/app` gate screens. Keep hash-link redirects (`#deals` → `/app/deals`).
- Accessibility kept or improved: focus trap in modals, `aria-current`, labels, reduced-motion.
- During P0.5 the app may run on a **dev-only mock adapter** (`VITE_DEMO_MODE=true`) built from `makeSample()`/`makeFresh()` so screens can be compared. The mock adapter must be impossible to enable in production builds and is deleted in P8.
- Gate P0.5: Playwright screenshot comparison legacy vs React for every screen at 360, 390, 430, 1280 px shows no meaningful visual difference (document any intentional ones); every modal/form/action from FRONTEND_CONTRACT exists; typecheck + lint green.

## 1. Non-negotiable product principles
- Never invent creators, testimonials, follower counts, metrics, verification, revenue or opportunities.
- Every metric carries a source: SELF_REPORTED (with as_of date) | GROVYN_TRACKED | OFFICIALLY_CONNECTED (reserved). The API returns source and date next to the value.
- "Profile reviewed by Grovyn" is NOT verification. Social links are ADDED_BY_CREATOR unless a real ownership check happened (OWNERSHIP_CHECKED). Follower counts are never marked verified. The word "verified" never appears in any API field or public UI.
- No fake success. 2xx only after the write is committed. No fake queue positions or wait times; the waiting room exposes only real state.
- Instagram connection optional; manual links supported. No scraping of any platform.
- Private data (phone, email, PAN, GSTIN, bank details, invoices, deals, brand contacts, payments, rates, expenses, barter) is never returned by any public endpoint. Rates private by default; a creator may opt in to show a public rate RANGE ("from ₹X").
- Grovyn does not process payments. Finance features are records only. GST/TDS fields exist with "Check with your CA" helper text. No tax advice anywhere.
- Featured creators are an admin editorial choice only. Never paid, never automatic. Founding Creator badge is staff-set.
- All authorisation is server-side. Frontend hiding is not security.
- English, Hindi (Devanagari) and Hinglish everywhere; UTF-8 safe; search works across all three.
- Starts in Chhattisgarh (Raipur, Bhilai, Durg first) but open to creators anywhere in India and abroad. No minimum follower count.

## 2. Phase 0: frontend audit
A first pass exists in `docs/FRONTEND_CONTRACT.md`. Verify it against the code, resolve every `VERIFY`, and complete: every route/sub-tab/action; every form field (type, required, validation, max length, enum, default); every list (columns, sorts, filters, pagination, empty/loading/error states); every enum with exact strings; every mock/localStorage source with file + line + shape; every derived number with formula; screen → endpoints → tables matrix. Then update the scope diff (§6 of the contract). Show it to the founder and wait.

## 3. Feature scope
Workspace navigation (from the UI):
WORK: Today · Deals (with routed brand-enquiry inbox) · Brands · Collaborations · Content planner · Opportunities (+ My applications; flag-gated) · Money (Invoices, Barter, Expenses) · Instagram automations (coming soon: interest survey only)
NETWORK: Discover creators · My network (connections, incoming, outgoing, saved, blocked) · Collaboration requests
PRESENCE: My profile (edit + preview, links in bio, services and rates, audience, visibility and trust) · Portfolio · Media kit · Insights
ACCOUNT: Notifications · Settings (account, invoicing and payments, notifications, your data, coming next)

In scope (P0):
A. **Auth and account:** apply first, then claim account by email (72h single-use token, stored hashed), login, logout, logout all devices, session list, password reset (30 min), email verification, email change with re-verification, password change, data export, account deletion request.
B. **Application states:** NOT_STARTED, REGISTRATION_STARTED, APPLICATION_SUBMITTED, WAITING_FOR_CAPACITY, UNDER_REVIEW, ADDITIONAL_INFORMATION_REQUIRED, APPROVED, REJECTED, ACTIVATED. One active application per email. Waiting room gates profile onboarding (not the application insert). Gate screens per FRONTEND_CONTRACT §2.1.
C. **Today:** one task system. Auto tasks from: routed enquiries, deal follow-ups, deliverable deadlines, revisions, approved-ready-to-publish, completed-but-uninvoiced collaborations, invoice due/overdue, usage rights ending, exclusivity ending, dated content-plan items, connection requests, collab requests. Manual tasks too. Actions: complete, snooze, dismiss, reopen. Buckets: overdue, today, this week, everything. Founding setup checklist (real completion state).
D. **Deals:** "Log an enquiry" quick-create (works with brand name + title in one request; find-or-create brand case-insensitively). Stages Lead → Pitched → Talking → Negotiating → Won / Lost. Activity timeline (Message, Call, Email, Meeting, Proposal sent, They replied + system entries). Next follow-up date with "done, remind me in N days". "Mark as won" (Confirm the deal form) creates the collaboration atomically. Routed brand enquiries: accept (→ deal, source GROVYN_ENQUIRY), decline with private reason, report.
E. **Brands:** private CRM: brands, relationship status, contacts (name/role, channel, value), notes, deal history, totals, last contact.
F. **Collaborations:** brand or creator-to-creator; brief, references; deliverables (qty, platform, due, publish-by, status, revisions used vs limit, live link, notes); contract status; usage rights (scope, start, months/end); exclusivity (text, until); payment terms (advance %, pay within days); barter (item, value, received, date); campaign report metrics (self-reported, dated).
G. **Money:** invoices (advance/balance/full/other), line items, GST and TDS, partial payments, outstanding and overdue, reminder message + reminder records, payment details on invoice (UPI ID with QR, bank), print view, expenses, barter summary, summaries by period/brand/status, CSV export.
H. **Content planner:** items (title, stage Ideas/Drafting/Scheduled/Published, platform, date, caption, reference link, linked collaboration), board + calendar, publish → add to portfolio.
I. **Opportunities:** real listings only, created by staff. Honest empty state. Apply, withdraw, My applications. UI behind a feature flag until listings exist; "notify me" interest stored.
J. **Network:** directory search + filters, connection requests (send/accept/decline/withdraw/remove; note ≤200), saved creators, blocks, collaboration requests (type, idea 10–600, when, budget; send/accept/decline/withdraw; "track" → collaboration), reports.
K. **Presence:** profile edit with preview DTO, links in bio (≤10, https only, ordered, on/off), services and rates, audience (self-reported, dated, free-form rows + optional structured fields), visibility and trust toggles (FRONTEND_CONTRACT §2.4 Visibility), portfolio (kinds, featured/best work, case study, order, views with recorded date), media kit (sections, share link, revoke, print view), insights (GROVYN_TRACKED daily counts: profile views, portfolio views, shares, enquiry clicks, referrer buckets).
L. **Notifications:** in-app list, unread count, mark read / all read, per-type in-app + email preferences (5 types in the UI).
M. **Settings:** account basics, invoicing and payments (prefix, pay-within days, follow-up days, GST registered, payment details), notifications, data export, feature votes ("Coming next"), timezone (default Asia/Kolkata), currency display (default INR).
N. **Public side:** landing forms; directory with combined filters (category, subcategory, country, state, district, city, language, platform, format, collab type, availability, public rate range), sort (recently joined / recently updated / name), cursor "load more", facets with counts, search suggestions; public profile by slug (SSR with OG tags); report a profile; brand enquiry form (no brand accounts at launch; shortlist stays on-device).
O. **Admin APIs + admin panel wiring:** every view in FRONTEND_CONTRACT §4: overview, review queue (rubric, duplicate flag, assignee, notes, info request, approve/reject), profiles (post-publish edit diffs), creators (ownership checks, featured, founding badge, hide/restore), leads = brand enquiries (pipeline statuses, owner, follow-up, routing to creators), safety cases (severity, evidence, decision, appeal), privacy requests, ops (admission/waiting-room settings, kill switches), email log, audit log, insights, team (staff, roles, MFA, sessions), settings (categories/subcategories, locations, rubric, email templates). Staff need a role + TOTP MFA. First admin via CLI bootstrap.
P. **Small creator features from the UI:** feedback (with screen/route, app version, browser), setup-call request, feature-interest votes, "Made with Grovyn" toggle.

Out of scope (501 or omitted): public feed, messaging, AI features, payment settlement, e-signatures, team accounts, gamification, official social API integrations, Instagram automations, emails from Grovyn to brands on a creator's behalf.

## 4. Tech stack (justify deviations in DECISIONS.md)
- Monorepo: pnpm workspaces + Turborepo (ADR-001).
- Frontend: React 19, TypeScript strict, Vite, React Router, TanStack Query, react-hook-form + zod, generated API client. No UI library that changes the look.
- Runtime: current Node.js Active LTS (check nodejs.org; record in ADR-007).
- HTTP: Express 5.
- DB: PostgreSQL 17, extensions citext, pg_trgm, unaccent.
- Data access: Kysely (typed SQL). Migrations: plain versioned SQL with up/down via node-pg-migrate. Never edit an applied migration.
- Validation: zod for every input and output DTO, in `packages/contracts`. OpenAPI 3.1 generated from zod.
- Auth: argon2id; server-side sessions in Postgres, opaque token in an httpOnly, Secure, SameSite=Lax cookie; CSRF protection for cookie-authenticated writes (Origin check + custom header, or double-submit). TOTP via otplib for staff.
- Security middleware: helmet, strict CORS allowlist from env, body size limits, rate limiting.
- Jobs: separate worker process on a Postgres job table (`FOR UPDATE SKIP LOCKED`) + transactional outbox for emails and notifications. No Redis at launch; rate limiter and queue behind interfaces.
- Files: S3-compatible (Cloudflare R2 prod, MinIO local). Presigned PUT + confirm step. sharp re-encodes images and strips EXIF.
- Email: provider adapter, Resend default, Mailpit locally.
- Logging: pino JSON with request ID; never log secrets, tokens, passwords, PAN, GSTIN, bank account, phone or full email. Sentry adapter (no-op when DSN unset).
- Tests: Vitest + Supertest + Testcontainers (real Postgres, no DB mocks for repo tests) + Playwright + fast-check + axe.

## 5. Architecture
Modular monolith: one API process + one worker process, same codebase (`apps/api`), same database.
```
apps/api/src/
  app.ts server.ts worker.ts
  cli/ (bootstrap-admin, seed-reference, rotate-keys)
  config/ (zod-validated env; refuse to start on invalid config)
  db/ (pool, transaction helper, migrations/, seeds/reference/)
  lib/ (errors, pagination, idempotency, money, dates/IST, crypto, slug, search, audit, rateLimit, flags)
  modules/<module>/ { routes.ts, service.ts, repo.ts, policies.ts, dto.ts, *.test.ts }   (schemas live in packages/contracts)
    auth, applications, admission, profiles, presence (bio-links, services, audience, portfolio, mediaKit, insights),
    media, tasks, deals, enquiries, brands, collaborations, planner, money (invoices, payments, expenses, barter),
    opportunities, network, directory, public, notifications, settings, privacy, reports, feedback, flags, admin
  jobs/ (emails, task generation, overdue sweeps, rights/exclusivity reminders, follow-up reminders, collab-request expiry,
         media processing, insights rollup, data export, account deletion, cleanup)
```
Rules: routes only parse/validate and call services; services hold rules and open transactions; repos hold SQL; policies hold authorisation. Every creator-owned query is scoped by the creator_id from the session, never from body/URL. Another creator's private resource → 404 (not 403). Public responses only through explicit allowlist DTOs; never spread a DB row into a response.

## 6. Database design
Conventions: UUID PKs (uuidv7 if available, else gen_random_uuid()); created_at/updated_at timestamptz NOT NULL; deleted_at for restorable soft delete; version INT for optimistic concurrency on editable aggregates; statuses as text + CHECK (one style, consistently); money BIGINT paise + currency CHAR(3) DEFAULT 'INR'; timestamps UTC; calendar days as DATE. Index every FK; add partial/composite indexes for real queries; CHECK constraints for invariants.

Minimum tables (finalise from the audit; enums per FRONTEND_CONTRACT §2.3 and ADR-004):
- **Identity:** users(email citext UNIQUE, password_hash, email_verified_at, status ACTIVE|LOCKED|DELETION_PENDING|DELETED, timezone, last_login_at); sessions(user_id, token_hash UNIQUE, last_seen_at, expires_at, revoked_at, ip_hash, user_agent); auth_tokens(user_id NULL, email, purpose CLAIM|EMAIL_VERIFY|PASSWORD_RESET|EMAIL_CHANGE|STAFF_INVITE, token_hash UNIQUE, expires_at, used_at) — CLAIM 72h, PASSWORD_RESET 30m, STAFF_INVITE 24h, EMAIL_VERIFY 24h, single use, hash only; staff_members(user_id, roles[] from the admin panel's RoleKey, totp_secret_encrypted, mfa_enabled_at, status); staff_login_events; consents(user_id NULL, email NULL, purpose, policy_version, granted_at, withdrawn_at, ip_hash); policy_versions.
- **Admission:** applications(email citext, submission_id UNIQUE, state, payload jsonb validated, age_confirmed, assignee_staff_id, rubric jsonb, duplicate_of NULL, reviewer_id, decision_reason, info_request_note, info_response, resubmit_after, submitted_at, decided_at) with partial UNIQUE one active per email; application_events; application_notes; admission_settings (single row: applications_open, onboarding_open, waiting_room_on, max_active_onboarding, per_minute, per_hour, batch); admission_slots.
- **Profile:** creators(user_id UNIQUE, slug citext UNIQUE, display_name, full_name, headline, bio, city, district, state, country, primary_category_id, availability OPEN|LIMITED|CLOSED, profile_status DRAFT|IN_REVIEW|CHANGES_REQUESTED|PUBLISHED|HIDDEN_BY_CREATOR|HIDDEN_BY_ADMIN, publication_consent_at, reviewed_by_grovyn_at, founding_badge_at, made_with_grovyn bool, visibility jsonb (8 toggles), avatar_media_id, cover_media_id, phone_encrypted, pan_encrypted, gstin_encrypted, business_name, billing_address jsonb, state_code, search_vector tsvector, version); creator_categories/subcategories/formats/collab_types/languages join tables; profile_edits (field, from, to, at, reviewed_at) for post-publish review.
- social_accounts(platform, handle, url, show_on_profile, ownership_status ADDED_BY_CREATOR|OWNERSHIP_CHECKED, ownership_method, ownership_checked_by, ownership_checked_at, follower_count, follower_source, follower_as_of, is_primary, sort_order).
- bio_links(title, url https, enabled, sort_order) max 10 per creator (enforced in service + trigger).
- audience_snapshots(platform NULL, source, source_note, as_of DATE, rows jsonb [{label,value}], top_cities jsonb, age_bands jsonb, gender_split jsonb). Never computed or estimated.
- services(name, description, platform, format, rate_min_paise, rate_max_paise NULL, rate_visibility PRIVATE|PUBLIC_RANGE, turnaround_days, includes jsonb, sort_order, active).
- portfolio_items(kind REEL|YOUTUBE|PHOTO|LINK|CASE_STUDY, title ≤100, description, brand_name, url, media_id, views NULL, views_recorded_on NULL, views_source SELF_REPORTED, is_featured, is_case_study, collaboration_id NULL, visibility, sort_order, published_on).
- media_assets(owner_creator_id, storage_key, mime, bytes, width, height, sha256, status PENDING|READY|REJECTED, variants jsonb).
- media_kits(creator_id UNIQUE, sections jsonb, theme, share_token_hash NULL, share_enabled, last_shared_at). Private fields can never be included.
- profile_view_daily(creator_id, day, profile_views, portfolio_views, shares, enquiry_clicks, referrers jsonb) — GROVYN_TRACKED aggregates only, no visitor identifiers.
- **Workspace (private, scoped by creator_id):** brands(name, website, industry, city, instagram_handle, source, relationship NEW|ACTIVE|PAST_CLIENT|PAUSED|DO_NOT_WORK_WITH, notes, tags[], deleted_at) UNIQUE(creator_id, lower(name)) where not deleted; brand_contacts(name, role, channel, value, email, phone, notes, is_primary); deals(brand_id, title, services_text, stage, source, estimated_value_paise, currency, expected_close_on, next_follow_up_on, last_contact_at, lost_reason, won_at, lost_at, collaboration_id NULL, brand_enquiry_id NULL, notes, links[], version, deleted_at); deal_activities(kind, body, from_stage, to_stage, at); collaborations(deal_id UNIQUE NULL, brand_id NULL, partner_creator_id NULL, collab_request_id NULL, title, status NOT_STARTED|IN_PRODUCTION|WAITING_ON_BRAND|COMPLETED|CANCELLED, brief, references[], agreed_fee_paise, currency, default_revision_limit, contract_status NOT_DISCUSSED|AGREED_WHATSAPP|AGREED_EMAIL|DRAFT_SENT|SIGNED, contract_link, contract_media_id, advance_pct, pay_within_days, start_on, end_on, version); deliverables(title, platform, quantity, due_on, publish_by_on, status TO_DO|IN_PROGRESS|SUBMITTED|CHANGES_REQUESTED|APPROVED|PUBLISHED, revision_limit, live_url, published_at, sort_order); deliverable_revisions(requested_at, note) (revisions_used = count; warn past limit, never block); usage_rights(scope_text, channels[], paid_usage, territory, starts_on, ends_on, notes); exclusivity(text, category, starts_on, ends_on); barter_items(item, value_paise, received, received_on); campaign_metrics(deliverable_id NULL, metric, value, recorded_on, source SELF_REPORTED); content_plan_items(title, stage IDEAS|DRAFTING|SCHEDULED|PUBLISHED, platform, planned_on, caption, reference_url, collaboration_id NULL, portfolio_item_id NULL).
- **Money:** invoices(collaboration_id NULL, brand_id NULL, client_name NULL, kind ADVANCE|BALANCE|FULL|OTHER, number NULL until issued, fy, issue_date, due_date, currency, subtotal_paise, gst_rate_bp, gst_type NONE|CGST_SGST|IGST, cgst/sgst/igst_paise, total_paise, tds_rate_bp, tds_section NULL, status DRAFT|ISSUED|PARTIALLY_PAID|PAID|VOID, void_reason, notes, version) UNIQUE(creator_id, number); invoice_number_counters(creator_id, fy, next_value) row-locked; invoice_line_items; payments(amount_paise, tds_deducted_paise, received_on, method BANK_TRANSFER|UPI|CHEQUE|CASH|OTHER, reference, notes); expenses(spent_on, description, amount_paise, collaboration_id NULL); reminders(target_type, target_id, remind_at, channel IN_APP|EMAIL_TO_CREATOR, sent_at); creator_payment_details(upi_id, account_holder, bank_name, account_number_encrypted, ifsc).
- tasks(kind, title, due_at, status OPEN|DONE|SNOOZED|DISMISSED, snoozed_until, source_type, source_id, dedupe_key, is_auto, completed_at) UNIQUE(creator_id, dedupe_key).
- **Opportunities:** opportunities(created_by_staff, brand_display_name, title, description, category_ids[], cities[], formats[], budget_min/max_paise NULL, apply_by, status DRAFT|OPEN|CLOSED, published_at); opportunity_applications(pitch, status SUBMITTED|SHORTLISTED|NOT_SELECTED|WITHDRAWN) UNIQUE(opportunity_id, creator_id).
- **Network:** connections(user_low, user_high canonical, requested_by, status PENDING|ACCEPTED|DECLINED|WITHDRAWN|REMOVED, message ≤200, responded_at) UNIQUE pair; saved_creators UNIQUE pair; blocks UNIQUE pair (hides both sides from each other's directory and profile views, auto-withdraws pending requests, removes the connection); collaboration_requests(from, to, kind, idea 10–600, timing_text, budget_kind, status PENDING|ACCEPTED|DECLINED|WITHDRAWN|EXPIRED, responded_at, collaboration_id NULL); reports(reporter_user_id NULL, reporter_email NULL, target_type, target_id, reason (UI list), details, status OPEN|IN_REVIEW|ACTIONED|DISMISSED); safety_cases(report_ids, severity LOW|MEDIUM|HIGH, status OPEN|INVESTIGATING|ACTION_TAKEN|DISMISSED|APPEALED, owner, evidence jsonb, decision jsonb); featured_creators(placement, starts_at, ends_at, chosen_by_staff, note).
- **Brand side:** brand_enquiries(submission_id UNIQUE, org_name, contact_name, email, phone, website, city, industry, creator_category, budget_range, timeline, brief, status NEW|REVIEWING|CONTACTED|QUALIFIED|IN_DISCUSSION|CONVERTED|CLOSED|NOT_QUALIFIED, owner_staff_id, follow_up_on, routed_at); brand_enquiry_creators(enquiry_id, creator_id, routed_at, creator_status NEW|ACCEPTED|DECLINED, decline_reason, deal_id NULL); brand_enquiry_notes.
- **Platform:** notifications(user_id, type, title, body, link, payload, read_at); notification_preferences(user_id, type, in_app, email); privacy_requests(kind EXPORT|DELETE|CORRECTION, status, id_check, hold_reason, due_by, completed_at, artifact_key); feedback(user_id, kind, message ≤1500, route, app_version, user_agent, screenshot_media_id); setup_call_requests; feature_interest(user_id, feature, options[], note); feature_flags(key, enabled, rules jsonb); invite_codes; email_log(template, version, to_hash, status, attempts, error); email_templates(key, version, subject, body); review_rubric; audit_log (append-only); outbox; jobs; idempotency_keys; rate_limit_buckets.
- **Reference data** (idempotent, versioned seeds): the 18 categories (exact labels in FRONTEND_CONTRACT §1.3), subcategories (from admin settings), languages, formats, collab types, platforms, industries, budget ranges, countries, Indian states with GST state codes, districts. Load the current Chhattisgarh district list from an official government source; record the URL and date in the seed file. Do not type it from memory.
- **Search:** creators.search_vector (simple config + unaccent) over display_name, headline, bio, city, categories; trigram indexes on display_name and handles for suggestions and Hinglish typos.
- **DB roles:** app_migrator (DDL), app_runtime (DML only; no UPDATE/DELETE on audit_log).

## 7. Business rules and state machines
Each state machine is a single transition function with an allowed-transitions table and a unit test for every allowed and forbidden transition.
- **Application:** per §3B. Reason required for REJECTED and ADDITIONAL_INFORMATION_REQUIRED. 30-day resubmission cooldown after REJECTED (configurable). APPROVED sends a CLAIM token via the outbox. ACTIVATED when the claim completes.
- **Profile publish:** only when ACTIVATED, required fields present (from the audit: display name, category, city, headline, ≥1 portfolio item or link — confirm), publication consent recorded. First publish → IN_REVIEW → staff approve. Later edits publish immediately and create profile_edits for review. HIDDEN_BY_ADMIN lifted by staff only.
- **Deals:** free movement among LEAD/PITCHED/TALKING/NEGOTIATING. LOST needs a reason; LOST can be reopened to any open stage. WON only via POST /me/deals/:id/win which in ONE transaction: sets WON, creates the collaboration (deliverables parsed from "2 x Reel" lines, usage rights, exclusivity, barter, payment terms, optional advance invoice draft), links both ways, writes activities, generates tasks. WON is terminal at launch. Every stage change writes a deal_activity.
- **Enquiry inbox:** accept → creates brand (find-or-create) + deal (source GROVYN_ENQUIRY) + activity "Enquiry accepted", reveals contact; decline → private reason; report → reports row.
- **Deliverables:** revisions_used may exceed revision_limit; API returns overLimit: true. PUBLISHED requires live_url.
- **Invoices:** DRAFT fully editable. ISSUE assigns the number (gapless per creator per Indian FY April–March IST, format per OPEN_QUESTIONS Q6) and freezes amounts. VOID needs a reason and keeps the number. Totals always recomputed on the server. GST helper: creator state_code = brand state_code → CGST+SGST split equally, else IGST; creator may override; responses include helperText "Check with your CA". Balance = total − Σpayments.amount − Σpayments.tds_deducted. Status recomputed in the same transaction as every payment insert/delete. Payment > remaining balance → 422 PAYMENT_EXCEEDS_BALANCE. Overdue is derived (due_date < today in creator TZ and balance > 0), not stored.
- **Usage rights end:** calendar months, not 30-day months. "Ending soon" = within 45 days (UI rule).
- **Tasks:** auto tasks created/updated/closed by services and the worker using dedupe_key (`deal:{id}:followup`, `invoice:{id}:due`, `rights:{id}:ending`, `deliverable:{id}:due`, …). Completing the source closes the task. Snoozed tasks reappear at snoozed_until. Buckets use the creator's timezone.
- **Network:** cannot connect to, save, or request yourself or anyone in a block relation either way; answer with a generic 404/422 that does not reveal the block. Limits: 20 connection requests/day, 10 collaboration requests/day (configurable), 429 + Retry-After. Declined connection cannot be re-sent for 30 days. Visibility toggles (allow connections/collab requests/enquiries, listed in directory) enforced server-side.
- **Featured:** staff only, start/end, directory shows active ones only.
- **Opportunities:** only OPEN visible; applying after apply_by → 422.

## 8. API design
- Base `/api/v1`, JSON, camelCase JSON / snake_case SQL.
- Error envelope `{ "error": { "code", "message", "fields"?, "requestId" } }`. 400 validation, 401 unauthenticated, 403 forbidden (staff only), 404 not found/not yours, 409 version conflict/duplicate, 410 expired token, 422 business rule, 429 rate limited, 501 out of scope. Catalogue in docs/ERRORS.md.
- Cursor pagination `?limit=1–100 (default 20)&cursor=` → `{ items, nextCursor }`.
- Optimistic concurrency: editable aggregates return `version`; PATCH requires it; mismatch → 409 VERSION_CONFLICT with the current resource.
- Idempotency-Key header supported; required for application submit, brand enquiry, invoice issue, payment create, deal win, enquiry accept. Same key + same body → replay; same key + different body → 409. The landing forms' `submissionId` maps to this.
- Endpoints (finalise from the audit; all /me/* need a creator session):
  - Public: GET /public/creators, /public/facets, /public/search/suggest, /public/creators/:slug, /public/media-kits/:token, /public/reference; POST /public/applications, /public/brand-enquiries, /public/reports, /public/insights-events (view/share/click beacons, rate-limited).
  - Pages (SSR from API): GET /creators/:slug (OG/Twitter meta, canonical, JSON-LD Person, robots by status), GET /sitemap.xml (PUBLISHED only).
  - Auth: POST /auth/claim, /auth/login, /auth/logout, /auth/logout-all, GET /auth/session, POST /auth/password/forgot, /auth/password/reset, /auth/password/change, /auth/email/verify, /auth/email/change, GET /auth/csrf.
  - Me: GET /me, GET/PATCH /me/application, GET /me/onboarding, GET /me/setup-checklist.
  - Today/tasks: GET /me/today, GET/POST /me/tasks, PATCH /me/tasks/:id, POST /me/tasks/:id/complete|snooze|dismiss|reopen.
  - Deals: GET/POST /me/deals, POST /me/deals/quick, GET/PATCH/DELETE /me/deals/:id, POST /me/deals/:id/stage|win|lose|reopen|follow-up-done, GET/POST /me/deals/:id/activities, GET /me/deals/pipeline.
  - Enquiry inbox: GET /me/brand-enquiries, POST /me/brand-enquiries/:id/accept|decline|report.
  - Brands: GET/POST /me/brands, GET/PATCH/DELETE /me/brands/:id, GET/POST /me/brands/:id/contacts, PATCH/DELETE /me/brand-contacts/:id, GET /me/brands/:id/summary.
  - Collaborations: GET /me/collaborations, GET/PATCH /me/collaborations/:id, POST /me/collaborations/:id/status, CRUD /me/collaborations/:id/deliverables, POST /me/deliverables/:id/revisions|status, PUT /me/collaborations/:id/usage-rights|exclusivity|barter|terms, CRUD /me/collaborations/:id/metrics.
  - Planner: CRUD /me/content-plan, POST /me/content-plan/:id/to-portfolio.
  - Money: GET/POST /me/invoices, GET/PATCH/DELETE(draft) /me/invoices/:id, POST /me/invoices/:id/issue|void, GET /me/invoices/:id/print (HTML with UPI QR), GET/POST /me/invoices/:id/payments, DELETE /me/payments/:id, GET /me/invoices/:id/reminder-text, CRUD /me/reminders, CRUD /me/expenses, GET /me/money/summary (?from&to&groupBy=month|brand|status), GET /me/money/barter, GET /me/money/export.csv, GET/PUT /me/payment-details.
  - Opportunities: GET /me/opportunities, GET /me/opportunities/:id, POST /me/opportunities/:id/apply, GET /me/opportunity-applications, POST /me/opportunity-applications/:id/withdraw.
  - Network: GET /me/network/discover, GET /me/connections, GET /me/connection-requests?direction=, POST /me/connection-requests, POST /me/connection-requests/:id/accept|decline|withdraw, DELETE /me/connections/:id, GET/POST/DELETE /me/saved, GET/POST/DELETE /me/blocks, GET/POST /me/collab-requests, POST /me/collab-requests/:id/accept|decline|withdraw|track.
  - Presence: GET/PATCH /me/profile, GET /me/profile/preview (exactly the public DTO), POST /me/profile/publish|unpublish, CRUD /me/social-accounts, CRUD /me/bio-links + PUT /me/bio-links/order, CRUD /me/audience-snapshots, CRUD /me/services, CRUD /me/portfolio + PUT /me/portfolio/order, GET/PATCH /me/media-kit, POST/DELETE /me/media-kit/share-link, GET /me/insights?days=30|90.
  - Media: POST /me/uploads, POST /me/uploads/:id/confirm, DELETE /me/media/:id.
  - Notifications: GET /me/notifications, GET /me/notifications/unread-count, POST /me/notifications/:id/read, POST /me/notifications/read-all, GET/PUT /me/notification-preferences.
  - Settings/privacy: GET/PATCH /me/settings, GET /me/sessions, DELETE /me/sessions/:id, GET/POST /me/consents, POST /me/privacy/export|delete, GET /me/privacy/requests, POST /me/feedback, POST /me/setup-call, POST /me/feature-interest.
  - Admin (/admin/*, staff session + MFA + role/permission checks, every write audited): one module per admin route in FRONTEND_CONTRACT §4.
  - System: GET /healthz, GET /readyz, GET /api/v1/openapi.json.

## 9. Security and privacy
- Passwords: argon2id, min 10 chars, common-password list, generic login errors, progressive lockout per account and IP.
- Tokens/session IDs: ≥32 bytes from crypto.randomBytes, stored as SHA-256, compared in constant time. Rotate session on login and privilege change. Idle + absolute timeout from config.
- Field encryption: PAN, GSTIN, phone, bank account number, TOTP secrets with AES-256-GCM, key ID stored with ciphertext, CLI to re-encrypt. Format validation only (PAN AAAAA9999A, GSTIN 15-char, E.164, IFSC); never call these "verified".
- Uploads: mime allowlist by magic bytes, size limits, sharp re-encode + EXIF strip, random keys, private bucket, public variants only for PUBLISHED content via signed/CDN URLs.
- Authorisation tests: for every /me/* resource creator B cannot read/update/delete creator A's record (404). For every public endpoint, serialized JSON checked against a denylist (phone, email, pan, gstin, bank, upi, private rates, deals, invoices, payments, expenses, barter, brand contacts).
- Blocks enforced in SQL, not after fetching. Rate limits on login, forgot-password, claim, application submit, brand enquiry, reports, search suggest, insights beacons, connection and collab requests.
- helmet; strict CSP on SSR pages; no stack traces in responses.
- Audit log for all staff actions and sensitive creator actions (login, password/email change, publish/unpublish, invoice issue/void, payment details change, data export, deletion request).
- Privacy (DPDP-aware, not legal advice): consents with policy version; export = JSON+CSV zip via worker; deletion with configurable grace period, then delete/anonymise, keeping only config-marked required records. Retention periods are config with conservative placeholders marked "counsel to confirm".

## 10. Background worker
Each job idempotent, exponential backoff, dead-lettered after N attempts, logged: outbox emails; auto tasks (hourly); invoice due/overdue (daily, IST); rights/exclusivity reminders (7 days and 1 day before); follow-up reminders; collab-request expiry (default 14 days); media processing; insights daily rollup; data export; account deletion; purge expired tokens, sessions, idempotency keys, abandoned uploads; facet refresh if materialised. Schedule via the Postgres job table with run_at; never in-memory timers alone. Use make_interval/explicit units for expiries in SQL; unit-test 72h / 30m / 24h.

## 11. DevOps
- docker-compose: postgres, minio (+ bucket bootstrap), mailpit, api, worker, web, admin.
- Multi-stage Dockerfiles, non-root, healthchecks, production deps only.
- `.env.example` per app, every variable commented; config validated at boot.
- Root scripts (turbo): dev, build, start, start:worker, migrate:up, migrate:down, seed:reference, bootstrap:admin, test, test:unit, test:integration, test:e2e, lint, typecheck, openapi:generate, client:generate.
- GitHub Actions: install, lint, typecheck, migrate against service Postgres, tests with coverage, Playwright, build images. Fail on any error.
- Graceful shutdown. Backups: daily logical + PITR for the managed Postgres; tested restore in docs/RUNBOOK.md.
- docs/DEPLOY.md for Dokploy (the founder's existing setup) on an India region, with managed Postgres recommendation, env vars, migrations on deploy, worker as a separate service, rollback. Cost figures stated as assumptions.
- Load test (k6 or autocannon) for directory search, profile view, login, Today → docs/CAPACITY.md. Admission defaults (50 sessions, 20/min, 400/hour) are placeholders; tune from measurements.

## 12. Testing (all must pass at the final gate)
- Unit: every state machine; money math (GST split, TDS, balances, paise rounding, FY boundaries 31 Mar/1 Apr IST); invoice numbering under concurrency; task dedupe; date bucketing across timezones; slug generation incl. Devanagari; deliverable line parser ("2 x Reel"); usage-rights calendar months; parity tests: shared pure functions in packages/contracts give the same results as the legacy formulas in FRONTEND_CONTRACT §2.7 where the rules are unchanged.
- Integration (real Postgres): every endpoint's happy path and main failures; IDOR for every /me resource; public-DTO leak tests; idempotency replay; 409s; rate limits; blocks.
- E2E scenarios: (1) apply → admin approve → claim → login → onboarding → publish → appears in directory. (2) log enquiry → stages → win → collaboration with deliverables → advance invoice issue → partial payment → balance invoice → full payment → money summary matches. (3) connection request → accept → collab request → decline; block removes connection and hides profiles. (4) brand enquiry → admin routes it → creator notified → accepts → deal with source GROVYN_ENQUIRY. (5) data export and deletion via the worker.
- Coverage ≥ 85% lines on services and policies (not a substitute for the scenarios).

## 13. Frontend integration (P8a web, P8b admin)
- Generated typed client in packages/api-client used by both apps. Replace every mock source listed in FRONTEND_CONTRACT with real calls; delete the demo adapter.
- Keep the design. Real loading, empty, error and 409-conflict states on every screen. Success toasts only after 2xx. Optimistic UI only with rollback.
- Opportunities: honest empty state when none. Brand shortlist stays on-device; enquiry submit goes to the API.
- Dev proxy so web/admin and API share an origin; document prod domains (creator.grovyn.in, /api path; admin on a separate subdomain with stricter cookies) and cookie settings.
- Verify main screens at 360, 390, 430 px and desktop after wiring.
- Admin panel: rename "verification" labels (ADR-006); every action calls a real admin endpoint; permission checks server-side.

## 14. Phases and gates
- **P0 Audit:** verify/complete FRONTEND_CONTRACT.md + scope diff. Gate: founder has seen it.
- **P0.5 Monorepo + React conversion:** §0A + §0B. Gate: screenshot parity, all forms/actions present, typecheck/lint green, legacy untouched.
- **P1 Foundation:** layout, config, logging, errors, DB, migrations runner, reference seeds, health, OpenAPI, CI, docker-compose. Gate: compose up works, migrate up/down/up works, CI green.
- **P2 Auth, applications, admission, staff bootstrap + MFA, outbox emails.** Gate: scenario 1 up to login.
- **P3 Profile and presence** (profile, socials, bio links, audience, services, portfolio, uploads, media kit, insights, publish, public profile, SSR, sitemap). Gate: scenario 1 complete; leak tests pass.
- **P4 Workspace core** (brands, deals, enquiry inbox, collaborations, deliverables, rights, exclusivity, barter, metrics, planner, tasks, Today). Gate: scenario 2 up to collaboration; all state-machine tests pass.
- **P5 Money** (invoices, numbering, GST/TDS, payments, expenses, summaries, CSV, reminders, payment details, print). Gate: scenario 2 complete.
- **P6 Network and directory** (search, facets, suggestions, connections, saved, blocks, collab requests, reports, featured). Gate: scenario 3; search works for English, Devanagari and Hinglish.
- **P7 Opportunities, brand enquiries, notifications, settings, privacy, feedback, flags, admin APIs.** Gate: scenarios 4 and 5.
- **P8a Wire web app. P8b Wire admin panel.** Gate: every mock source removed; manual click-through checklist in PROGRESS.md with pass/fail per screen; Playwright scenarios green.
- **P9 Hardening:** load tests, OWASP ASVS L1 checklist, dependency audit, docs (README, RUNBOOK, DEPLOY, CAPACITY, ERRORS, DECISIONS). Gate: all green.
- **P10 Staging and alpha:** deploy staging + production, flags, invite codes, feedback, dashboards, alerts, restore drill, ZAP scan, soak test. Gate: alpha tooling ready, §18 levels green, §17 targets met on staging.
- **P11 Beta readiness:** ALPHA_BETA_PLAN.md, QA_PROCESS.md, SECURITY_REVIEW.md, launch checklist for §17–21. Gate: founder reviews.

## 15. Defaults for undecided founder items (configurable; each an ADR)
D1 apply-first flow. D2 brand form fields exactly as the frontend. D3 18+ confirmation stored as a consent record. D4 staff review before first publish; later edits publish immediately and are flagged via edit diff. D5 Resend adapter. D6 retention as config placeholders, "counsel to confirm". D7 first admins via CLI only. D8 support email from env (UI uses contact@grovyn.in). D9 30-day resubmission cooldown. D10 versioned policy records with placeholder text; acceptance of the current version required.

## 16. Definition of done and final report
Done: all gates passed, CI green, fresh clone → running via documented steps, OpenAPI complete, typed client wired in web and admin, no mock data in production paths, all docs written.
Final report (short): what was built, test results (counts and coverage), what is not done and why, open questions, exact local run commands, performance table (endpoint, p50, p95, p99 at target load), test counts per QA level, open risks, anything needing a human (counsel, DNS, beta users).

## 17. Performance
Targets (staging = prod hardware, at target load): p95 ≤ 150 ms single-record reads and /me lists; ≤ 300 ms writes; ≤ 250 ms directory search and facets; ≤ 200 ms GET /me/today; p99 ≤ 2× p95; error rate < 0.1%. Target load (assumption, configurable): 1,000 creators, 100 concurrent users, 30 rps peak, 5× burst for 60 s.
How: pg_stat_statements; EXPLAIN (ANALYZE, BUFFERS) for every list/search query in docs/QUERY_PLANS.md, no seq scans on growing tables; no N+1 (test helper counts queries per request and fails if it grows with page size); no SELECT *; page size ≤100; keyset pagination only; GET /me/today uses a fixed small number of queries; statement_timeout 5 s API / 60 s worker; idle_in_transaction_session_timeout 10 s; pool size from measurements; compression, keep-alive, ETag on public profile/facets/reference; Cache-Control s-maxage + stale-while-revalidate for public pages with purge/versioning on publish/unpublish/hide; never cache /me/* or admin (private, no-store); image variants (WebP/AVIF + fallback) via CDN, never originals; facet counts cached 60 s or materialised; India region (Mumbai) for DB, API, storage; CI perf check fails if p95 regresses > 20% from baseline.

## 18. QA strategy (each level must exist and pass before launch)
1 Static: TS strict, ESLint with security rules, Prettier, no `any` in services/policies. 2 Unit + fast-check property tests for money/GST/balances/FY. 3 Integration on Testcontainers. 4 Contract: frontend uses only fields in the spec; CI fails on drift; responses validated against zod output schemas in tests. 5 Migration tests on empty and realistic-volume DBs, down migrations, zero-downtime safety. 6 Concurrency: parallel invoice issue, parallel payments, double-click win, simultaneous connection requests both ways, duplicate application submit — exactly one correct result. 7 Failure: email provider down, storage down, DB restart mid-request, worker killed mid-job — no fake success, retries, no duplicates. 8 Playwright E2E for the 5 scenarios at 360/390/430/desktop in Chromium and WebKit, screenshots as CI artifacts. 9 axe accessibility smoke; fix serious/critical. 10 Security: npm audit/osv-scanner, gitleaks, ZAP baseline on staging, docs/SECURITY_REVIEW.md. 11 Load + 15-min target load + burst + 2-hour soak → CAPACITY.md. 12 Post-deploy smoke script. 13 Every bug fix gets a failing-first regression test.
Test data: factories create obviously synthetic data ("Test Creator 001", example.com) for tests/staging only; a guard refuses to run factories when NODE_ENV=production.

## 19. Environments, releases, alpha and beta
Local, staging (separate DB/buckets, Mailpit or sandboxed email), production; separate secrets. DB-backed feature flags with per-user/cohort targeting and admin toggle; kill switches for directory, connection requests, collab requests, brand enquiries, opportunities, uploads, outgoing email. Invite codes (single-use, hashed, expiring) + BETA cohort flag. Feedback endpoint + "Send feedback" button (already in the UI). Semver, CHANGELOG.md, git tags, version header + /healthz, one-command rollback. Severity S1–S4 in docs/QA_PROCESS.md. Alpha → closed beta (batches of 10, up to ~50) → public launch, exit criteria in docs/ALPHA_BETA_PLAN.md. Build the tooling; humans run the beta.

## 20. Zero-downtime database changes
Expand → migrate → contract. New columns nullable or defaulted; dual-write; batch backfill via worker; switch reads; drop later. Indexes CONCURRENTLY in their own migration. Migrations run as a separate step before the new version; the app refuses to start if the schema is behind.

## 21. Production operations
OpenTelemetry/Prometheus metrics (rate, latency percentiles, errors per route, pool usage, slow queries, job queue depth/age, outbox backlog, email failures, rate-limit hits); dashboards; alerts (API down, 5xx > 1% for 5 min, p95 above target 10 min, oldest job > 10 min, outbox failures, storage > 80%, backup failure, cert expiry < 14 days). 99.5% monthly availability, RPO ≤ 15 min, RTO ≤ 2 h, restore drill before beta. Secrets only in the host's secret manager; rotation documented. Maintenance mode (503 + Retry-After for writes, public reads up). SPF/DKIM/DMARC, bounce/complaint webhooks, unsubscribe for non-essential email. Cloudflare Turnstile on application, enquiry and report forms (server-verified). PII-redacted logs. Runbooks for API down, DB full/slow, job backlog, email outage, suspected data leak, bad deploy, restore. API versioning: /api/v1; breaking changes only in /api/v2.
