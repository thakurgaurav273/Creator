import { sql } from 'kysely';
import type { Db } from '../db/pool';

// Recurring jobs live in the jobs table too (BUILD_SPEC §10: "never in-memory timers alone"). Every worker poll
// makes sure the next run of each recurring job is queued. The dedupe key names the time window, so several
// workers create one job per window and a slow run never blocks the next window.

export interface Recurring {
  type: string;
  everySeconds: number;
}

export const RECURRING: Recurring[] = [
  /** Expire unclaimed onboarding slots, then admit waiting applications. */
  { type: 'admission.release', everySeconds: 60 },
  /** Purge expired tokens, sessions, idempotency keys, old rate-limit windows and finished jobs. */
  { type: 'cleanup.purge', everySeconds: 3600 },
  /** Reject uploads that were never confirmed and delete their objects. */
  { type: 'media.cleanup', everySeconds: 3600 },
  /** Re-derive automatic tasks so date-driven reminders appear on time (ADR-014). */
  { type: 'tasks.sync', everySeconds: 3600 },
  /** Send payment reminders the creator scheduled for themself (in Today or by email to them). */
  { type: 'reminders.send', everySeconds: 300 },
  /** Rebuild directory search documents whose fields changed (reads also do this before searching; ADR-016). */
  { type: 'search.refresh', everySeconds: 60 },
  /** Pending collaboration requests expire after the configured days (network_settings). */
  { type: 'network.expire', everySeconds: 3600 },
  /** Notify creators about follow-ups, deadlines and invoices that are due today or overdue (once each). */
  { type: 'notifications.due', everySeconds: 3600 },
  /** Carry out deletions whose grace period ended; remove expired export files. */
  { type: 'privacy.process', everySeconds: 3600 },
];

export async function ensureRecurring(db: Db, defs: Recurring[] = RECURRING, now: Date = new Date()): Promise<void> {
  for (const r of defs) {
    const window = Math.floor(now.getTime() / 1000 / r.everySeconds);
    const runAt = new Date(window * r.everySeconds * 1000);
    await sql`
      INSERT INTO jobs (type, run_at, max_attempts, dedupe_key)
      SELECT ${r.type}, ${runAt}, 3, ${`recurring:${window}`}
      WHERE NOT EXISTS (SELECT 1 FROM jobs WHERE type = ${r.type} AND dedupe_key = ${`recurring:${window}`})
      ON CONFLICT DO NOTHING
    `.execute(db);
  }
}
