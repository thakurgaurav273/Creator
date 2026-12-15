import { randomInt } from 'node:crypto';
import {
  CREATOR_CATEGORY_NOT_SURE,
  DUPLICATE_ENQUIRY_HOURS,
  LEAD_STATUS_LABELS,
  LEAD_TERMINAL,
  hasPermission,
  leadAfterContact,
  leadColumn,
  leadMove,
  leadNext,
  type AdminLeadListQuery,
  type AdminLeadPatch,
  type BrandEnquirySubmitRequest,
  type LeadCloseReason,
  type LeadStatus,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { Database } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { decrypt, encrypt, pseudonym } from '../../lib/crypto';
import { DEFAULT_TIMEZONE, dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { withIdempotency } from '../../lib/idempotency';
import { decodeCursor, page } from '../../lib/pagination';
import { LIMITS } from '../../lib/rate-limit';
import type { StaffAuth } from '../../lib/routes';
import { queueEmail } from '../email/queue';
import { notify } from '../notifications/service';
import type { FlagService } from '../platform/flags';
import { publicUrlOf } from '../profiles/load';
import { syncTasks } from '../workspace/tasks';

// Brand enquiries (BUILD_SPEC §3N, §6 Brand side; FRONTEND_CONTRACT §1.3, §3.6, §4.4 Leads; Q22, Q30; ADR-017).
// The public form stores an enquiry and thanks the brand; staff work it as a lead (status, owner, follow-up, notes)
// and route it to creators, who are notified and see it in their inbox (P4). Contact details reach a creator only
// when they accept (P4).

type Trx = Transaction<Database>;
type Db = ServiceDeps['db'];
type Meta = { ipHash: Buffer | null; requestId: string };
type In<T extends z.ZodType> = z.infer<T>;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** GRV-B- + 8 random Crockford base32 characters (not sequential, so references cannot be enumerated). */
export const newEnquiryReference = (): string =>
  'GRV-B-' + Array.from({ length: 8 }, () => CROCKFORD[randomInt(CROCKFORD.length)]).join('');

const clip = (s: string, n: number) => {
  const t = s.trim().replace(/\s+/g, ' ');
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
const todayIst = () => dateIn(DEFAULT_TIMEZONE);
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;

/** Published profiles of active users who accept brand enquiries: the only creators an enquiry may reach. */
const routableCreators = (q: Trx | Db) =>
  q
    .selectFrom('creators as c')
    .innerJoin('users as u', 'u.id', 'c.user_id')
    .where('c.profile_status', '=', 'PUBLISHED')
    .where('u.status', '=', 'ACTIVE')
    .where(sql<boolean>`coalesce((c.visibility->>'allowEnquiries')::boolean, true)`);

const summaryQuery = (q: Trx | Db) =>
  q
    .selectFrom('brand_enquiries as e')
    .leftJoin('industries as i', 'i.id', 'e.industry_id')
    .leftJoin('categories as cat', 'cat.id', 'e.creator_category_id')
    .leftJoin('budget_ranges as b', 'b.id', 'e.budget_range_id')
    .leftJoin('timelines as t', 't.id', 'e.timeline_id')
    .leftJoin('staff_members as s', 's.user_id', 'e.owner_staff_id')
    .select([
      'e.id',
      'e.reference',
      'e.org_name',
      'e.email',
      'e.city',
      'e.source',
      'e.status',
      'e.owner_staff_id',
      's.name as owner_name',
      'e.follow_up_on',
      'e.created_at',
      'e.version',
      'i.label as industry',
      'cat.label as category',
      'b.label as budget',
      't.label as timeline',
      sql<string>`lower(split_part(e.email::text, '@', 2))`.as('domain'),
      sql<boolean>`EXISTS (SELECT 1 FROM brand_enquiries o WHERE o.id <> e.id
                     AND lower(split_part(o.email::text, '@', 2)) = lower(split_part(e.email::text, '@', 2)))`.as(
        'repeat'
      ),
      sql<number>`(SELECT count(*)::int FROM brand_enquiry_creators r WHERE r.enquiry_id = e.id)`.as('routed_count'),
      sql<string>`e.created_at::text`.as('k'),
    ]);
type SummaryRow = Awaited<ReturnType<ReturnType<typeof summaryQuery>['executeTakeFirstOrThrow']>>;

function summary(r: SummaryRow, today: string) {
  const status = r.status as LeadStatus;
  return {
    id: r.id,
    reference: r.reference,
    organisation: r.org_name,
    domain: r.domain,
    repeat: r.repeat,
    industry: r.industry,
    lookingFor: r.category ?? CREATOR_CATEGORY_NOT_SURE,
    city: r.city,
    budget: r.budget,
    timeline: r.timeline,
    source: r.source,
    status,
    statusLabel: LEAD_STATUS_LABELS[status],
    column: leadColumn(status),
    owner: r.owner_staff_id ? { id: r.owner_staff_id, name: r.owner_name ?? 'Former staff' } : null,
    followUpOn: r.follow_up_on,
    overdue: !!r.follow_up_on && r.follow_up_on < today && !LEAD_TERMINAL.includes(status),
    routedCount: r.routed_count,
    receivedAt: r.created_at.toISOString(),
    version: r.version,
  };
}

const event = (
  trx: Trx,
  e: {
    enquiryId: string;
    action: string;
    from?: string | null;
    to?: string | null;
    by?: string | null;
    note?: string | null;
  }
) =>
  trx
    .insertInto('brand_enquiry_events')
    .values({
      enquiry_id: e.enquiryId,
      action: e.action,
      from_status: e.from ?? null,
      to_status: e.to ?? null,
      actor_user_id: e.by ?? null,
      note: e.note ?? null,
    })
    .execute();

const optionId = async (trx: Trx, table: 'industries' | 'budget_ranges' | 'timelines' | 'categories', label: string) =>
  (await trx.selectFrom(table).select('id').where('label', '=', label).executeTakeFirst())?.id ?? null;

export function createLeadService(d: ServiceDeps, flags: FlagService) {
  const { db, limiter } = d;
  const nd = { email: d.email, appOrigin: d.appOrigin };

  async function detail(id: string, staff?: StaffAuth) {
    const r = await summaryQuery(db)
      .select([
        'e.contact_name',
        'e.phone_encrypted',
        'e.website',
        'e.brief',
        'e.consent_version',
        'e.close_reason',
        'e.contacted_at',
        'e.blocked',
      ])
      .where('e.id', '=', id)
      .executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    const isAdmin = staff ? hasPermission(staff.roles, 'admin') : false;
    const [requested, routed, same, notes, events] = await Promise.all([
      db
        .selectFrom('brand_enquiry_requested_creators as q')
        .innerJoin('creators as c', 'c.id', 'q.creator_id')
        .select(['c.id', 'c.slug', 'c.display_name'])
        .where('q.enquiry_id', '=', id)
        .orderBy('c.display_name')
        .execute(),
      db
        .selectFrom('brand_enquiry_creators as x')
        .innerJoin('creators as c', 'c.id', 'x.creator_id')
        .select(['c.id', 'c.slug', 'c.display_name', 'x.routed_at', 'x.creator_status'])
        .where('x.enquiry_id', '=', id)
        .orderBy('x.routed_at')
        .execute(),
      db
        .selectFrom('brand_enquiries')
        .select(['id', 'reference', 'status', 'created_at'])
        .where('id', '<>', id)
        .where(sql<boolean>`lower(split_part(email::text, '@', 2)) = ${r.domain}`)
        .orderBy('created_at', 'desc')
        .limit(20)
        .execute(),
      db
        .selectFrom('brand_enquiry_notes as n')
        .leftJoin('staff_members as s', 's.user_id', 'n.author_user_id')
        .select(['n.id', 'n.body', 'n.author_user_id', 's.name', 'n.created_at'])
        .where('n.enquiry_id', '=', id)
        .orderBy('n.created_at', 'desc')
        .execute(),
      db
        .selectFrom('brand_enquiry_events as v')
        .leftJoin('staff_members as s', 's.user_id', 'v.actor_user_id')
        .select(['v.action', 'v.from_status', 'v.to_status', 'v.actor_user_id', 's.name', 'v.note', 'v.at'])
        .where('v.enquiry_id', '=', id)
        .orderBy('v.at', 'desc')
        .limit(200)
        .execute(),
    ]);
    const status = r.status as LeadStatus;
    return {
      ...summary(r, todayIst()),
      contact: {
        name: r.contact_name,
        email: r.email,
        phone: r.phone_encrypted ? decrypt(d.ring, r.phone_encrypted) : null,
        website: r.website,
      },
      brief: r.brief,
      consentVersion: r.consent_version,
      closeReason: r.close_reason as LeadCloseReason | null,
      contactedAt: r.contacted_at ? r.contacted_at.toISOString() : null,
      blocked: r.blocked,
      allowedNext: leadNext(status).filter((s) => leadMove(status, s, isAdmin) === 'OK'),
      requestedCreators: requested.map((c) => ({ id: c.id, slug: c.slug, displayName: c.display_name })),
      routed: routed.map((c) => ({
        id: c.id,
        slug: c.slug,
        displayName: c.display_name,
        routedAt: c.routed_at.toISOString(),
        creatorStatus: c.creator_status as 'NEW' | 'ACCEPTED' | 'DECLINED' | 'REPORTED',
      })),
      sameOrganisation: same.map((o) => ({
        id: o.id,
        reference: o.reference,
        status: o.status as LeadStatus,
        receivedAt: o.created_at.toISOString(),
      })),
      notes: notes.map((n) => ({
        id: n.id,
        body: n.body,
        author: n.author_user_id ? { id: n.author_user_id, name: n.name ?? 'Former staff' } : null,
        at: n.created_at.toISOString(),
      })),
      history: events.map((v) => ({
        action: v.action,
        from: v.from_status,
        to: v.to_status,
        by: v.actor_user_id ? { id: v.actor_user_id, name: v.name ?? 'Former staff' } : null,
        note: v.note,
        at: v.at.toISOString(),
      })),
    };
  }

  return {
    detail,

    /** POST /public/brand-enquiries (Idempotency-Key = submissionId). */
    async submit(
      input: In<typeof BrandEnquirySubmitRequest>,
      meta: { idempotencyKey: string | null; ipHash: Buffer | null }
    ) {
      if (meta.idempotencyKey && meta.idempotencyKey !== input.submissionId)
        throw fieldError('submissionId', 'submissionId and the Idempotency-Key header must be the same.');
      if (input.website_hp !== '') throw fieldError('website_hp', 'Leave this field empty.');
      await flags.require('brand_enquiries');
      if (meta.ipHash) await limiter.hit(LIMITS.enquiryIp, meta.ipHash.toString('hex'));
      await limiter.hit(LIMITS.enquiryEmail, pseudonym(d.hashKey, 'email', input.email).toString('hex'));
      await d.captcha.verify(input.turnstileToken);

      return db.transaction().execute((trx) =>
        withIdempotency(trx, 'brand_enquiry.submit', input.submissionId, input, async () => {
          const policy = await trx
            .selectFrom('policy_versions')
            .select('version')
            .where('is_current', '=', true)
            .executeTakeFirst();
          if (!policy || input.consentVersion !== policy.version)
            throw new AppError('CONSENT_VERSION_OUTDATED', { details: { currentVersion: policy?.version ?? null } });
          const categoryId =
            input.creatorCategory === CREATOR_CATEGORY_NOT_SURE
              ? null
              : await optionId(trx, 'categories', input.creatorCategory);
          // Q30: the same email asking for the same kind of creator within a day is a duplicate.
          const dup = await trx
            .selectFrom('brand_enquiries')
            .select('id')
            .where('email', '=', input.email)
            .where(sql<boolean>`creator_category_id IS NOT DISTINCT FROM ${categoryId}::uuid`)
            .where(sql<boolean>`created_at > now() - make_interval(hours => ${DUPLICATE_ENQUIRY_HOURS})`)
            .executeTakeFirst();
          if (dup) throw new AppError('DUPLICATE_ENQUIRY');
          const blocked = await trx
            .selectFrom('blocked_enquiry_emails')
            .select('email')
            .where('email', '=', input.email)
            .executeTakeFirst();
          const reference = newEnquiryReference();
          const e = await trx
            .insertInto('brand_enquiries')
            .values({
              submission_id: input.submissionId,
              reference,
              org_name: input.company,
              contact_name: input.name,
              email: input.email,
              phone_encrypted: input.phone ? encrypt(d.ring, input.phone) : null,
              website: input.website,
              city: input.city,
              industry_id: await optionId(trx, 'industries', input.industry),
              creator_category_id: categoryId,
              budget_range_id: await optionId(trx, 'budget_ranges', input.budget),
              timeline_id: await optionId(trx, 'timelines', input.timeline),
              brief: input.message,
              source: input.source,
              consent_version: input.consentVersion,
              ip_hash: meta.ipHash,
              // A blocked sender's enquiry is kept but never routed (safety "Block brand"); they are not told.
              ...(blocked
                ? { status: 'NOT_QUALIFIED', close_reason: 'SPAM', closed_at: new Date(), blocked: true }
                : {}),
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          if (input.creatorSlugs.length) {
            // Unknown, unpublished or closed-to-enquiries creators are skipped without saying so.
            const picked = await routableCreators(trx)
              .select('c.id')
              .where('c.slug', 'in', [...new Set(input.creatorSlugs)])
              .execute();
            if (picked.length)
              await trx
                .insertInto('brand_enquiry_requested_creators')
                .values(picked.map((c) => ({ enquiry_id: e.id, creator_id: c.id })))
                .execute();
          }
          await event(trx, { enquiryId: e.id, action: 'received', to: blocked ? 'NOT_QUALIFIED' : 'NEW' });
          await queueEmail(trx, d.email, {
            template: 'brand_enquiry_received',
            to: input.email,
            vars: { name: input.name, company: input.company, reference },
            related: { type: 'brand_enquiry', id: e.id },
          });
          return { status: 201, body: { reference, confirmationEmailQueued: true as const } };
        })
      );
    },

    async list(q: In<typeof AdminLeadListQuery>, staff: StaffAuth) {
      const today = todayIst();
      let query = summaryQuery(db);
      if (q.filter === 'mine') query = query.where('e.owner_staff_id', '=', staff.userId);
      if (q.filter === 'unowned')
        query = query.where('e.owner_staff_id', 'is', null).where('e.status', 'not in', LEAD_TERMINAL);
      if (q.filter === 'overdue')
        query = query.where('e.follow_up_on', '<', today).where('e.status', 'not in', LEAD_TERMINAL);
      if (q.status) query = query.where('e.status', '=', q.status);
      if (q.q) {
        const like = likePattern(q.q);
        query = query.where((eb) =>
          eb.or([
            eb('e.org_name', 'ilike', like),
            eb('e.reference', 'ilike', like),
            eb(sql`e.email::text`, 'ilike', like),
          ])
        );
      }
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(e.created_at, e.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('e.created_at', 'desc')
        .orderBy('e.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return { items: p.items.map((r) => summary(r, today)), nextCursor: p.nextCursor };
    },

    async patch(id: string, b: In<typeof AdminLeadPatch>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const e = await trx
          .selectFrom('brand_enquiries')
          .select(['id', 'reference', 'status', 'version', 'owner_staff_id', 'follow_up_on', 'close_reason'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!e) throw new AppError('NOT_FOUND');
        if (e.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: e.version } });
        const from = e.status as LeadStatus;
        let to: LeadStatus = b.status ?? from;
        if (b.contacted && !b.status) to = leadAfterContact(from);
        const set: {
          status?: string;
          close_reason?: string | null;
          closed_at?: Date | null;
          contacted_at?: Date;
          owner_staff_id?: string | null;
          follow_up_on?: string | null;
        } = {};
        const changes: Record<string, unknown> = {};
        if (to !== from) {
          const m = leadMove(from, to, hasPermission(staff.roles, 'admin'));
          if (m === 'FORBIDDEN_REOPEN')
            throw new AppError('FORBIDDEN', { message: 'Only admins can reopen a closed enquiry.' });
          if (m === 'NOT_ALLOWED') throw new AppError('INVALID_TRANSITION');
          const closing = to === 'CLOSED' || to === 'NOT_QUALIFIED';
          if (closing && !b.closeReason) throw fieldError('closeReason', 'Choose a reason to close.');
          set.status = to;
          set.close_reason = closing ? (b.closeReason ?? null) : null;
          set.closed_at = closing ? new Date() : null;
          changes.status = { from, to, ...(closing ? { reason: b.closeReason } : {}) };
          await event(trx, {
            enquiryId: id,
            action: 'status',
            from,
            to,
            by: staff.userId,
            note: closing ? b.closeReason : null,
          });
        } else if (b.closeReason && b.closeReason !== e.close_reason) {
          throw fieldError('closeReason', 'A reason is only recorded when the enquiry is closed.');
        }
        if (b.contacted) {
          set.contacted_at = new Date();
          changes.contacted = true;
          await event(trx, { enquiryId: id, action: 'contacted', by: staff.userId });
        }
        if (b.ownerId !== undefined && b.ownerId !== e.owner_staff_id) {
          if (b.ownerId) {
            const owner = await trx
              .selectFrom('staff_members')
              .select(['roles', 'status'])
              .where('user_id', '=', b.ownerId)
              .executeTakeFirst();
            if (!owner || owner.status !== 'ACTIVE' || !hasPermission(owner.roles as StaffAuth['roles'], 'leads'))
              throw fieldError('ownerId', 'Choose a team member who works on brand enquiries.');
          }
          set.owner_staff_id = b.ownerId;
          changes.owner = b.ownerId;
          await event(trx, { enquiryId: id, action: 'owner', by: staff.userId, note: b.ownerId });
        }
        if (b.followUpOn !== undefined && b.followUpOn !== e.follow_up_on) {
          set.follow_up_on = b.followUpOn;
          changes.followUpOn = b.followUpOn;
          await event(trx, { enquiryId: id, action: 'follow_up', by: staff.userId, note: b.followUpOn });
        }
        if (b.note) {
          await trx
            .insertInto('brand_enquiry_notes')
            .values({ enquiry_id: id, author_user_id: staff.userId, body: b.note })
            .execute();
          changes.note = true;
        }
        if (Object.keys(set).length)
          await trx
            .updateTable('brand_enquiries')
            .set({ ...set, version: sql`version + 1` })
            .where('id', '=', id)
            .execute();
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'ENQUIRIES',
          action: 'lead.update',
          subjectType: 'brand_enquiry',
          subjectId: id,
          details: { reference: e.reference, ...changes },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      return detail(id, staff);
    },

    async addNote(id: string, body: string, staff: StaffAuth) {
      const e = await db.selectFrom('brand_enquiries').select('id').where('id', '=', id).executeTakeFirst();
      if (!e) throw new AppError('NOT_FOUND');
      await db
        .insertInto('brand_enquiry_notes')
        .values({ enquiry_id: id, author_user_id: staff.userId, body })
        .execute();
      return detail(id, staff);
    },

    /** Published creators who could take this enquiry: those the brand picked, then same category and/or city. */
    async matches(id: string) {
      const e = await db
        .selectFrom('brand_enquiries')
        .select(['id', 'creator_category_id', 'city'])
        .where('id', '=', id)
        .executeTakeFirst();
      if (!e) throw new AppError('NOT_FOUND');
      const city = (e.city ?? '').trim().toLowerCase();
      const requestedSql = sql<boolean>`EXISTS (SELECT 1 FROM brand_enquiry_requested_creators q
                                          WHERE q.enquiry_id = ${id}::uuid AND q.creator_id = c.id)`;
      const rows = await routableCreators(db)
        .leftJoin('categories as cat', 'cat.id', 'c.primary_category_id')
        .select([
          'c.id',
          'c.slug',
          'c.display_name',
          'c.city',
          'cat.label as category',
          requestedSql.as('requested'),
          sql<boolean>`EXISTS (SELECT 1 FROM brand_enquiry_creators x WHERE x.enquiry_id = ${id}::uuid AND x.creator_id = c.id)`.as(
            'routed'
          ),
          sql<number>`(CASE WHEN c.primary_category_id IS NOT DISTINCT FROM ${e.creator_category_id}::uuid THEN 2 ELSE 0 END
                     + CASE WHEN ${city} <> '' AND lower(btrim(coalesce(c.city, ''))) = ${city} THEN 1 ELSE 0 END)`.as(
            'score'
          ),
        ])
        .where((eb) =>
          eb.or([
            requestedSql,
            ...(e.creator_category_id ? [eb('c.primary_category_id', '=', e.creator_category_id)] : []),
            ...(city ? [sql<boolean>`lower(btrim(coalesce(c.city, ''))) = ${city}`] : []),
          ])
        )
        .orderBy(requestedSql, 'desc')
        .orderBy('score', 'desc')
        .orderBy('c.published_at', 'desc')
        .limit(40)
        .execute();
      // Everyone the brand picked, plus up to 6 others ("up to 6 … with the same category or city").
      const items = [...rows.filter((r) => r.requested), ...rows.filter((r) => !r.requested).slice(0, 6)].map((r) => ({
        id: r.id,
        slug: r.slug,
        displayName: r.display_name,
        category: r.category,
        city: r.city,
        requested: r.requested,
        alreadyRouted: r.routed,
      }));
      const shortlistText = items
        .map(
          (c) =>
            `- ${c.displayName} (${[c.category, c.city].filter(Boolean).join(', ')}): ${publicUrlOf(d.appOrigin, c.slug)}`
        )
        .join('\n');
      return { items, shortlistText };
    },

    /** Routes the enquiry to creators: each sees it in their inbox and Today and is notified (BRAND_ENQUIRY). */
    async route(id: string, creatorIds: string[], staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const e = await trx
          .selectFrom('brand_enquiries')
          .select(['id', 'reference', 'org_name', 'brief', 'status', 'blocked'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!e) throw new AppError('NOT_FOUND');
        if (e.blocked || e.status === 'CLOSED' || e.status === 'NOT_QUALIFIED')
          throw new AppError('INVALID_TRANSITION');
        const ok = await routableCreators(trx)
          .select(['c.id', 'c.user_id', 'c.display_name'])
          .where('c.id', 'in', creatorIds)
          .execute();
        if (ok.length !== creatorIds.length)
          throw fieldError(
            'creatorIds',
            'Some of these creators cannot receive enquiries (not published or turned off).'
          );
        const newlyRouted: typeof ok = [];
        for (const c of ok) {
          const r = await trx
            .insertInto('brand_enquiry_creators')
            .values({ enquiry_id: id, creator_id: c.id, routed_by: staff.userId })
            .onConflict((oc) => oc.columns(['enquiry_id', 'creator_id']).doNothing())
            .returning('id')
            .executeTakeFirst();
          if (!r) continue;
          newlyRouted.push(c);
          await syncTasks(trx, c.id);
          await notify(trx, nd, {
            userId: c.user_id,
            type: 'BRAND_ENQUIRY',
            title: `New brand enquiry from ${e.org_name}`,
            body: clip(e.brief, 300),
            link: `/app/deals?inbox=${r.id}`,
            dedupeKey: `enquiry:${r.id}`,
          });
        }
        if (newlyRouted.length) {
          await trx
            .updateTable('brand_enquiries')
            .set({ routed_at: new Date(), version: sql`version + 1` })
            .where('id', '=', id)
            .execute();
          await event(trx, {
            enquiryId: id,
            action: 'routed',
            by: staff.userId,
            note: newlyRouted.map((c) => c.display_name).join(', '),
          });
        }
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'ENQUIRIES',
          action: 'lead.route',
          subjectType: 'brand_enquiry',
          subjectId: id,
          details: {
            reference: e.reference,
            creatorIds: newlyRouted.map((c) => c.id),
            alreadyRouted: ok.length - newlyRouted.length,
          },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      return detail(id, staff);
    },
  };
}
export type LeadService = ReturnType<typeof createLeadService>;
