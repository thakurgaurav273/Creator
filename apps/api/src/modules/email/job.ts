import { sql } from 'kysely';
import type { Db } from '../../db/pool';
import { decrypt, type KeyRing } from '../../lib/crypto';
import { JobDeferred, type JobHandler } from '../../jobs/runner';
import type { EmailJobPayload } from './queue';
import type { EmailSender } from './senders';
import { suppressionFor, NON_ESSENTIAL_TEMPLATES, unsubscribeUrl } from './suppression';
import { render, type TemplateKey } from './templates';

// Worker handler for `email.send`. Idempotent: an email already SENT (or SKIPPED) is not sent again.
// Delivery is at-least-once: if the provider accepts the email and the database update then fails, the retry may
// send it again; the Resend adapter passes the email_log id as Idempotency-Key so Resend drops that duplicate.

/** How long a paused email waits before it checks the outgoing_email kill switch again. */
export const EMAIL_PAUSE_RECHECK_S = 300;

export function emailJobHandler(deps: {
  db: Db;
  ring: KeyRing;
  sender: EmailSender;
  from: string;
  supportEmail: string;
  /** The outgoing_email kill switch (ADR-017): while it is off, emails stay QUEUED and are retried later. */
  paused?: () => Promise<boolean>;
  /** Needed to add the unsubscribe link to non-essential email; without it those emails go out without one. */
  unsubscribe?: { appOrigin: string; hashKey: string };
}): JobHandler {
  return async (raw, ctx) => {
    const p = raw as EmailJobPayload;
    const log = await deps.db
      .selectFrom('email_log')
      .select(['id', 'template', 'status', 'to_hash'])
      .where('id', '=', p.emailLogId)
      .executeTakeFirst();
    if (!log) throw new Error('email_log row not found');
    if (log.status === 'SENT' || log.status === 'SKIPPED') return;
    // A hard bounce or complaint suppresses all email to the address; an unsubscribe, only non-essential email.
    const suppressed = await suppressionFor(deps.db, log.to_hash, log.template);
    if (suppressed) {
      await sql`UPDATE email_log SET status = 'SKIPPED', last_error = ${'Not sent: ' + suppressed.toLowerCase()} WHERE id = ${log.id}`.execute(deps.db);
      ctx.logger.info({ emailLogId: log.id, template: log.template, reason: suppressed }, 'email suppressed');
      return;
    }
    if (deps.paused && (await deps.paused())) throw new JobDeferred(EMAIL_PAUSE_RECHECK_S, 'outgoing email is paused');
    const { to, vars } = JSON.parse(decrypt(deps.ring, p.data)) as { to: string; vars: Record<string, unknown> };
    let rendered = render(log.template as TemplateKey, vars as never, deps.supportEmail);
    let headers: Record<string, string> | undefined;
    if (deps.unsubscribe && NON_ESSENTIAL_TEMPLATES.has(log.template)) {
      const link = unsubscribeUrl(deps.unsubscribe.appOrigin, deps.unsubscribe.hashKey, log.to_hash);
      rendered = {
        ...rendered,
        text: `${rendered.text}\n\nStop receiving emails like this: ${link}`,
        html: `${rendered.html}<p style="font-size:12px;color:#666"><a href="${link}">Stop receiving emails like this</a></p>`,
      };
      headers = { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
    }
    try {
      const { messageId } = await deps.sender.send({ ...rendered, from: deps.from, to, idempotencyKey: log.id, ...(headers ? { headers } : {}) });
      await sql`
        UPDATE email_log SET status = ${deps.sender.delivers ? 'SENT' : 'SKIPPED'}, attempts = attempts + 1,
               provider = ${deps.sender.name}, provider_message_id = ${messageId}, last_error = NULL,
               sent_at = ${deps.sender.delivers ? sql`now()` : null}
        WHERE id = ${log.id}
      `.execute(deps.db);
      ctx.logger.info(
        { emailLogId: log.id, template: log.template, provider: deps.sender.name },
        'email handed to provider'
      );
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
      await sql`
        UPDATE email_log SET status = 'FAILED', attempts = attempts + 1, provider = ${deps.sender.name}, last_error = ${message}
        WHERE id = ${log.id}
      `.execute(deps.db);
      throw err;
    }
  };
}
