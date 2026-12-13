import { sql, type Transaction } from 'kysely';
import type { Database } from '../db/schema';
import { sha256 } from './crypto';
import { AppError } from './errors';

// Idempotency-Key (BUILD_SPEC §8): same key + same body → the stored response is replayed; same key + different
// body → 409 IDEMPOTENCY_KEY_REUSED. The key row is inserted in the same transaction as the write, so two
// concurrent requests with one key serialise on the primary key: the second waits, then replays.

const TTL_HOURS = 24;

/** Canonical JSON (sorted keys) so key order in the body does not change the hash. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  if (v && typeof v === 'object')
    return (
      '{' +
      Object.keys(v as Record<string, unknown>)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonicalJson((v as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(v ?? null);
}

export type Stored<T> = { status: number; body: T; replayed: boolean };

export async function withIdempotency<T>(
  trx: Transaction<Database>,
  scope: string,
  key: string,
  requestBody: unknown,
  run: () => Promise<{ status: number; body: T }>
): Promise<Stored<T>> {
  const hash = sha256(canonicalJson(requestBody));
  const inserted = await sql<{ key: string }>`
    INSERT INTO idempotency_keys (scope, key, request_hash, response_status, response_body, expires_at)
    VALUES (${scope}, ${key}, ${hash}, 0, '{}'::jsonb, now() + make_interval(hours => ${TTL_HOURS}))
    ON CONFLICT (scope, key) DO NOTHING
    RETURNING key
  `.execute(trx);
  if (!inserted.rows.length) {
    const prior = await trx
      .selectFrom('idempotency_keys')
      .select(['request_hash', 'response_status', 'response_body'])
      .where('scope', '=', scope)
      .where('key', '=', key)
      .executeTakeFirstOrThrow();
    if (!prior.request_hash.equals(hash)) throw new AppError('IDEMPOTENCY_KEY_REUSED');
    return { status: prior.response_status, body: prior.response_body as T, replayed: true };
  }
  const result = await run();
  await trx
    .updateTable('idempotency_keys')
    .set({ response_status: result.status, response_body: JSON.stringify(result.body) })
    .where('scope', '=', scope)
    .where('key', '=', key)
    .execute();
  return { ...result, replayed: false };
}
