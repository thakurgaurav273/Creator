import type { FeatureInterestRequest, FeedbackRequest, SettingsPatch } from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { decrypt, encrypt } from '../../lib/crypto';
import { dateIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { LIMITS } from '../../lib/rate-limit';
import type { CreatorAuth } from '../../lib/routes';
import type { FlagService } from '../platform/flags';

// Account-level creator endpoints (BUILD_SPEC §3M, §8 Settings; FRONTEND_CONTRACT §7.2; ADR-017): settings, signed-in
// devices, consents, feedback, "notify me", feature flags, sidebar counts and the workspace search.

type Meta = { ipHash: Buffer | null; requestId: string };
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;

export function createAccountService(d: ServiceDeps, flags: FlagService) {
  const { db } = d;

  async function settings(userId: string) {
    const u = await db
      .selectFrom('users as u')
      .leftJoin('creators as c', 'c.user_id', 'u.id')
      .select([
        'u.email',
        'u.email_verified_at',
        'u.timezone',
        'c.display_name',
        'c.full_name',
        'c.slug',
        'c.phone_encrypted',
        'c.follow_up_days',
        'c.pay_within_days',
        'c.invoice_prefix',
        'c.gst_registered',
      ])
      .where('u.id', '=', userId)
      .executeTakeFirstOrThrow();
    return {
      email: u.email,
      emailConfirmed: u.email_verified_at !== null,
      displayName: u.display_name,
      fullName: u.full_name,
      slug: u.slug,
      phone: u.phone_encrypted ? decrypt(d.ring, u.phone_encrypted) : null,
      timezone: u.timezone,
      currency: 'INR' as const,
      followUpDays: u.follow_up_days ?? 3,
      payWithinDays: u.pay_within_days ?? 15,
      invoicePrefix: u.invoice_prefix ?? 'INV-',
      gstRegistered: u.gst_registered ?? false,
    };
  }

  async function consents(userId: string) {
    const [rows, policy] = await Promise.all([
      db
        .selectFrom('consents')
        .select(['id', 'purpose', 'policy_version', 'granted_at', 'withdrawn_at'])
        .where('user_id', '=', userId)
        .orderBy('granted_at', 'desc')
        .execute(),
      db.selectFrom('policy_versions').select('version').where('is_current', '=', true).executeTakeFirstOrThrow(),
    ]);
    const accepted = rows.some(
      (r) =>
        (r.purpose === 'PRIVACY_POLICY' || r.purpose === 'APPLICATION_PRIVACY') &&
        r.policy_version === policy.version &&
        r.withdrawn_at === null
    );
    return {
      items: rows.map((r) => ({
        id: r.id,
        purpose: r.purpose,
        policyVersion: r.policy_version,
        grantedAt: r.granted_at.toISOString(),
        withdrawnAt: r.withdrawn_at ? r.withdrawn_at.toISOString() : null,
      })),
      currentPolicy: { version: policy.version, accepted },
    };
  }

  async function interest(userId: string) {
    const rows = await db
      .selectFrom('feature_interest')
      .select(['feature', 'options', 'note', 'created_at', 'updated_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute();
    return {
      items: rows.map((r) => ({
        feature: r.feature,
        options: r.options,
        note: r.note,
        createdAt: r.created_at.toISOString(),
        updatedAt: r.updated_at.toISOString(),
      })),
    };
  }

  return {
    settings,
    consents,
    interest,

    async patchSettings(userId: string, b: z.infer<typeof SettingsPatch>, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const changed: string[] = [];
        if (b.timezone !== undefined) {
          await trx.updateTable('users').set({ timezone: b.timezone }).where('id', '=', userId).execute();
          changed.push('timezone');
        }
        const set: { phone_encrypted?: string | null; follow_up_days?: number } = {};
        if (b.phone !== undefined) {
          set.phone_encrypted = b.phone ? encrypt(d.ring, b.phone) : null;
          changed.push('phone');
        }
        if (b.followUpDays !== undefined) {
          set.follow_up_days = b.followUpDays;
          changed.push('followUpDays');
        }
        if (Object.keys(set).length) {
          const r = await trx.updateTable('creators').set(set).where('user_id', '=', userId).executeTakeFirst();
          if (!Number(r.numUpdatedRows)) throw new AppError('NOT_FOUND');
        }
        if (changed.length)
          await audit(trx, {
            actorType: 'CREATOR',
            actorUserId: userId,
            category: 'SETTINGS',
            action: 'settings.update',
            subjectType: 'user',
            subjectId: userId,
            details: { fields: changed },
            ipHash: meta.ipHash,
            requestId: meta.requestId,
          });
      });
      return settings(userId);
    },

    async sessions(auth: CreatorAuth) {
      const now = new Date();
      const rows = await db
        .selectFrom('sessions')
        .select(['id', 'created_at', 'last_seen_at', 'expires_at', 'user_agent'])
        .where('user_id', '=', auth.userId)
        .where('kind', '=', 'CREATOR')
        .where('revoked_at', 'is', null)
        .where('expires_at', '>', now)
        .where('idle_expires_at', '>', now)
        .orderBy('last_seen_at', 'desc')
        .limit(50)
        .execute();
      return {
        items: rows.map((r) => ({
          id: r.id,
          current: r.id === auth.sessionId,
          createdAt: r.created_at.toISOString(),
          lastSeenAt: r.last_seen_at.toISOString(),
          expiresAt: r.expires_at.toISOString(),
          userAgent: r.user_agent,
        })),
      };
    },

    /** Signs one device out (it may be this one). */
    async revokeSession(auth: CreatorAuth, id: string, meta: Meta) {
      const r = await db
        .updateTable('sessions')
        .set({ revoked_at: new Date(), revoke_reason: 'signed out from settings' })
        .where('id', '=', id)
        .where('user_id', '=', auth.userId)
        .where('kind', '=', 'CREATOR')
        .where('revoked_at', 'is', null)
        .executeTakeFirst();
      if (!Number(r.numUpdatedRows)) throw new AppError('NOT_FOUND');
      await audit(db, {
        actorType: 'CREATOR',
        actorUserId: auth.userId,
        category: 'AUTH',
        action: 'auth.session_revoke',
        subjectType: 'session',
        subjectId: id,
        details: { current: id === auth.sessionId },
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
    },

    /** Records acceptance of the current privacy policy (D10). Accepting again is a no-op. */
    async acceptPolicy(userId: string, version: string, meta: Meta) {
      const current = await consents(userId);
      if (version !== current.currentPolicy.version)
        throw new AppError('CONSENT_VERSION_OUTDATED', { details: { currentVersion: current.currentPolicy.version } });
      if (!current.currentPolicy.accepted)
        await db.transaction().execute(async (trx) => {
          await trx
            .insertInto('consents')
            .values({ user_id: userId, purpose: 'PRIVACY_POLICY', policy_version: version, ip_hash: meta.ipHash })
            .execute();
          await audit(trx, {
            actorType: 'CREATOR',
            actorUserId: userId,
            category: 'PRIVACY',
            action: 'consent.privacy_policy',
            subjectType: 'user',
            subjectId: userId,
            details: { policyVersion: version },
            ipHash: meta.ipHash,
            requestId: meta.requestId,
          });
        });
      return consents(userId);
    },

    async feedback(userId: string, b: z.infer<typeof FeedbackRequest>) {
      await d.limiter.hit(LIMITS.feedbackUser, userId);
      const r = await db
        .insertInto('feedback')
        .values({
          user_id: userId,
          kind: b.kind,
          message: b.message,
          contact_ok: b.contactOk,
          route: b.route ?? null,
          app_version: b.appVersion ?? null,
          user_agent: b.userAgent ?? null,
        })
        .returning(['id', 'created_at'])
        .executeTakeFirstOrThrow();
      return { id: r.id, createdAt: r.created_at.toISOString() };
    },

    /** "Notify me" and the automations survey: one answer per feature, updated in place. */
    async putInterest(userId: string, b: z.infer<typeof FeatureInterestRequest>) {
      const options = sql<string[]>`${sql.val(b.options)}::text[]`;
      await db
        .insertInto('feature_interest')
        .values({ user_id: userId, feature: b.feature, options, note: b.note ?? null })
        .onConflict((oc) => oc.columns(['user_id', 'feature']).doUpdateSet({ options, note: b.note ?? null }))
        .execute();
      const item = (await interest(userId)).items.find((i) => i.feature === b.feature);
      if (!item) throw new AppError('NOT_FOUND');
      return item;
    },

    async flags(userId: string) {
      return { flags: await flags.forUser(userId) };
    },

    /** Sidebar and bell counts in one request (FRONTEND_CONTRACT §7.2 "Boot / shell"). */
    async navCounts(auth: CreatorAuth) {
      const today = dateIn(auth.timezone);
      const c = await db.selectFrom('creators').select('id').where('user_id', '=', auth.userId).executeTakeFirst();
      const unread = await db
        .selectFrom('notifications')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('user_id', '=', auth.userId)
        .where('shown', '=', true)
        .where('read_at', 'is', null)
        .executeTakeFirstOrThrow();
      if (!c)
        return {
          dueTasks: 0,
          newEnquiries: 0,
          incomingConnections: 0,
          pendingCollabRequests: 0,
          unreadNotifications: unread.n,
        };
      const r = await sql<{ due: number; enq: number; conn: number; creq: number }>`
        SELECT
          (SELECT count(*)::int FROM tasks WHERE creator_id = ${c.id} AND status = 'OPEN' AND due_on <= ${today}::date) AS due,
          (SELECT count(*)::int FROM brand_enquiry_creators WHERE creator_id = ${c.id} AND creator_status = 'NEW') AS enq,
          (SELECT count(*)::int FROM connections WHERE addressee_id = ${c.id} AND status = 'PENDING') AS conn,
          (SELECT count(*)::int FROM collab_requests WHERE recipient_id = ${c.id} AND status = 'PENDING') AS creq
      `.execute(db);
      const x = r.rows[0] ?? { due: 0, enq: 0, conn: 0, creq: 0 };
      return {
        dueTasks: x.due,
        newEnquiries: x.enq,
        incomingConnections: x.conn,
        pendingCollabRequests: x.creq,
        unreadNotifications: unread.n,
      };
    },

    /**
     * The workspace top-bar search (WS L1956–1972): new enquiries, creators (not in a block with you), brands, deals,
     * collaborations, content items and invoices. Only this creator's records; at most 8 results.
     */
    async search(auth: CreatorAuth, q: string) {
      const c = await db.selectFrom('creators').select('id').where('user_id', '=', auth.userId).executeTakeFirst();
      if (!c) return { items: [] };
      const like = likePattern(q);
      const me = c.id;
      const [enq, people, brands, deals, collabs, content, invoices] = await Promise.all([
        db
          .selectFrom('brand_enquiry_creators as r')
          .innerJoin('brand_enquiries as e', 'e.id', 'r.enquiry_id')
          .select(['r.id', 'e.org_name as title', 'e.city as subtitle'])
          .where('r.creator_id', '=', me)
          .where('r.creator_status', '=', 'NEW')
          .where('e.org_name', 'ilike', like)
          .limit(8)
          .execute(),
        db
          .selectFrom('creators as p')
          .innerJoin('users as u', 'u.id', 'p.user_id')
          .select(['p.id', 'p.display_name as title', 'p.city as subtitle', 'p.slug'])
          .where('p.profile_status', '=', 'PUBLISHED')
          .where('u.status', '=', 'ACTIVE')
          .where('p.id', '<>', me)
          .where((eb) => eb.or([eb('p.display_name', 'ilike', like), eb('p.slug', 'ilike', like)]))
          .where(
            sql<boolean>`NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ${me} AND b.blocked_id = p.id)
                                                           OR (b.blocker_id = p.id AND b.blocked_id = ${me}))`
          )
          .limit(8)
          .execute(),
        db
          .selectFrom('brands')
          .select(['id', 'name as title', 'city as subtitle'])
          .where('creator_id', '=', me)
          .where('deleted_at', 'is', null)
          .where('name', 'ilike', like)
          .limit(8)
          .execute(),
        db
          .selectFrom('deals')
          .select(['id', 'title', 'stage as subtitle'])
          .where('creator_id', '=', me)
          .where('deleted_at', 'is', null)
          .where('title', 'ilike', like)
          .limit(8)
          .execute(),
        db
          .selectFrom('collaborations')
          .select(['id', 'title', 'status as subtitle'])
          .where('creator_id', '=', me)
          .where('title', 'ilike', like)
          .limit(8)
          .execute(),
        db
          .selectFrom('content_plan_items')
          .select(['id', 'title', 'stage as subtitle'])
          .where('creator_id', '=', me)
          .where('title', 'ilike', like)
          .limit(8)
          .execute(),
        db
          .selectFrom('invoices')
          .select(['id', sql<string>`coalesce(number, 'Draft')`.as('title'), 'client_name as subtitle'])
          .where('creator_id', '=', me)
          .where((eb) => eb.or([eb('number', 'ilike', like), eb('client_name', 'ilike', like)]))
          .limit(8)
          .execute(),
      ]);
      const items = [
        ...enq.map((r) => ({
          kind: 'ENQUIRY' as const,
          id: r.id,
          title: r.title,
          subtitle: r.subtitle,
          link: `/app/deals?inbox=${r.id}`,
        })),
        ...people.map((r) => ({
          kind: 'CREATOR' as const,
          id: r.id,
          title: r.title,
          subtitle: r.subtitle,
          link: `/app/network?creator=${r.slug}`,
        })),
        ...brands.map((r) => ({
          kind: 'BRAND' as const,
          id: r.id,
          title: r.title,
          subtitle: r.subtitle,
          link: `/app/brands?id=${r.id}`,
        })),
        ...deals.map((r) => ({
          kind: 'DEAL' as const,
          id: r.id,
          title: r.title,
          subtitle: r.subtitle,
          link: `/app/deals?deal=${r.id}`,
        })),
        ...collabs.map((r) => ({
          kind: 'COLLABORATION' as const,
          id: r.id,
          title: r.title,
          subtitle: r.subtitle,
          link: `/app/collaborations?id=${r.id}`,
        })),
        ...content.map((r) => ({
          kind: 'CONTENT' as const,
          id: r.id,
          title: r.title,
          subtitle: r.subtitle,
          link: `/app/planner?item=${r.id}`,
        })),
        ...invoices.map((r) => ({
          kind: 'INVOICE' as const,
          id: r.id,
          title: r.title,
          subtitle: r.subtitle,
          link: `/app/money?invoice=${r.id}`,
        })),
      ];
      return { items: items.slice(0, 8) };
    },
  };
}
export type AccountService = ReturnType<typeof createAccountService>;
