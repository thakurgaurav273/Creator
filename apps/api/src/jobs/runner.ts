import { sql } from 'kysely';
import type { Db } from '../db/pool';
import type { Logger } from '../lib/logger';

// Postgres job queue (BUILD_SPEC §10). Jobs are claimed with FOR UPDATE SKIP LOCKED, so several workers never
// run the same job. Failures retry with exponential backoff and are dead-lettered after max_attempts. A job
// whose worker died (lock older than the lock timeout) is claimed again. Handlers must be idempotent.

export interface JobContext {
  jobId: string;
  attempt: number;
  logger: Logger;
}
export type JobHandler = (payload: unknown, ctx: JobContext) => Promise<void>;

/**
 * Thrown by a handler that cannot run yet for a reason that is not a failure (e.g. outgoing email is paused by its
 * kill switch). The job goes back to the queue for `seconds` and the attempt is not counted.
 */
export class JobDeferred extends Error {
  constructor(
    readonly seconds: number,
    reason: string
  ) {
    super(reason);
    this.name = 'JobDeferred';
  }
}

const BASE_DELAY_S = 30;
const MAX_DELAY_S = 6 * 60 * 60;

/** Seconds to wait before retry number `attempt` (1-based): 30 s, 60 s, 120 s … capped at 6 h, ±20 % jitter. */
export function backoffSeconds(attempt: number, random: () => number = Math.random): number {
  const exp = Math.min(BASE_DELAY_S * 2 ** Math.max(0, attempt - 1), MAX_DELAY_S);
  return Math.round(exp * (0.8 + 0.4 * random()));
}

export interface EnqueueInput {
  type: string;
  payload?: unknown;
  runAt?: Date;
  maxAttempts?: number;
  /** At most one queued or running job per (type, dedupeKey); a duplicate enqueue returns null. */
  dedupeKey?: string;
}

/** Enqueue a job. Pass a transaction to enqueue atomically with the write that caused it. */
export async function enqueue(db: Db, j: EnqueueInput): Promise<string | null> {
  // The ON CONFLICT predicate is written out literally: Postgres matches it against the partial unique index
  // jobs_dedupe_idx, and bind parameters would prevent that match.
  const r = await sql<{ id: string }>`
    INSERT INTO jobs (type, payload, run_at, max_attempts, dedupe_key)
    VALUES (${j.type}, ${JSON.stringify(j.payload ?? {})}::jsonb, coalesce(${j.runAt ?? null}::timestamptz, now()),
            ${j.maxAttempts ?? 8}, ${j.dedupeKey ?? null})
    ON CONFLICT (type, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('QUEUED', 'RUNNING') DO NOTHING
    RETURNING id
  `.execute(db);
  return r.rows[0]?.id ?? null;
}

interface ClaimedJob {
  id: string;
  type: string;
  payload: unknown;
  attempts: number;
  max_attempts: number;
}

export interface RunnerOptions {
  db: Db;
  handlers: Readonly<Record<string, JobHandler>>;
  workerId: string;
  logger: Logger;
  batchSize: number;
  lockTimeoutS: number;
  /** Called after every poll, so a healthcheck can tell the loop is alive. */
  onPoll?: () => void;
  /** Runs before every poll (e.g. queue the next run of recurring jobs). Errors are logged, not thrown. */
  beforePoll?: () => Promise<void>;
}

export class JobRunner {
  private stopping = false;
  private current: Promise<unknown> = Promise.resolve();
  private wake: (() => void) | null = null;

  constructor(private readonly o: RunnerOptions) {}

  /** Claims up to batchSize ready jobs and runs them one after another. Returns how many were claimed. */
  async runOnce(): Promise<number> {
    const { db, workerId, batchSize, lockTimeoutS } = this.o;
    const claimed = await sql<ClaimedJob>`
      UPDATE jobs SET status = 'RUNNING', locked_at = now(), locked_by = ${workerId}, attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM jobs
        WHERE (status = 'QUEUED' AND run_at <= now())
           OR (status = 'RUNNING' AND locked_at < now() - make_interval(secs => ${lockTimeoutS}))
        ORDER BY run_at
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, type, payload, attempts, max_attempts
    `.execute(db);
    for (const job of claimed.rows) {
      if (this.stopping) {
        await this.release(job);
        continue;
      }
      await this.run(job);
    }
    return claimed.rows.length;
  }

