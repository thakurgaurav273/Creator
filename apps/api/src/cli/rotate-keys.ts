import { sql } from 'kysely';
import { adminCliEnvSchema, ConfigError, loadConfig } from '../config';
import { keyRingOf } from '../deps';
import { createDb, createPool, type Db } from '../db/pool';
import { decrypt, encrypt, keyIdOf, type KeyRing } from '../lib/crypto';
import { createLogger } from '../lib/logger';

// Re-encrypts every encrypted value whose key id is not ENCRYPTION_ACTIVE_KEY_ID (BUILD_SPEC §9 "CLI to
// re-encrypt"). Rotation: add the new key to ENCRYPTION_KEYS, make it active, deploy, run this, then remove the
// old key. Safe to run again; each batch is its own transaction.

const BATCH = 500;

interface Column {
  table: string;
  id: string;
  column: string;
  /** Extra filter, e.g. only queued email jobs. */
  where?: string;
  /** The ciphertext sits inside a JSON payload under this key. */
  jsonKey?: string;
}

export const ENCRYPTED_COLUMNS: Column[] = [
  { table: 'applications', id: 'id', column: 'phone_encrypted' },
  { table: 'creators', id: 'id', column: 'phone_encrypted' },
  { table: 'staff_members', id: 'user_id', column: 'totp_secret_encrypted' },
  { table: 'staff_members', id: 'user_id', column: 'totp_pending_secret_encrypted' },
  { table: 'brand_enquiries', id: 'id', column: 'phone_encrypted' },
  { table: 'setup_call_requests', id: 'id', column: 'phone_encrypted' },
  { table: 'creators', id: 'id', column: 'pan_encrypted' },
  { table: 'creators', id: 'id', column: 'gstin_encrypted' },
  { table: 'creator_payment_details', id: 'creator_id', column: 'account_number_encrypted' },
  { table: 'jobs', id: 'id', column: 'payload', jsonKey: 'data', where: "type = 'email.send' AND status IN ('QUEUED', 'RUNNING')" },
];

export async function rotateKeys(db: Db, ring: KeyRing): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const c of ENCRYPTED_COLUMNS) {
    const label = `${c.table}.${c.column}${c.jsonKey ? '.' + c.jsonKey : ''}`;
    counts[label] = 0;
    const value = c.jsonKey ? sql.raw(`${c.column} ->> '${c.jsonKey}'`) : sql.ref(c.column);
    for (;;) {
      const n = await db.transaction().execute(async (trx) => {
        const rows = await sql<{ id: string; v: string }>`
          SELECT ${sql.ref(c.id)}::text AS id, ${value} AS v FROM ${sql.table(c.table)}
          WHERE ${value} IS NOT NULL AND split_part(${value}, '.', 2) <> ${ring.activeId}
          ${c.where ? sql.raw(`AND ${c.where}`) : sql``}
          LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
        `.execute(trx);
        for (const r of rows.rows) {
          if (keyIdOf(r.v) === ring.activeId) continue;
          const fresh = encrypt(ring, decrypt(ring, r.v));
          if (c.jsonKey)
            await sql`UPDATE ${sql.table(c.table)} SET ${sql.ref(c.column)} = jsonb_set(${sql.ref(c.column)}, ${`{${c.jsonKey}}`}::text[], to_jsonb(${fresh}::text))
                      WHERE ${sql.ref(c.id)}::text = ${r.id}`.execute(trx);
          else await sql`UPDATE ${sql.table(c.table)} SET ${sql.ref(c.column)} = ${fresh} WHERE ${sql.ref(c.id)}::text = ${r.id}`.execute(trx);
        }
        return rows.rows.length;
      });
      counts[label] = (counts[label] ?? 0) + n;
      if (n < BATCH) break;
    }
  }
  return counts;
}

async function main(): Promise<number> {
  let config;
  try {
    config = loadConfig(adminCliEnvSchema);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }
  const logger = createLogger({ level: config.LOG_LEVEL, service: 'rotate-keys', version: config.APP_VERSION });
  const db = createDb(
    createPool({
      connectionString: (config.DATABASE_MIGRATOR_URL ?? config.DATABASE_URL) as string,
      max: 2,
      statementTimeoutMs: 60_000,
      applicationName: 'grovyn-rotate-keys',
    })
  );
  try {
    const counts = await rotateKeys(db, keyRingOf(config));
    logger.info({ activeKey: config.ENCRYPTION_ACTIVE_KEY_ID, reEncrypted: counts }, 'key rotation done');
    return 0;
  } finally {
    await db.destroy();
  }
}

if (process.argv[1] && /rotate-keys\.(ts|js)$/.test(process.argv[1]))
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    }
  );
