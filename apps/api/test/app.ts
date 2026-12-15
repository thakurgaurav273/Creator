import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { CONSENT_VERSION } from '@grovyn/contracts';
import type express from 'express';
import { generate } from 'otplib';
import request from 'supertest';
import { createApp, type Services } from '../src/app';
import type { SecurityConfig } from '../src/config';
import type { ServiceDeps } from '../src/deps';
import type { Db } from '../src/db/pool';
import { seedReference } from '../src/db/seeds/reference';
import { jobHandlers } from '../src/jobs/handlers';
import { JobRunner } from '../src/jobs/runner';
import { loadPasswordPolicy } from '../src/modules/auth/passwords';
import type { EmailSender, OutgoingEmail } from '../src/modules/email/senders';
import { createReferenceRepo } from '../src/modules/reference/repo';
import { createReferenceService } from '../src/modules/reference/service';
import { createMemoryStorage, type MemoryStorage } from '../src/lib/storage';
import { sessionConfigOf, wireServices } from '../src/wire';
import { silentLogger, type TestDatabase } from './db';

// A complete API on a fresh test database, with an email sender that records what would be sent and a worker
// that the test drains on demand. Test data is obviously synthetic (BUILD_SPEC §18): "Test Creator 001",
// example.com addresses.

export const APP_ORIGIN = 'https://creator.test';
export const ADMIN_ORIGIN = 'https://console.test';

export function testSecurity(): SecurityConfig {
  return {
    APP_ORIGIN,
    ADMIN_ORIGIN,
    ENCRYPTION_KEYS: new Map([['t1', randomBytes(32)]]),
    ENCRYPTION_ACTIVE_KEY_ID: 't1',
    HASH_KEY: randomBytes(32).toString('base64'),
    SUPPORT_EMAIL: 'support@example.com',
  };
}

export interface CapturedEmail extends OutgoingEmail {
  template?: string;
}

export function captureSender(): EmailSender & { sent: CapturedEmail[]; failNext: number } {
  const s = {
    name: 'test' as const,
    delivers: true,
    sent: [] as CapturedEmail[],
    failNext: 0,
    async send(e: OutgoingEmail) {
      if (s.failNext > 0) {
        s.failNext--;
        throw new Error('provider unavailable (test)');
      }
      s.sent.push(e);
      return { messageId: `test-${s.sent.length}` };
    },
  };
  return s;
}

/** The token in the first link to `path` in an email body. */
export function tokenFrom(email: { text: string } | undefined, path: string): string {
  if (!email) throw new Error('no email');
  const m = email.text.match(new RegExp(`https?://[^\\s]*${path.replace(/[/#]/g, '\\$&')}[^\\s]*[?&]token=([A-Za-z0-9_%-]+)`));
  if (!m?.[1]) throw new Error(`no ${path} link in email:\n${email.text}`);
  return decodeURIComponent(m[1]);
}

export interface TestApp {
  app: express.Express;
  db: Db;
  services: Services;
  deps: ServiceDeps;
  mail: ReturnType<typeof captureSender>;
  /** In-memory object storage standing in for the bucket. */
  storage: MemoryStorage;
  /** Runs queued jobs until none are ready. */
  drain(): Promise<void>;
  /** Moves the TOTP clock (seconds). */
  advanceTotp(seconds: number): void;
  totpNow(): number;
}

