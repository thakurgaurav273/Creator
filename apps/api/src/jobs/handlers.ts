import type { Db } from '../db/pool';
import type { KeyRing } from '../lib/crypto';
import type { AdmissionService } from '../modules/admission/service';
import { emailJobHandler } from '../modules/email/job';
import { EMAIL_JOB } from '../modules/email/queue';
import type { EmailSender } from '../modules/email/senders';
import { cleanupHandler } from './cleanup';
import type { JobHandler } from './runner';

/**
 * Job type → handler. A job whose type has no handler is dead-lettered with a clear error instead of being
 * retried forever.
 */
export function jobHandlers(d: {
  db: Db;
  ring: KeyRing;
  sender: EmailSender;
  emailFrom: string;
  supportEmail: string;
  admission: AdmissionService;
}): Readonly<Record<string, JobHandler>> {
  return Object.freeze({
    [EMAIL_JOB]: emailJobHandler({ db: d.db, ring: d.ring, sender: d.sender, from: d.emailFrom, supportEmail: d.supportEmail }),
    'admission.release': async (_p, ctx) => {
      const r = await d.admission.release({ type: 'SYSTEM', userId: null });
      if (r.admitted || r.expired) ctx.logger.info(r, 'admission release');
    },
    'cleanup.purge': cleanupHandler(d.db),
  });
}
