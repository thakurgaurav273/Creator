import { sql, type Kysely, type Transaction } from 'kysely';
import type { AuthTokensTable, Database, TokenPurpose } from '../db/schema';
import { randomToken, sha256 } from './crypto';
import { AppError } from './errors';

// One-time links (BUILD_SPEC §6 auth_tokens, §10 "unit-test 72h / 30m / 24h"). Only the SHA-256 is stored;
// the raw token goes into the email and nowhere else.

export const TOKEN_TTL_MINUTES: Record<TokenPurpose, number> = {
  CLAIM: 72 * 60,
  PASSWORD_RESET: 30,
  STAFF_INVITE: 24 * 60,
  EMAIL_CHANGE: 24 * 60,
  APPLICATION_CONFIRM: 24 * 60,
  APPLICATION_STATUS: 24 * 60,
};

/** APPLICATION_STATUS links can be opened again until they expire (status page reloads); all others are single use. */
const REUSABLE: ReadonlySet<TokenPurpose> = new Set(['APPLICATION_STATUS']);

type Db = Kysely<Database> | Transaction<Database>;

export interface IssueInput {
  purpose: TokenPurpose;
  email: string;
  userId?: string | null;
  applicationId?: string | null;
  payload?: Record<string, string>;
  /** Overrides the standard lifetime, e.g. a claim link that must end with its onboarding slot. */
  expiresAt?: Date;
  /** Marks earlier unused tokens of the same purpose for the same user/application as used. Default true. */
  supersede?: boolean;
}

export async function issueToken(db: Db, i: IssueInput, now: Date = new Date()): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = i.expiresAt ?? new Date(now.getTime() + TOKEN_TTL_MINUTES[i.purpose] * 60_000);
  if (i.supersede !== false) {
    let q = db.updateTable('auth_tokens').set({ used_at: now }).where('purpose', '=', i.purpose).where('used_at', 'is', null);
    if (i.applicationId) q = q.where('application_id', '=', i.applicationId);
    else if (i.userId) q = q.where('user_id', '=', i.userId);
    else q = q.where('email', '=', i.email);
    await q.execute();
  }
  await db
    .insertInto('auth_tokens')
    .values({
      purpose: i.purpose,
      token_hash: sha256(token),
      email: i.email,
      user_id: i.userId ?? null,
      application_id: i.applicationId ?? null,
      payload: JSON.stringify(i.payload ?? {}),
      expires_at: expiresAt,
    })
    .execute();
  return { token, expiresAt };
}

export type TokenRow = Pick<AuthTokensTable, 'purpose' | 'email' | 'user_id' | 'application_id' | 'expires_at'> & {
  id: string;
  payload: Record<string, string>;
};

/**
 * Validates a token for `purpose` and, unless it is reusable, marks it used. Locks the row so two concurrent
 * uses of one link cannot both succeed. Unknown → 400 TOKEN_INVALID, used → 410 TOKEN_USED, expired → 410
 * TOKEN_EXPIRED. A token of another purpose is TOKEN_INVALID.
 */
export async function consumeToken(trx: Transaction<Database>, purpose: TokenPurpose, token: string): Promise<TokenRow> {
  const row = await trx
    .selectFrom('auth_tokens')
    .select(['id', 'purpose', 'email', 'user_id', 'application_id', 'payload', 'expires_at', 'used_at'])
    .where('token_hash', '=', sha256(token))
    .forUpdate()
    .executeTakeFirst();
  if (!row || row.purpose !== purpose) throw new AppError('TOKEN_INVALID');
  if (row.used_at) throw new AppError('TOKEN_USED');
  if (row.expires_at.getTime() <= Date.now()) throw new AppError('TOKEN_EXPIRED');
  if (!REUSABLE.has(purpose)) await sql`UPDATE auth_tokens SET used_at = now() WHERE id = ${row.id}`.execute(trx);
  return { ...row, payload: (row.payload ?? {}) as Record<string, string> };
}