export async function createTestApp(t: TestDatabase): Promise<TestApp> {
  await t.migrateUp();
  await seedReference(t.migratorDb());
  const db = t.runtimeDb();
  const security = testSecurity();
  let offset = 0;
  const totpNow = () => Date.now() + offset * 1000;
  const storage = createMemoryStorage();
  const { services, authResolver, deps } = wireServices({
    db,
    security,
    passwords: loadPasswordPolicy(resolve(import.meta.dirname, '../data')),
    sessions: sessionConfigOf({
      COOKIE_SECURE: false,
      CREATOR_SESSION_IDLE_DAYS: 30,
      CREATOR_SESSION_MAX_DAYS: 90,
      STAFF_SESSION_IDLE_MINUTES: 30,
      STAFF_SESSION_MAX_HOURS: 12,
    }),
    totpNow,
    storage,
  });
  const app = createApp({
    config: {
      APP_VERSION: 'test',
      CORS_ORIGINS: [],
      // Each test client sends its own X-Forwarded-For, so per-IP limits do not leak between tests.
      TRUST_PROXY_HOPS: 1,
      BODY_LIMIT_KB: 100,
      COOKIE_SECURE: false,
      APP_ORIGIN,
      ADMIN_ORIGIN,
      HASH_KEY: security.HASH_KEY,
    },
    logger: silentLogger,
    checks: { database: async () => true, migrationsUpToDate: async () => true },
    reference: createReferenceService(createReferenceRepo(db)),
    services,
    authResolver,
  });
  const mail = captureSender();
  const runner = new JobRunner({
    db,
    handlers: jobHandlers({ db, ring: deps.ring, sender: mail, emailFrom: 'Grovyn <no-reply@example.com>', supportEmail: 'support@example.com', admission: services.admission, storage, reminders: services.money.reminders, network: services.network.network, notifications: services.notifications, privacy: services.privacy }),
    workerId: 'test-worker',
    logger: silentLogger,
    batchSize: 50,
    lockTimeoutS: 600,
  });
  return {
    app,
    db,
    services,
    deps,
    mail,
    storage,
    drain: async () => {
      while ((await runner.runOnce()) > 0);
    },
    advanceTotp: (s) => {
      offset += s;
    },
    totpNow,
  };
}

