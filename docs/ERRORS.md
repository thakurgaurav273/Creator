# ERRORS.md — API error catalogue

Every error response has this shape (BUILD_SPEC §8):

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some fields need attention.", "fields": { "email": "Enter a valid email" }, "requestId": "…" } }
```

- `code` is stable and machine-readable. `message` is safe to show to the user.
- `fields` appears only on `VALIDATION_FAILED`: field path → message.
- `requestId` matches the `X-Request-Id` response header. Quote it when reporting a problem.
- Responses never contain stack traces or internal details.

The source of truth is `ERROR_CATALOGUE` in `packages/contracts/src/errors.ts`. A unit test fails if this table and the catalogue differ. Each phase adds the codes it starts returning.

| Code | HTTP | When |
|---|---|---|
| `VALIDATION_FAILED` | 400 | The input failed validation. See `fields`. |
| `INVALID_JSON` | 400 | The body is not valid JSON, or its encoding or charset is not supported. |
| `NOT_FOUND` | 404 | No such route or resource. Another creator's private resource also returns this (never 403). |
| `PAYLOAD_TOO_LARGE` | 413 | The body is larger than `BODY_LIMIT_KB` (default 100 KB). |
| `INTERNAL_ERROR` | 500 | Unexpected failure. It is logged with the request ID. |
| `OUT_OF_SCOPE` | 501 | The feature is out of scope at launch: feed, messaging, AI, payment settlement, e-signatures, team accounts, official social integrations, Instagram automations. |
| `SERVICE_UNAVAILABLE` | 503 | Not ready to take requests (for example during maintenance). `GET /readyz` reports readiness with its own body, not this envelope. |
