# ERRORS.md — API error catalogue

Every error response has this shape (BUILD_SPEC §8):

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some fields need attention.", "fields": { "email": "Please enter a valid email address." }, "requestId": "…" } }
```

- `code` is stable and machine-readable. `message` is safe to show to the user.
- `fields` appears only on `VALIDATION_FAILED`: field path → the message the form shows next to that field.
- `details` carries extra machine-readable data for some codes, listed below.
- `requestId` matches the `X-Request-Id` response header. Quote it when reporting a problem.
- Responses never contain stack traces or internal details.
- A 429 always has a `Retry-After` header (seconds).

The source of truth is `ERROR_CATALOGUE` in `packages/contracts/src/errors.ts`. A unit test fails if this table and the catalogue differ. Each phase adds the codes it starts returning.

| Code | HTTP | When |
|---|---|---|
| `VALIDATION_FAILED` | 400 | The input failed validation. See `fields`. Also used for a password that is too common or contains the email, and a wrong current password. |
| `INVALID_JSON` | 400 | The body is not valid JSON, or its encoding or charset is not supported. |
| `TOKEN_INVALID` | 400 | A link token is unknown, or belongs to something else (wrong purpose, state changed). |
| `UNAUTHENTICATED` | 401 | No valid session for this endpoint. |
| `INVALID_CREDENTIALS` | 401 | Wrong email or password. The same answer whether or not the account exists. |
| `MFA_REQUIRED` | 401 | Staff session without the second factor yet. Call `/admin/auth/mfa/verify`. |
| `MFA_SETUP_REQUIRED` | 401 | Staff member has not set up an authenticator yet. Call `/admin/auth/mfa/setup`, then `/mfa/enroll`. |
| `INVALID_MFA_CODE` | 401 | The 6-digit code is wrong, expired or already used. |
| `FORBIDDEN` | 403 | Staff member's roles do not include the permission this endpoint needs. Creators never get 403 for another creator's data (they get 404). |
| `CSRF_FAILED` | 403 | A POST/PUT/PATCH/DELETE without the `X-CSRF-Token` header matching the `grovyn_csrf` cookie, or from an origin that is not allowed. |
| `STEP_UP_REQUIRED` | 403 | The action needs a recent "Confirm it's you" (`/admin/auth/step-up`, valid 5 minutes). |
| `ACCOUNT_SUSPENDED` | 403 | The account is suspended; its sessions are ended. |
| `NOT_FOUND` | 404 | No such route or resource. Another creator's private resource also returns this (never 403). |
| `FEATURE_OFF` | 404 | A feature behind a flag that is not on for this creator (e.g. opportunities). The UI shows the "coming soon" state. |
| `VERSION_CONFLICT` | 409 | The `version` sent is not the current one. `details.currentVersion` (or `details.current`) has the latest. |
| `IDEMPOTENCY_KEY_REUSED` | 409 | The same Idempotency-Key (or `submissionId`) was used before with a different body. |
| `APPLICATION_EXISTS` | 409 | This email already has an active application. |
| `ACCOUNT_EXISTS` | 409 | This email already has an account (apply → sign in instead; claim; staff invite). |
| `EMAIL_TAKEN` | 409 | The new email belongs to another account. |
| `SLUG_TAKEN` | 409 | The chosen profile link (slug) belongs to another creator. |
| `BRAND_EXISTS` | 409 | Creating or renaming a brand to a name the creator already uses (case-insensitive). `details.brandId` is the existing brand. |
| `DUPLICATE_ENQUIRY` | 409 | The same email sent a brand requirement for the same kind of creator in the last 24 hours (Q30). |
| `REQUEST_OPEN` | 409 | A privacy request of this kind (export, deletion, correction) is already in progress. `details.requestId` is the open one. |
| `TOKEN_EXPIRED` | 410 | The link has expired. |
| `TOKEN_USED` | 410 | The single-use link was already used, or a newer link replaced it. |
| `UPLOAD_EXPIRED` | 410 | The upload was confirmed after its presigned URL expired, or the file never arrived. Start a new upload. |
| `EXPORT_EXPIRED` | 410 | The data export file has passed its download date (or was removed). Request a new export. |
| `PAYLOAD_TOO_LARGE` | 413 | The body is larger than `BODY_LIMIT_KB` (default 100 KB). |
| `INVALID_TRANSITION` | 422 | The action is not allowed from the current state (state machines in `packages/contracts`). |
| `NOT_ALLOWED` | 422 | A network request (connection, collaboration request, save) that can't be sent: to yourself, across a block in either direction, within 30 days of a declined connection, or to a creator who turned that kind of request off. One message for every reason so a block is never revealed (ADR-016). |
| `PUBLISH_FIRST` | 422 | Sending a connection or collaboration request needs a published profile, so the other creator can see who is asking (ADR-016). |
| `EMAIL_NOT_CONFIRMED` | 422 | Approval needs the applicant's email to be confirmed first. |
| `RESUBMIT_COOLDOWN` | 422 | Applying again before the reapply date. `details.reapplyFrom` is the date (YYYY-MM-DD, Asia/Kolkata). |
| `REAPPLY_NOT_ALLOWED` | 422 | The last application was rejected without the option to reapply. |
| `CONSENT_VERSION_OUTDATED` | 422 | The form sent an old privacy notice version. `details.currentVersion` has the current one. |
| `PROFILE_INCOMPLETE` | 422 | Publishing before the required fields are filled. `details.missing` lists the checklist keys. |
| `BIO_LINK_LIMIT` | 422 | An 11th link in bio. |
| `FEATURE_LIMIT` | 422 | A 7th featured portfolio piece. |
| `MEDIA_NOT_READY` | 422 | Attaching an upload that is not READY (still processing, rejected or not yours). |
| `BRAND_IN_USE` | 422 | Deleting a brand that still has deals or collaborations. |
| `DEAL_CLOSED` | 422 | Logging a conversation, a follow-up or a stage change on a WON or LOST deal. |
| `LIVE_URL_REQUIRED` | 422 | Setting a deliverable to PUBLISHED without its live link (ADR-009.10). |
| `INVOICE_LOCKED` | 422 | Changing the amounts, lines, client or kind of an issued invoice, or deleting one (void it instead). Only the due date and notes change after issue (ADR-015). |
| `INVOICE_NOT_ISSUED` | 422 | Recording a payment or a reminder on a draft invoice. |
| `INVOICE_HAS_PAYMENTS` | 422 | Voiding an invoice that has payments. Delete the payments first. |
| `PAYMENT_EXCEEDS_BALANCE` | 422 | Amount + TDS is more than the invoice balance (checked under a row lock). `details.balancePaise` is the balance. |
| `APPLY_CLOSED` | 422 | Applying to an opportunity after its apply-by date (Asia/Kolkata). `details.applyBy` is the date. |
| `LAST_SUPER_ADMIN` | 422 | A role or status change would leave no active super admin. |
| `RATE_LIMITED` | 429 | Too many attempts. `Retry-After` header and `details.retryAfterSeconds`. |
| `INTERNAL_ERROR` | 500 | Unexpected failure. It is logged with the request ID. |
| `OUT_OF_SCOPE` | 501 | The feature is out of scope at launch: feed, messaging, AI, payment settlement, e-signatures, team accounts, official social integrations, Instagram automations. |
| `APPLICATIONS_PAUSED` | 503 | Staff have paused new creator applications. |
| `SERVICE_UNAVAILABLE` | 503 | Not ready to take requests (for example during maintenance). `GET /readyz` reports readiness with its own body, not this envelope. |
| `STORAGE_UNAVAILABLE` | 503 | Object storage is not configured or not reachable; uploads cannot start. |
| `MAINTENANCE` | 503 | Maintenance mode (the `writes` switch is off): changes are refused with Retry-After; reading still works. Try again shortly. |
| `FEATURE_PAUSED` | 503 | A kill switch is off (directory, connection or collaboration requests, brand enquiries, uploads). Try again later. |
