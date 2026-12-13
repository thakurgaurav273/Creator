import { sql } from 'kysely';
import type { Db } from '../db/pool';
import type { JobHandler } from './runner';

// BUILD_SPEC §10 "purge expired tokens, sessions, idempotency keys". Keeps a grace period so support can still see
// recent expired links and sessions. Dead-lettered jobs and the audit log are never purged here.

export function cleanupHandler(db: Db): JobHandler {
  return async (_payload, ctx) => {
    const r = await sql<{ tokens: number; sessions: number; keys: number; buckets: number; jobs: number }>`
      WITH t AS (DELETE FROM auth_tokens WHERE expires_at < now() - interval '7 days' RETURNING 1),
           s AS (DELETE FROM sessions WHERE expires_at < now() - interval '30 days'
                   OR revoked_at < now() - interval '30 days' RETURNING 1),
           k AS (DELETE FROM idempotency_keys WHERE expires_at < now() RETURNING 1),
           b AS (DELETE FROM rate_limit_buckets WHERE window_start < now() - interval '1 day' RETURNING 1),
           j AS (DELETE FROM jobs WHERE status = 'SUCCEEDED' AND finished_at < now() - interval '14 days' RETURNING 1)
      SELECT (SELECT count(*)::int FROM t) AS tokens, (SELECT count(*)::int FROM s) AS sessions,
             (SELECT count(*)::int FROM k) AS keys, (SELECT count(*)::int FROM b) AS buckets,
             (SELECT count(*)::int FROM j) AS jobs
    `.execute(db);
    ctx.logger.info({ purged: r.rows[0] }, 'cleanup done');
  };
}
