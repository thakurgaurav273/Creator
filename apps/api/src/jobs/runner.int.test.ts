import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, silentLogger, type TestDatabase } from '../../test/db';
import type { Db } from '../db/pool';
import { enqueue, JobRunner, type JobHandler } from './runner';

let t: TestDatabase;
let db: Db;

const runner = (handlers: Record<string, JobHandler>, workerId = 'w1', lockTimeoutS = 600) =>
  new JobRunner({ db, handlers, workerId, logger: silentLogger, batchSize: 10, lockTimeoutS });
const job = (id: string) => db.selectFrom('jobs').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

beforeAll(async () => {
  t = await createTestDatabase();
  await t.migrateUp();
  db = t.runtimeDb();
});
afterAll(async () => t?.drop());
beforeEach(async () => {
  await db.deleteFrom('jobs').execute();
});

describe('job runner', () => {
  it('runs a queued job once and marks it SUCCEEDED', async () => {
    const seen: unknown[] = [];
    const id = (await enqueue(db, { type: 'test.echo', payload: { n: 1 } }))!;
    expect(await runner({ 'test.echo': async (p) => void seen.push(p) }).runOnce()).toBe(1);
    expect(seen).toEqual([{ n: 1 }]);
    const j = await job(id);
    expect(j.status).toBe('SUCCEEDED');
    expect(j.attempts).toBe(1);
    expect(j.finished_at).not.toBeNull();
    expect(j.locked_at).toBeNull();
    expect(await runner({ 'test.echo': async (p) => void seen.push(p) }).runOnce()).toBe(0);
  });

  it('does not run a job before its run_at', async () => {
    await enqueue(db, { type: 'test.echo', runAt: new Date(Date.now() + 60_000) });
    expect(await runner({ 'test.echo': async () => {} }).runOnce()).toBe(0);
  });

  it('retries a failed job later with backoff, then dead-letters it after max attempts', async () => {
    const id = (await enqueue(db, { type: 'test.fail', maxAttempts: 2 }))!;
    const r = runner({ 'test.fail': async () => Promise.reject(new Error('provider down')) });
    await r.runOnce();
    let j = await job(id);
    expect(j.status).toBe('QUEUED');
    expect(j.attempts).toBe(1);
    expect(j.last_error).toBe('provider down');
    expect(j.run_at.getTime()).toBeGreaterThan(Date.now() + 20_000);
    // Make it due now and fail it again: that was the last attempt.
    await db.updateTable('jobs').set({ run_at: new Date(Date.now() - 1000) }).where('id', '=', id).execute();
    await r.runOnce();
    j = await job(id);
    expect(j.status).toBe('DEAD');
    expect(j.attempts).toBe(2);
    expect(j.finished_at).not.toBeNull();
  });

  it('dead-letters a job whose type has no handler', async () => {
    const id = (await enqueue(db, { type: 'test.unknown' }))!;
    await runner({}).runOnce();
    const j = await job(id);
    expect(j.status).toBe('DEAD');
    expect(j.last_error).toBe('No handler for job type "test.unknown"');
  });

  it('two workers polling at once never run the same job twice', async () => {
    const ids = await Promise.all(Array.from({ length: 30 }, (_, i) => enqueue(db, { type: 'test.count', payload: { i } })));
    const runs: number[] = [];
    const handler: JobHandler = async (p) => {
      runs.push((p as { i: number }).i);
      await new Promise((r) => setTimeout(r, 2));
    };
    const a = runner({ 'test.count': handler }, 'wa');
    const b = runner({ 'test.count': handler }, 'wb');
    const drain = async (r: JobRunner) => {
      while ((await r.runOnce()) > 0);
    };
    await Promise.all([drain(a), drain(b)]);
    expect(runs.sort((x, y) => x - y)).toEqual(Array.from({ length: 30 }, (_, i) => i));
    const done = await db.selectFrom('jobs').select('status').where('id', 'in', ids as string[]).execute();
    expect(done.every((d) => d.status === 'SUCCEEDED')).toBe(true);
  });

  it('claims again a RUNNING job whose worker died (lock older than the timeout)', async () => {
    const id = (await enqueue(db, { type: 'test.echo' }))!;
    await sql`UPDATE jobs SET status = 'RUNNING', locked_by = 'dead-worker', attempts = 1,
              locked_at = now() - interval '2 hours' WHERE id = ${id}`.execute(db);
    expect(await runner({ 'test.echo': async () => {} }, 'w2', 3600).runOnce()).toBe(1);
    const j = await job(id);
    expect(j.status).toBe('SUCCEEDED');
    expect(j.attempts).toBe(2);
    expect(j.locked_by).toBeNull();
  });

  it('leaves a RUNNING job alone while its lock is fresh', async () => {
    const id = (await enqueue(db, { type: 'test.echo' }))!;
    await sql`UPDATE jobs SET status = 'RUNNING', locked_by = 'busy-worker', attempts = 1, locked_at = now() WHERE id = ${id}`.execute(db);
    expect(await runner({ 'test.echo': async () => {} }, 'w2', 3600).runOnce()).toBe(0);
  });

  it('a worker whose lock was taken over cannot overwrite the new owner', async () => {
    const id = (await enqueue(db, { type: 'test.slow' }))!;
    const slow = runner(
      {
        'test.slow': async () => {
          // Another worker reclaims the job while this one is still busy.
          await sql`UPDATE jobs SET locked_by = 'w-new' WHERE id = ${id}`.execute(db);
        },
      },
      'w-old'
    );
    await slow.runOnce();
    const j = await job(id);
    expect(j.status).toBe('RUNNING');
    expect(j.locked_by).toBe('w-new');
  });

  it('dedupe key: a second queued job with the same key is not created until the first finishes', async () => {
    const first = await enqueue(db, { type: 'test.echo', dedupeKey: 'invoice:1:due' });
    const dup = await enqueue(db, { type: 'test.echo', dedupeKey: 'invoice:1:due' });
    expect(first).not.toBeNull();
    expect(dup).toBeNull();
    await runner({ 'test.echo': async () => {} }).runOnce();
    expect(await enqueue(db, { type: 'test.echo', dedupeKey: 'invoice:1:due' })).not.toBeNull();
  });

  it('stop() during a batch puts the jobs it has not started back without counting an attempt', async () => {
    const ids = await Promise.all([1, 2, 3].map((i) => enqueue(db, { type: 'test.stop', payload: { i } })));
    const ran: number[] = [];
    const r: JobRunner = runner({
      'test.stop': async (p) => {
        ran.push((p as { i: number }).i);
        void r.stop();
      },
    });
    await r.runOnce();
    expect(ran).toHaveLength(1);
    const rows = await db.selectFrom('jobs').select(['status', 'attempts']).where('id', 'in', ids as string[]).execute();
    expect(rows.filter((x) => x.status === 'SUCCEEDED')).toHaveLength(1);
    expect(rows.filter((x) => x.status === 'QUEUED' && x.attempts === 0)).toHaveLength(2);
  });
});
