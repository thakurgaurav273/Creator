import type { Transaction } from 'kysely';
import type { Database } from '../../db/schema';
import { encrypt, maskEmail, pseudonym, type KeyRing } from '../../lib/crypto';
import { enqueue } from '../../jobs/runner';
import { TEMPLATES, type TemplateKey, type TemplateVars } from './templates';

// Transactional outbox for email (ADR-012): the email_log row and the `email.send` job are written in the caller's
// transaction, so an email is queued if and only if the write that causes it commits. The recipient and the
// variables (which can contain one-time links) are stored encrypted in the job payload.

export const EMAIL_JOB = 'email.send';
export const EMAIL_MAX_ATTEMPTS = 5;

export interface EmailContext {
  ring: KeyRing;
  hashKey: string;
}

export interface EmailJobPayload {
  emailLogId: string;
  /** encrypt(JSON {to, vars}) */
  data: string;
}

export async function queueEmail<K extends TemplateKey>(
  trx: Transaction<Database>,
  ctx: EmailContext,
  e: { template: K; to: string; vars: TemplateVars<K>; related?: { type: string; id: string } }
): Promise<string> {
  const log = await trx
    .insertInto('email_log')
    .values({
      template: e.template,
      template_version: TEMPLATES[e.template].version,
      to_hash: pseudonym(ctx.hashKey, 'email', e.to),
      to_masked: maskEmail(e.to),
      related_type: e.related?.type ?? null,
      related_id: e.related?.id ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const payload: EmailJobPayload = { emailLogId: log.id, data: encrypt(ctx.ring, JSON.stringify({ to: e.to, vars: e.vars })) };
  const jobId = await enqueue(trx, { type: EMAIL_JOB, payload, maxAttempts: EMAIL_MAX_ATTEMPTS });
  await trx.updateTable('email_log').set({ job_id: jobId }).where('id', '=', log.id).execute();
  return log.id;
}
