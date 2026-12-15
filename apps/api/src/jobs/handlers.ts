import type { Db } from '../db/pool';
import type { KeyRing } from '../lib/crypto';
import type { AdmissionService } from '../modules/admission/service';
import { emailJobHandler } from '../modules/email/job';
import { EMAIL_JOB } from '../modules/email/queue';
import type { EmailSender } from '../modules/email/senders';
import { cleanupHandler } from './cleanup';
import { createFlagService } from '../modules/platform/flags';
import type { JobHandler } from './runner';
import type { ObjectStorage } from '../lib/storage';
import {
  MEDIA_CLEANUP_JOB,
  MEDIA_DELETE_JOB,
  MEDIA_PROCESS_JOB,
  mediaCleanupHandler,
  mediaDeleteHandler,
  mediaProcessHandler,
} from '../modules/media/service';
import { REMINDERS_SEND_JOB } from '../modules/money/records';
import { SEARCH_REFRESH_JOB, searchRefreshHandler } from '../modules/network/search-index';
import { NETWORK_EXPIRE_JOB } from '../modules/network/service';
import { TASKS_SYNC_JOB, tasksSyncHandler } from '../modules/workspace/tasks';
import { NOTIFICATIONS_DUE_JOB, notificationsDueHandler, type NotificationService } from '../modules/notifications/service';
import {
  PRIVACY_EXPORT_JOB,
  PRIVACY_PROCESS_JOB,
  privacyExportHandler,
  privacyProcessHandler,
  type PrivacyService,
} from '../modules/privacy/service';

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
  storage: ObjectStorage | null;
  reminders: { sendDue: (now?: Date) => Promise<number> };
  network: { expireRequests: (now?: Date) => Promise<number> };
  notifications: Pick<NotificationService, 'notifyDueTasks'>;
  privacy: Pick<PrivacyService, 'runExport' | 'processDue'>;
  /** Adds the unsubscribe link to non-essential email (the worker passes it; tests may omit it). */
  unsubscribe?: { appOrigin: string; hashKey: string };
}): Readonly<Record<string, JobHandler>> {
  const flags = createFlagService(d.db);
  return Object.freeze({
    [EMAIL_JOB]: emailJobHandler({
      db: d.db,
      ring: d.ring,
      sender: d.sender,
      from: d.emailFrom,
      supportEmail: d.supportEmail,
      paused: async () => !(await flags.isOn('outgoing_email')),
      ...(d.unsubscribe ? { unsubscribe: d.unsubscribe } : {}),
    }),
    'admission.release': async (_p, ctx) => {
      const r = await d.admission.release({ type: 'SYSTEM', userId: null });
      if (r.admitted || r.expired) ctx.logger.info(r, 'admission release');
    },
    'cleanup.purge': cleanupHandler(d.db),
    [MEDIA_PROCESS_JOB]: mediaProcessHandler(d.db, d.storage),
    [MEDIA_DELETE_JOB]: mediaDeleteHandler(d.storage),
    [MEDIA_CLEANUP_JOB]: mediaCleanupHandler(d.db, d.storage),
    [TASKS_SYNC_JOB]: tasksSyncHandler(d.db),
    [REMINDERS_SEND_JOB]: async (_p, ctx) => {
      const n = await d.reminders.sendDue();
      if (n) ctx.logger.info({ reminders: n }, 'payment reminders sent');
    },
    [SEARCH_REFRESH_JOB]: searchRefreshHandler(d.db),
    [NETWORK_EXPIRE_JOB]: async (_p, ctx) => {
      const n = await d.network.expireRequests();
      if (n) ctx.logger.info({ expired: n }, 'collaboration requests expired');
    },
    [NOTIFICATIONS_DUE_JOB]: notificationsDueHandler(d.notifications),
    [PRIVACY_EXPORT_JOB]: privacyExportHandler(d.privacy),
    [PRIVACY_PROCESS_JOB]: privacyProcessHandler(d.privacy),
  });
}
