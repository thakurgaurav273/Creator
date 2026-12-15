import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Db } from '../../db/pool';

// Bounce, complaint and unsubscribe handling (BUILD_SPEC §21; ADR-022). Provider events arrive signed (Resend uses
// Svix); a hard bounce or complaint suppresses all email to the address, an unsubscribe only non-essential email.
// Suppression is keyed by the pseudonymised address hash that email_log already holds.

/** Templates that are not needed to use the product: these carry an unsubscribe link and honour it. */
export const NON_ESSENTIAL_TEMPLATES: ReadonlySet<string> = new Set(['notification', 'invoice_reminder']);

const TOLERANCE_S = 300;

/** Svix signature check: HMAC-SHA256 over `${id}.${timestamp}.${body}` with the base64 key after `whsec_`. */
export function verifySvix(
  secret: string,
  h: { id: string | undefined; timestamp: string | undefined; signature: string | undefined },
  raw: Buffer,
  nowMs: number = Date.now()
): boolean {
  if (!h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > TOLERANCE_S) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${h.id}.${h.timestamp}.`).update(raw).digest();
  return h.signature.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) return false;
    const got = Buffer.from(sig, 'base64');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

const EVENT_STATUS = { 'email.bounced': 'BOUNCED', 'email.complained': 'COMPLAINED' } as const;
type EventType = keyof typeof EVENT_STATUS;

/**
 * Applies one provider event. Returns what happened so the webhook can answer; only bounces and complaints change
 * anything, every other event type (sent, delivered, delayed, opened…) is acknowledged and ignored.
 */
export async function applyProviderEvent(
  db: Db,
  evt: { type?: unknown; data?: { email_id?: unknown } }
): Promise<'applied' | 'ignored' | 'unknown_email'> {
  if (typeof evt.type !== 'string' || !(evt.type in EVENT_STATUS)) return 'ignored';
  const status = EVENT_STATUS[evt.type as EventType];
  const emailId = evt.data?.email_id;
  if (typeof emailId !== 'string' || emailId.length === 0 || emailId.length > 200) return 'ignored';
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .updateTable('email_log')
      .set({ status, last_error: status === 'BOUNCED' ? 'The provider reported a permanent bounce.' : 'The recipient reported this as spam.' })
      .where('provider', '=', 'resend')
      .where('provider_message_id', '=', emailId)
      .returning(['id', 'to_hash'])
      .executeTakeFirst();
    if (!row) return 'unknown_email' as const;
    await trx
      .insertInto('email_suppressions')
      .values({ to_hash: row.to_hash, scope: 'ALL', reason: status, source_email_log_id: row.id })
      .onConflict((oc) => oc.columns(['to_hash', 'scope']).doNothing())
      .execute();
    return 'applied' as const;
  });
}

/** Why an email to this address must not be sent now, or null. Template decides whether NON_ESSENTIAL applies. */
export async function suppressionFor(db: Db, toHash: Buffer, template: string): Promise<string | null> {
  const scopes: ('ALL' | 'NON_ESSENTIAL')[] = NON_ESSENTIAL_TEMPLATES.has(template) ? ['ALL', 'NON_ESSENTIAL'] : ['ALL'];
  const row = await db
    .selectFrom('email_suppressions')
    .select('reason')
    .where('to_hash', '=', toHash)
    .where('scope', 'in', scopes)
    .executeTakeFirst();
  return row ? row.reason : null;
}

// ---- unsubscribe links ----------------------------------------------------------------------------------------------

const HEX = /^[0-9a-f]{64}$/;
const SIG = /^[A-Za-z0-9_-]{43}$/;
const sign = (hashKey: string, hex: string) =>
  createHmac('sha256', Buffer.from(hashKey, 'base64')).update(`unsubscribe:${hex}`).digest('base64url');

/** `${appOrigin}/api/v1/public/unsubscribe?h=…&s=…`; the signature stops anyone unsubscribing other addresses. */
export const unsubscribeUrl = (appOrigin: string, hashKey: string, toHash: Buffer): string => {
  const hex = toHash.toString('hex');
  const u = new URL('/api/v1/public/unsubscribe', appOrigin);
  u.searchParams.set('h', hex);
  u.searchParams.set('s', sign(hashKey, hex));
  return u.toString();
};

/** The address hash when the link's signature is genuine, else null. */
export function verifyUnsubscribe(hashKey: string, h: unknown, s: unknown): Buffer | null {
  if (typeof h !== 'string' || typeof s !== 'string' || !HEX.test(h) || !SIG.test(s)) return null;
  const want = Buffer.from(sign(hashKey, h));
  const got = Buffer.from(s);
  return want.length === got.length && timingSafeEqual(want, got) ? Buffer.from(h, 'hex') : null;
}

export async function unsubscribe(db: Db, toHash: Buffer): Promise<void> {
  await db
    .insertInto('email_suppressions')
    .values({ to_hash: toHash, scope: 'NON_ESSENTIAL', reason: 'UNSUBSCRIBED', source_email_log_id: null })
    .onConflict((oc) => oc.columns(['to_hash', 'scope']).doNothing())
    .execute();
}
