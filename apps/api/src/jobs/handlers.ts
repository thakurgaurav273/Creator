import type { JobHandler } from './runner';

/**
 * Job type → handler. Each phase registers the jobs it creates (P2: outbox emails; P4: auto tasks; …).
 * A job whose type has no handler is dead-lettered with a clear error instead of being retried forever.
 */
export const JOB_HANDLERS: Readonly<Record<string, JobHandler>> = Object.freeze({});
