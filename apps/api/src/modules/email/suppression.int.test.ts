import { createHmac, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationPayload, browser, createTestApp, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';
import { suppressionFor, unsubscribeUrl } from './suppression';

// Bounce, complaint and unsubscribe handling (ADR-022): a signed provider event suppresses the address, an unsubscribe
// link suppresses only non-essential email, and bad signatures change nothing.

let t: TestDatabase;
let a: TestApp;
const key = randomBytes(32);
const secret = 'whsec_' + key.toString('base64');

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  a.services.emailEvents.webhookSecret = secret;
});
afterAll(async () => t?.drop());

const post = (id: string, evt: unknown, over: { ts?: number; sign?: boolean } = {}) => {
  const raw = JSON.stringify(evt);
  const ts = over.ts ?? Math.floor(Date.now() / 1000);
  const sig = 'v1,' + createHmac('sha256', key).update(`${id}.${ts}.${raw}`).digest('base64');
  return request(a.app)
    .post('/api/v1/webhooks/resend')
    .set('Content-Type', 'application/json')
    .set('svix-id', id)
    .set('svix-timestamp', String(ts))
    .set('svix-signature', over.sign === false ? 'v1,AAAA' : sig)
    .send(raw);
};

/** Submits an application so an email is logged, marks it as sent through Resend, and returns the log row. */
async function sentEmail(providerId: string) {
  const b = await browser(a.app);
  const res = await b.post('/api/v1/public/applications', applicationPayload());
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await a.drain();
  const row = await t
    .migratorDb()
    .updateTable('email_log')
    .set({ provider: 'resend', provider_message_id: providerId })
    .where('id', '=', (await t.migratorDb().selectFrom('email_log').select('id').orderBy('created_at', 'desc').limit(1).executeTakeFirstOrThrow()).id)
    .returning(['id', 'to_hash'])
    .executeTakeFirstOrThrow();
  return row;
}

describe('Resend webhook', () => {
  it('rejects a bad signature and changes nothing', async () => {
    const row = await sentEmail('re_bad_sig');
    const res = await post('msg_1', { type: 'email.bounced', data: { email_id: 're_bad_sig' } }, { sign: false });
    expect(res.status).toBe(401);
    expect(await suppressionFor(a.db, row.to_hash, 'password_reset')).toBeNull();
  });

  it('rejects an old timestamp', async () => {
    await sentEmail('re_old');
    const res = await post('msg_2', { type: 'email.bounced', data: { email_id: 're_old' } }, { ts: Math.floor(Date.now() / 1000) - 3600 });
    expect(res.status).toBe(401);
  });

  it('a bounce marks the email and suppresses all email to the address', async () => {
    const row = await sentEmail('re_bounce');
    const res = await post('msg_3', { type: 'email.bounced', data: { email_id: 're_bounce' } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ result: 'applied' });
    const log = await a.db.selectFrom('email_log').select('status').where('id', '=', row.id).executeTakeFirstOrThrow();
    expect(log.status).toBe('BOUNCED');
    expect(await suppressionFor(a.db, row.to_hash, 'password_reset')).toBe('BOUNCED');
    // Replaying the same event is harmless.
    expect((await post('msg_3', { type: 'email.bounced', data: { email_id: 're_bounce' } })).status).toBe(200);
  });

  it('a complaint suppresses too; other events and unknown ids are acknowledged and ignored', async () => {
    const row = await sentEmail('re_spam');
    expect((await post('msg_4', { type: 'email.complained', data: { email_id: 're_spam' } })).body).toEqual({ result: 'applied' });
    expect(await suppressionFor(a.db, row.to_hash, 'notification')).toBe('COMPLAINED');
    expect((await post('msg_5', { type: 'email.delivered', data: { email_id: 're_spam' } })).body).toEqual({ result: 'ignored' });
    expect((await post('msg_6', { type: 'email.bounced', data: { email_id: 'nobody' } })).body).toEqual({ result: 'unknown_email' });
  });

  it('answers 404 when no secret is configured', async () => {
    a.services.emailEvents.webhookSecret = undefined;
    expect((await post('msg_7', { type: 'email.bounced', data: {} })).status).toBe(404);
    a.services.emailEvents.webhookSecret = secret;
  });
});

describe('unsubscribe', () => {
  const link = (hash: Buffer) => {
    const u = new URL(unsubscribeUrl('https://creator.test', a.deps.hashKey, hash));
    return u.pathname + u.search;
  };

  it('shows a confirm page on GET without changing anything, and unsubscribes on POST (no CSRF cookie needed)', async () => {
    const hash = randomBytes(32);
    const path = link(hash);
    const page = await request(a.app).get(path);
    expect(page.status).toBe(200);
    expect(page.text).toContain('<form method="post"');
    expect(await suppressionFor(a.db, hash, 'notification')).toBeNull();

    const done = await request(a.app).post(path);
    expect(done.status).toBe(200);
    expect(done.text).toContain('unsubscribed');
    expect(await suppressionFor(a.db, hash, 'notification')).toBe('UNSUBSCRIBED');
    // Essential email still goes out.
    expect(await suppressionFor(a.db, hash, 'password_reset')).toBeNull();
    // Doing it twice is harmless.
    expect((await request(a.app).post(path)).status).toBe(200);
  });

  it('refuses a link whose signature does not match the address', async () => {
    const hash = randomBytes(32);
    const forged = new URL('https://x.test' + link(hash));
    forged.searchParams.set('h', randomBytes(32).toString('hex'));
    const res = await request(a.app).post(forged.pathname + forged.search);
    expect(res.status).toBe(400);
    expect(await suppressionFor(a.db, hash, 'notification')).toBeNull();
  });
});
