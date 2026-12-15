# ASVS.md — OWASP ASVS Level 1 checklist

Status: first pass written from the code at P9. "Evidence" names where the control lives or is tested. "Open" means not yet confirmed; none of these are claimed done. Items marked P10 need the staging environment (ZAP baseline scan, TLS, headers as served).

| Area | Requirement | Status | Evidence / note |
|---|---|---|---|
| V1 Architecture | Trust boundaries and least privilege | Done | Runtime DB role is DML only; migrations run as a separate role; the admin API is a separate origin with its own session. |
| V2 Authentication | Passwords hashed with a memory-hard function | Done | Argon2 (`modules/auth/passwords.ts`). |
| V2 | Minimum length and common-password check | Done | `passwordSchema` min 10; common-password list in `DATA_DIR`. |
| V2 | Rate limit and lock out guessing | Done | 30 attempts per IP and 5 failures per account (also counted for unknown emails) in 15 minutes; pseudonymised keys (`lib/rate-limit.ts`). |
| V2 | Staff second factor | Done | TOTP required for every staff session; step-up (password + fresh code) for sensitive actions. |
| V2 | Single-use, expiring tokens for email links | Done | Opaque random tokens stored as SHA-256 (`lib/tokens.ts`). |
| V3 Sessions | Opaque, server-side, revocable | Done | 32-byte token in an httpOnly cookie, stored hashed; idle and absolute timeouts; staff can revoke sessions. |
| V3 | Cookie flags | Done | httpOnly, SameSite (Lax creator, Strict staff), Secure enforced in production. |
| V3 | New session on login | Done | Tested in `auth.int.test.ts`. |
| V4 Access control | Server-side checks on every route | Done | Per-route permission keys on admin routes; per-owner scoping on `/me` resources; IDOR tests (BUILD_SPEC §12; not re-audited at P9). |
| V4 | CSRF protection | Done | Double-submit token plus Origin check on writes (`http/csrf.ts`). |
| V5 Validation | Schema validation of all input | Done | zod on every body, query and path parameter; body size limit (`BODY_LIMIT_KB`). |
| V5 | Injection | Done | Parameterised queries through Kysely; no string-built SQL. |
| V5 | Output encoding | Done | React escapes by default; the console's email preview is in a sandboxed iframe. The server-rendered public profile page escapes every interpolated value (`esc`) and writes JSON blocks with `<`, `>`, `&` escaped (`scriptJson`); profile links are limited to http(s) by the contract schemas. |
| V7 Errors and logging | No secrets or stack traces to clients | Done | Typed error codes (`docs/ERRORS.md`); request ids. |
| V7 | Sensitive data kept out of logs | Done | Redaction paths in `lib/logger.ts` (tested). |
| V7 | Audit of security-relevant actions | Done | Audit log for staff decisions, settings, exports, team and privacy actions. |
| V8 Data protection | Sensitive fields encrypted at rest | Done | Envelope keys with rotation (`ENCRYPTION_KEYS`, `rotate-keys`). |
| V8 | Data export and deletion | Done | Privacy export and deletion with grace period (scenario 5). |
| V9 Communication | HTTPS, HSTS | P10 | HSTS header is set; TLS is terminated by the host. Confirm as served on staging. |
| V10 Malicious code | Dependency audit | Done | `pnpm audit --prod`: no known vulnerabilities. `pnpm audit` (all): 4 moderate in `glob`/`minimatch` under `testcontainers` (test-only, not shipped); accepted until testcontainers updates. |
| V12 Files | Upload validation | Done | Presigned uploads to a private bucket; images re-encoded to variants and served through the API; objects never public. |
| V13 API | Content types, idempotency, rate limits | Partly | JSON bodies; `Idempotency-Key` where the API takes one; limits exist for login, applications, connections and others (`lib/rate-limit.ts`), not for every route. |
| V14 Configuration | Secure defaults, no secrets in code | Partly | Local compose keys are public defaults labelled local-only; production refuses insecure settings. A gitleaks scan is in CI (`.github/workflows/ci.yml`); the compose keys may need an allowlist (`.gitleaks.toml`) the first time it runs. |
| — | ZAP baseline scan | P10 | Run against staging. |
| — | Accessibility (axe) smoke | Open | Not run yet. |

Open items to close before the gate:  wire gitleaks into CI, run axe on the main screens, ZAP on staging.
