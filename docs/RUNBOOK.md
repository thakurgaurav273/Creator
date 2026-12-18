# RUNBOOK.md

Status: procedures written from the code. The restore drill has been rehearsed on the local stack only (2026-12-19); P10 still requires one on staging and this page must be corrected with what it finds.

## Is it healthy?

- `GET /healthz` — the process is up; returns the version.
- `GET /readyz` — the database answers.
- Console › Waiting room › health block: database round trip, last finished scheduled job, queue age, 24-hour email results. File storage and API errors show as UNKNOWN by design.
- Worker: the container healthcheck reads the age of `WORKER_HEARTBEAT_FILE`. A stale heartbeat means the worker stopped polling.

## Common problems

| Symptom | Likely cause | What to do |
|---|---|---|
| API will not start, names a variable | Invalid environment | Fix the variable named in the log (values are never logged). |
| API will not start, "pending migrations" | Deploy order | Run `migrate` and restart. |
| Emails not arriving | Provider or worker | Console › Emails: failed rows show the error; **Retry** re-queues the original message. Check the worker is running and `EMAIL_PROVIDER`/key. |
| Emails show SKIPPED | `EMAIL_PROVIDER=log` | Allowed only outside production. |
| Uploads answer 503 `STORAGE_UNAVAILABLE` | `S3_*` missing or wrong | Set bucket and both keys, or none. |
| Jobs stuck RUNNING | Worker killed mid-job | After `WORKER_LOCK_TIMEOUT_S` (600 s) the job is claimed again; jobs are idempotent. |
| Many 429 answers | Rate limits (working as designed) | Check the limiter is seeing real client IPs: `TRUST_PROXY_HOPS` must equal the number of proxies in front of the API. |
| Staff locked out | Lost authenticator | Another super admin can update the member in Console › Team; the last super admin cannot be removed. |

## Maintenance mode

Console › Settings › Rules and retention › feature flags: turn **writes** off (with a reason). Changes by creators and visitors then answer 503 with a "being updated" message and `Retry-After`; browsing keeps working and staff can still work. Turn it back on when done. While it is on, creators cannot sign in. Not yet tried on a running stack.

## Metrics and alerts

`GET /metrics` on the API port (inside the network only). Point Prometheus at it and load `infra/monitoring/alerts.yml`. Alerts not covered there come from the host or the managed services: backup failure, certificate expiry under 14 days, storage over 80%. Neither the metrics nor the rules have been run.

## Admission (waiting room)

Console › Waiting room sets how many creators may be active (defaults: 50 sessions, 20 per minute, 400 per hour) and can pause admission or release a batch. Every change needs a reason and is audited. These defaults are placeholders until `docs/CAPACITY.md` has measurements.

## Key rotation

1. Generate a key: `openssl rand -base64 32`.
2. Add it to `ENCRYPTION_KEYS` as `newid:base64` and set `ENCRYPTION_ACTIVE_KEY_ID=newid`; deploy.
3. Run `node dist/cli/rotate-keys.js` in the API container to re-encrypt existing data.
4. Remove the old key only after step 3 finished and nothing reports it in use.

`HASH_KEY` is different: it pseudonymises IPs and emails for rate limits and duplicate checks. Changing it resets those counters and duplicate matching; do it only after an incident.

## Backups and restore

- Daily logical backup plus point-in-time recovery from the managed Postgres (BUILD_SPEC §11).
- Object storage: enable bucket versioning on R2.
- Restore procedure (to be drilled in P10): restore the backup into a new database, run `migrate` against it, start a staging API against it, sign in as staff, and check Overview totals against the source before pointing production at it.
- Local rehearsal: `./scripts/restore-drill.sh` (after `pnpm test:e2e`). It backs up the local database, restores it into a new one, migrates it, compares all table row counts and the console Overview totals, then removes the copy. Passed on 2026-12-19. It does not cover point-in-time recovery, object storage or a managed Postgres.
- A restore brings back data erased after the backup. Re-apply the account deletions and privacy requests that completed since the backup (Console › Privacy requests, filter Closed).

## Incident basics

1. Pause admission (Waiting room) if load is the problem.
2. Look at the audit log (Console › Audit log) for what staff changed recently.
3. Every API response carries `X-Request-Id`; the same id is in the API log line and in error toasts, so a user report can be traced.
4. Take-downs and suspensions: Console › Creators (take down or suspend) and Trust and safety (cases and reports).