export const randomIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join('.')}`;

/** A browser-like client: keeps cookies, sends the CSRF token on every write, and has its own IP address. */
export async function browser(app: express.Express, origin: string = APP_ORIGIN, ip: string = randomIp()) {
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf').set('X-Forwarded-For', ip)).body.csrfToken as string;
  const write = (m: 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: unknown) =>
    agent[m](path).set('X-CSRF-Token', csrf).set('Origin', origin).set('X-Forwarded-For', ip).send(body as object);
  return {
    agent,
    csrf,
    ip,
    get: (path: string) => agent.get(path).set('X-Forwarded-For', ip),
    post: write('post'),
    put: write('put'),
    patch: write('patch'),
    delete: write('delete'),
  };
}
export type Browser = Awaited<ReturnType<typeof browser>>;

let n = 0;
/** A valid landing-form payload with a unique email and submissionId. */
export function applicationPayload(over: Record<string, unknown> = {}) {
  n++;
  const id = `${Date.now().toString(36)}-${n}-${randomBytes(3).toString('hex')}`;
  return {
    submissionId: `sub-${id}`,
    fullName: `Test Creator ${String(n).padStart(3, '0')}`,
    email: `test.creator.${id}@example.com`,
    category: 'Food and Culinary',
    location: 'Raipur, Chhattisgarh',
    city: 'Raipur',
    instagram: '@test.creator',
    otherLink: null,
    intro: 'Home recipes from Raipur.',
    phone: '9876543210',
    ageConfirmed: true,
    consentVersion: CONSENT_VERSION,
    website_hp: '',
    source: 'landing',
    ...over,
  };
}

export const totp = (secret: string, nowMs: number) => generate({ secret, epoch: Math.floor(nowMs / 1000) });

/**
 * Creates an ACTIVE staff member through the real flow (invite → accept → MFA setup → enroll) and returns a signed
 * in console client. Each code uses a later 30-second window.
 */
export async function staffMember(t: TestApp, roles: string[] = ['SUPER_ADMIN'], name = 'Test Staff 001') {
  const email = `staff.${randomBytes(4).toString('hex')}@example.com`;
  const { acceptUrl } = await t.services.staff.invite({ email, name, roles: roles as never, invitedBy: null });
  const token = decodeURIComponent(acceptUrl.split('token=')[1] as string);
  const c = await browser(t.app, ADMIN_ORIGIN);
  const password = 'staff-' + randomBytes(8).toString('hex');
  const accepted = await c.post('/api/v1/admin/auth/invite/accept', { token, password });
  if (accepted.status !== 200) throw new Error(`invite accept ${accepted.status} ${JSON.stringify(accepted.body)}`);
  const setup = await c.post('/api/v1/admin/auth/mfa/setup');
  const secret = setup.body.secret as string;
  t.advanceTotp(30);
  const enrolled = await c.post('/api/v1/admin/auth/mfa/enroll', { code: await totp(secret, t.totpNow()) });
  if (enrolled.status !== 200) throw new Error(`enroll ${enrolled.status} ${JSON.stringify(enrolled.body)}`);
  return { client: c, email, password, secret, userId: enrolled.body.id as string };
}

/**
 * A creator who applied, was approved and claimed the account, through the real HTTP flow. Returns their signed-in
 * client. Pass a staff client to reuse one (creating staff members is the slow part).
 */
export async function claimedCreator(t: TestApp, staff?: Browser, over: Record<string, unknown> = {}) {
  const reviewer = staff ?? (await staffMember(t, ['REVIEWER'])).client;
  const applicant = await browser(t.app);
  const form = applicationPayload(over);
  const submitted = await applicant.post('/api/v1/public/applications', form).set('Idempotency-Key', form.submissionId);
  if (submitted.status !== 201) throw new Error(`apply ${submitted.status} ${JSON.stringify(submitted.body)}`);
  await t.drain();
  const received = [...t.mail.sent].reverse().find((m) => m.to === form.email);
  await applicant.post('/api/v1/public/applications/confirm-email', { token: tokenFrom(received, '/apply/confirm') });
  const app = await t.db.selectFrom('applications').select(['id', 'version']).where('email', '=', form.email).executeTakeFirstOrThrow();
  const approved = await reviewer.post(`/api/v1/admin/applications/${app.id}/approve`, { version: app.version, note: 'Approved in a test.' });
  if (approved.status !== 200) throw new Error(`approve ${approved.status} ${JSON.stringify(approved.body)}`);
  await t.drain();
  const approval = [...t.mail.sent].reverse().find((m) => m.to === form.email && m.subject.includes('approved'));
  const client = await browser(t.app);
  const password = 'a-long-unusual-passphrase-001';
  const claimed = await client.post('/api/v1/auth/claim', { token: tokenFrom(approval, '/claim'), password });
  if (claimed.status !== 201) throw new Error(`claim ${claimed.status} ${JSON.stringify(claimed.body)}`);
  const userId = claimed.body.user.id as string;
  return { client, email: form.email, password, userId, form, reviewer };
}

/**
 * A creator with a published profile, through the real flow: claim, profile fields, one featured work, one social,
 * publish with consent, staff approval. `patch` goes into PATCH /me/profile (e.g. districtSlug, primaryCategory).
 */
export async function publishedCreator(
  t: TestApp,
  staff: Browser,
  o: { name?: string; handle?: string; patch?: Record<string, unknown> } = {}
) {
  const c = await claimedCreator(t, staff, o.name ? { fullName: o.name } : {});
  const onboarding = (await c.client.get('/api/v1/me/onboarding')).body as { consentVersion: string };
  let profile = (await c.client.get('/api/v1/me/profile')).body as { id: string; slug: string; version: number };
  const patched = await c.client.patch('/api/v1/me/profile', { version: profile.version, headline: 'Creator in Chhattisgarh', ...o.patch });
  if (patched.status !== 200) throw new Error(`profile ${patched.status} ${JSON.stringify(patched.body)}`);
  profile = patched.body;
  await c.client.post('/api/v1/me/portfolio', { kind: 'REEL', title: 'First reel', url: 'https://example.com/reel/1', isFeatured: true });
  const handle = o.handle ?? `@creator.${randomBytes(3).toString('hex')}`;
  await c.client.post('/api/v1/me/socials', { platform: 'instagram', handle, url: `https://instagram.com/${handle.slice(1)}` });
  const pub = await c.client.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: onboarding.consentVersion });
  if (pub.status !== 200) throw new Error(`publish ${pub.status} ${JSON.stringify(pub.body)}`);
  const live = await staff.post(`/api/v1/admin/profiles/${profile.id}/approve`, { version: pub.body.version });
  if (live.status !== 200) throw new Error(`approve profile ${live.status} ${JSON.stringify(live.body)}`);
  return { ...c, profileId: profile.id, slug: profile.slug, handle };
}

/** A real test image: a PNG of the given size (default 640×480). */
export async function testImage(width = 640, height = 480, format: 'png' | 'jpeg' = 'png'): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  const img = sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } });
  return format === 'png' ? img.png().toBuffer() : img.jpeg().withExif({ IFD0: { Copyright: 'Test', Artist: 'Test Creator' } }).toBuffer();
}
