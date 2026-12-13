import { sql, type Kysely, type Transaction } from 'kysely';
import type { ApplicationsTable, Database, DbApplicationState } from '../../db/schema';

type Q = Kysely<Database> | Transaction<Database>;

export const APPLICATION_COLUMNS = [
  'a.id',
  'a.reference',
  'a.email',
  'a.state',
  'a.full_name',
  'a.category_id',
  'a.location_kind',
  'a.district_id',
  'a.city',
  'a.instagram',
  'a.other_link',
  'a.intro',
  'a.submitted_at',
  'a.email_confirmed_at',
  'a.assignee_user_id',
  'a.rubric',
  'a.duplicate_of',
  'a.info_request_message',
  'a.info_requested_at',
  'a.info_response',
  'a.info_responded_at',
  'a.decided_by',
  'a.decided_at',
  'a.rejection_reason',
  'a.decision_message',
  'a.can_reapply',
  'a.resubmit_after',
  'a.approved_at',
  'a.user_id',
  'a.activated_at',
  'a.version',
] as const;

export type ApplicationRow = {
  id: string;
  reference: string;
  email: string;
  state: DbApplicationState;
  full_name: string;
  category_id: string;
  location_kind: ApplicationsTable['location_kind'];
  district_id: string | null;
  city: string | null;
  instagram: string | null;
  other_link: string | null;
  intro: string | null;
  submitted_at: Date;
  email_confirmed_at: Date | null;
  assignee_user_id: string | null;
  rubric: unknown;
  duplicate_of: string | null;
  info_request_message: string | null;
  info_requested_at: Date | null;
  info_response: unknown;
  info_responded_at: Date | null;
  decided_by: string | null;
  decided_at: Date | null;
  rejection_reason: string | null;
  decision_message: string | null;
  can_reapply: boolean | null;
  resubmit_after: string | null;
  approved_at: Date | null;
  user_id: string | null;
  activated_at: Date | null;
  version: number;
};

export function applicationsRepo(db: Q) {
  return {
    categoryByLabel: (label: string) =>
      db.selectFrom('categories').select(['id', 'label']).where('label', '=', label).where('active', '=', true).executeTakeFirst(),

    /** A Chhattisgarh district shown in forms, by official name or a UI spelling (alias). */
    formDistrictByName: (name: string) =>
      db
        .selectFrom('districts as d')
        .innerJoin('states as s', 's.id', 'd.state_id')
        .select(['d.id', 'd.name'])
        .where('s.gst_state_code', '=', '22')
        .where('d.active', '=', true)
        .where('d.shown_in_forms', '=', true)
        .where((eb) => eb.or([eb('d.name', '=', name), sql<boolean>`${name} = ANY (d.aliases)`]))
        .executeTakeFirst(),

    currentPolicyVersion: () =>
      db.selectFrom('policy_versions').select('version').where('kind', '=', 'PRIVACY').where('is_current', '=', true).executeTakeFirst(),

    userExists: async (email: string) =>
      !!(await db.selectFrom('users').select('id').where('email', '=', email).executeTakeFirst()),

    latestByEmail: (email: string) =>
      db
        .selectFrom('applications as a')
        .select(APPLICATION_COLUMNS)
        .where('a.email', '=', email)
        .orderBy('a.submitted_at', 'desc')
        .limit(1)
        .executeTakeFirst() as Promise<ApplicationRow | undefined>,

    byId: (id: string) =>
      db.selectFrom('applications as a').select(APPLICATION_COLUMNS).where('a.id', '=', id).executeTakeFirst() as Promise<
        ApplicationRow | undefined
      >,

    /** Row lock for a state change (call inside a transaction). */
    lockById: (id: string) =>
      db.selectFrom('applications as a').select(APPLICATION_COLUMNS).where('a.id', '=', id).forUpdate().executeTakeFirst() as Promise<
        ApplicationRow | undefined
      >,

    /** Another application from the same network (hashed IP) in the last 24 h, with a different email. */
    recentFromSameNetwork: (ipHash: Buffer, email: string) =>
      db
        .selectFrom('applications')
        .select(['id'])
        .where('ip_hash', '=', ipHash)
        .where('email', '<>', email)
        .where('submitted_at', '>', sql<Date>`now() - interval '24 hours'`)
        .orderBy('submitted_at', 'desc')
        .limit(1)
        .executeTakeFirst(),

    event: (e: {
      applicationId: string;
      action: string;
      from: DbApplicationState | null;
      to: DbApplicationState | null;
      actorType: 'APPLICANT' | 'STAFF' | 'SYSTEM';
      actorUserId?: string | null;
      note?: string | null;
    }) =>
      db
        .insertInto('application_events')
        .values({
          application_id: e.applicationId,
          action: e.action,
          from_state: e.from,
          to_state: e.to,
          actor_type: e.actorType,
          actor_user_id: e.actorUserId ?? null,
          note: e.note ?? null,
        })
        .execute(),
  };
}

/** "Raipur, Chhattisgarh" / "Elsewhere in India" / "Outside India" for display (the landing's wording). */
export function locationLabel(kind: ApplicationsTable['location_kind'], districtName: string | null): string {
  if (kind === 'CG_DISTRICT') return `${districtName ?? 'Unknown district'}, Chhattisgarh`;
  return kind === 'ELSEWHERE_IN_INDIA' ? 'Elsewhere in India' : 'Outside India';
}
