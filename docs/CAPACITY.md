# CAPACITY.md

Status: **no measurements yet.** The load script exists; the numbers below are blank on purpose. The compose stack could not be rebuilt when this was written (Docker's storage failed), so nothing was run. Do not read any default in the console as measured.

## How to measure

Run against a stack on a known machine (local compose, then staging), never production.

```bash
node tests/load/run.mjs                              # 20 s per scenario, 20 connections
LOAD_DURATION=900 LOAD_CONNECTIONS=50 node tests/load/run.mjs directory   # a 15-minute run
```

Scenarios: `directory` (public search with English, Devanagari and Hinglish terms), `profile` (a public profile; `LOAD_SLUG` or the first directory result), `login` (wrong passwords, so it needs no accounts; read latency, the 429 limit is by design), `today` (needs `LOAD_COOKIE` set to a creator session cookie). Output goes to the console and `.e2e/load-results.json`.

The target from BUILD_SPEC §17 is the benchmark to compare against; add the figures here when the file is open at P10.

## Results

| Date | Where (machine / plan) | Scenario | Connections | Duration | req/s | p50 ms | p95 ms | p99 ms | Error % |
|---|---|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | — | — | — |

## What to tune from the results

- Admission defaults (50 sessions, 20/min, 400/hour) — set so the busiest scenario stays inside the §17 latency target.
- `DB_POOL_MAX` (10 per process) and `DB_STATEMENT_TIMEOUT_MS` (5000).
- Rate limits, if real users behind one NAT hit them.
- Also still to run in P10: a burst test and a 2-hour soak.
