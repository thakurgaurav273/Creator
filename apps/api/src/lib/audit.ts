import type { Kysely, Transaction } from 'kysely';
import type { ActorType, AuditCategory, Database } from '../db/schema';

// Append-only audit log (BUILD_SPEC §9): every staff action and sensitive creator action. Details never contain
// passwords, tokens or document contents; the runtime role cannot update or delete rows (migration 0004).

export interface AuditEntry {
  actorType: ActorType;
  actorUserId: string | null;
  category: AuditCategory;
  /** dotted lower-case, e.g. "application.approve". */
  action: string;
  subjectType?: string;
  subjectId?: string;
  details?: Record<string, unknown>;
  ipHash?: Buffer | null;
  requestId?: string | null;
}

export async function audit(db: Kysely<Database> | Transaction<Database>, e: AuditEntry): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({
      actor_type: e.actorType,
      actor_user_id: e.actorUserId,
      category: e.category,
      action: e.action,
      subject_type: e.subjectType ?? null,
      subject_id: e.subjectId ?? null,
      details: JSON.stringify(e.details ?? {}),
      ip_hash: e.ipHash ?? null,
      request_id: e.requestId ?? null,
    })
    .execute();
}