  private async run(job: ClaimedJob): Promise<void> {
    const { db, workerId, handlers } = this.o;
    const logger = this.o.logger.child({ jobId: job.id, jobType: job.type, attempt: job.attempts });
    const handler = Object.hasOwn(handlers, job.type) ? handlers[job.type] : undefined;
    if (!handler) {
      logger.error('no handler for job type; dead-lettered');
      await this.finish(job, 'DEAD', `No handler for job type "${job.type}"`);
      return;
    }
    try {
      await handler(job.payload, { jobId: job.id, attempt: job.attempts, logger });
      await db
        .updateTable('jobs')
        .set({ status: 'SUCCEEDED', finished_at: new Date(), locked_at: null, locked_by: null, last_error: null })
        .where('id', '=', job.id)
        .where('locked_by', '=', workerId)
        .where('status', '=', 'RUNNING')
        .execute();
      logger.info('job succeeded');
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
      if (err instanceof JobDeferred) {
        logger.info({ deferSeconds: err.seconds, reason: message }, 'job deferred');
        await sql`
          UPDATE jobs SET status = 'QUEUED', locked_at = NULL, locked_by = NULL, attempts = attempts - 1,
                 last_error = ${message}, run_at = now() + make_interval(secs => ${err.seconds})
          WHERE id = ${job.id} AND locked_by = ${workerId} AND status = 'RUNNING'
        `.execute(db);
        return;
      }
      if (job.attempts >= job.max_attempts) {
        logger.error({ err }, 'job failed on its last attempt; dead-lettered');
        await this.finish(job, 'DEAD', message);
      } else {
        const delay = backoffSeconds(job.attempts);
        logger.warn({ err, retryInSeconds: delay }, 'job failed; will retry');
        await sql`
          UPDATE jobs SET status = 'QUEUED', locked_at = NULL, locked_by = NULL, last_error = ${message},
                 run_at = now() + make_interval(secs => ${delay})
          WHERE id = ${job.id} AND locked_by = ${workerId} AND status = 'RUNNING'
        `.execute(db);
      }
    }
  }

  private async finish(job: ClaimedJob, status: 'DEAD', error: string): Promise<void> {
    await this.o.db
      .updateTable('jobs')
      .set({ status, finished_at: new Date(), locked_at: null, locked_by: null, last_error: error })
      .where('id', '=', job.id)
      .where('locked_by', '=', this.o.workerId)
      .where('status', '=', 'RUNNING')
      .execute();
  }

  /** Puts a claimed but not started job back (shutdown), without counting the attempt. */
  private async release(job: ClaimedJob): Promise<void> {
    await sql`
      UPDATE jobs SET status = 'QUEUED', locked_at = NULL, locked_by = NULL, attempts = attempts - 1
      WHERE id = ${job.id} AND locked_by = ${this.o.workerId} AND status = 'RUNNING'
    `.execute(this.o.db);
  }

  /** Polls until stop() is called. Errors claiming jobs (e.g. database restart) are logged and retried. */
  async start(pollMs: number): Promise<void> {
    while (!this.stopping) {
      let n = 0;
      if (this.o.beforePoll)
        await this.o.beforePoll().catch((err: unknown) => this.o.logger.error({ err }, 'before-poll hook failed'));
      const tick = this.runOnce().then(
        (c) => (n = c),
        (err: unknown) => this.o.logger.error({ err }, 'job poll failed')
      );
      this.current = tick;
      await tick;
      this.o.onPoll?.();
      if (this.stopping) break;
      if (n === 0)
        await new Promise<void>((r) => {
          const t = setTimeout(r, pollMs);
          this.wake = () => {
            clearTimeout(t);
            r();
          };
        });
      this.wake = null;
    }
  }

  /** Stops claiming new jobs and waits for the running batch to finish. */
  async stop(): Promise<void> {
    this.stopping = true;
    this.wake?.();
    await this.current;
  }
}
