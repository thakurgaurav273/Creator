# CAPACITY.md

Status: **local baseline measured (2026-12-19). Not measured on staging or production hardware.** Do not read any default in the console as a capacity figure.

## How to measure

Run against a stack on a known machine (local compose, then staging), never production.

```bash
node tests/load/run.mjs                              # 20 s per scenario, 20 connections
LOAD_DURATION=900 LOAD_CONNECTIONS=50 node tests/load/run.mjs directory   # a 15-minute run
```

Scenarios: `directory` (public search with English, Devanagari and Hinglish terms), `profile` (a public profile; `LOAD_SLUG` or the first directory result), `login` (wrong passwords, so it needs no accounts; read latency, the 429 limit is by design), `today` (needs `LOAD_COOKIE` set to a creator session cookie). Output goes to the console and `.e2e/load-results.json`.

The target from BUILD_SPEC §17 is the benchmark to compare against; add the figures here when the file is open at P10.

## Results

Machine: Apple M4, 16 GB; Docker given 10 CPUs and 8 GB. The load script ran on the same machine as the stack. The database held 106 creators, all test data.

| Date | Where | Scenario | Connections | Duration | req/s | p50 ms | p95 ms | p99 ms | Error % |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-19 | local compose | directory search | 20 | 20 s | 716.7 | 27.2 | 38.7 | 46.4 | 0 |
| 2026-12-19 | local compose | profile view | 20 | 20 s | 1528.5 | 12.8 | 16.4 | 19.9 | 0 |
| 2026-12-19 | local compose | today | 20 | 20 s | 636 | 30.7 | 38.2 | 45.7 | 0 |
| 2026-12-19 | local compose | directory search | 100 | 20 s | 702.3 | 142 | 160.6 | 171.3 | 0 |
| 2026-12-19 | local compose | profile view | 100 | 20 s | 1402.4 | 70.6 | 79.2 | 89.1 | 0 |
| 2026-12-19 | local compose | today | 100 | 20 s | 616.2 | 161 | 180.9 | 196.2 | 0 |
| 2026-12-19 | local compose | login (wrong password) | 20 | 20 s | 2559.4 | 7.4 | 11.3 | 14.5 | 100 (401/429, by design) |

The BUILD_SPEC §17 latency targets (profile ≤150 ms, directory ≤250 ms, Today ≤200 ms at p95, error rate under 0.1%) were met at 100 connections, at request rates far above the assumed 30 req/s peak. Today at 100 connections (180.9 ms) is the closest to its limit.

The login row mostly measures the rate limiter: only 28 attempts reached the password check.

**Found and fixed:** the web container's nginx opened a new connection to the API for every request and ran out of local ports, so most profile requests returned 502 under load. `infra/static/nginx.conf.template` now reuses connections.

Not yet done: a 2-hour soak, write endpoints, a realistic data volume, and any run on staging.

## What to tune from the results

- Admission defaults (50 sessions, 20/min, 400/hour) — set so the busiest scenario stays inside the §17 latency target.
- `DB_POOL_MAX` (10 per process) and `DB_STATEMENT_TIMEOUT_MS` (5000).
- Rate limits, if real users behind one NAT hit them.
- Also still to run in P10: a burst test and a 2-hour soak.
