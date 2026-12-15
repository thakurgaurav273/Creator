// Helpers for the end-to-end scenarios: the stack's addresses, Mailpit, a staff API client, creator setup through
// the real HTTP flow, and psql for the two steps that need time to pass (scenario 5's deletion grace period).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { CONSENT_VERSION } from '@grovyn/contracts';

export const WEB = process.env.E2E_WEB ?? 'http://127.0.0.1:8080';
export const ADMIN = process.env.E2E_ADMIN ?? 'http://127.0.0.1:8082';
export const MAILPIT = process.env.E2E_MAILPIT ?? 'http://127.0.0.1:8025';
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const STATE = resolve(ROOT, '.e2e/staff.json');
export const PASSWORD = 'e2e-long-unusual-passphrase-01';

/** A short unique suffix for names and emails in this run. */
export const uid = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs one SQL statement as the database superuser in the compose postgres container. */
export function psql(statement: string): string {
  return execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'postgres', '-d', 'grovyn', '-tAq', '-c', statement],
    { cwd: ROOT, encoding: 'utf8' }
  ).trim();
}

interface MailSummary {
  ID: string;
  Subject: string;
  Created: string;
}
/** Waits for the newest email to an address whose subject contains `subject`, and returns its text. */
export async function waitForMail(to: string, subject: string, timeoutMs = 90_000): Promise<{ subject: string; text: string }> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=50`);
    const found = ((await res.json()) as { messages: MailSummary[] }).messages
      .filter((m) => m.Subject.includes(subject))
      .sort((a, b) => b.Created.localeCompare(a.Created))[0];
    if (found) {
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${found.ID}`)).json()) as { Text: string };
      return { subject: found.Subject, text: msg.Text };
    }
    await sleep(1000);
  }
  throw new Error(`no email to ${to} with "${subject}" within ${timeoutMs} ms`);
}
/** The token of the first link in an email that points at `path` (e.g. /claim). */
export function tokenFrom(text: string, path: string): string {
  const m = new RegExp(path.replace(/\//g, '\\/') + '\\?token=([^\\s"<>)]+)').exec(text);
  if (!m) throw new Error(`no ${path} link in the email`);
  return decodeURIComponent(m[1]!);
}

export interface Api {
  ctx: APIRequestContext;
  get: (path: string) => Promise<{ status: number; body: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
  post: (path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
  put: (path: string, body?: unknown) => Promise<{ status: number; body: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
  patch: (path: string, body?: unknown) => Promise<{ status: number; body: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
/** A cookie-keeping API client for one origin that sends the CSRF token and Origin header on writes. */
export async function api(origin: string, storageState?: string): Promise<Api> {
  const ctx = await request.newContext({ baseURL: origin, ...(storageState ? { storageState } : {}) });
  const csrf = ((await (await ctx.get('/api/v1/auth/csrf')).json()) as { csrfToken: string }).csrfToken;
  const read = async (r: Awaited<ReturnType<APIRequestContext['get']>>) => {
    const t = await r.text();
    let body: unknown = t;
    try {
      body = t ? JSON.parse(t) : null;
    } catch {
      /* not JSON */
    }
    return { status: r.status(), body };
  };
  const headers = { 'X-CSRF-Token': csrf, Origin: origin, 'X-Requested-With': 'grovyn-e2e' };
  return {
    ctx,
    get: async (p) => read(await ctx.get(p)),
    post: async (p, data, extra) => read(await ctx.post(p, { data: data ?? {}, headers: { ...headers, ...extra } })),
    put: async (p, data) => read(await ctx.put(p, { data: data ?? {}, headers })),
    patch: async (p, data) => read(await ctx.patch(p, { data: data ?? {}, headers })),
  };
}

/** The staff session created by setup.ts (a super admin enrolled with 2FA). */
export function staff(): Promise<Api> {
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as { storageState: string };
  return api(ADMIN, state.storageState);
}

/** Staff approve an application by its reference (rubric ticked first, as the console does). */
export async function approveApplication(s: Api, reference: string) {
  let item: { id: string } | undefined;
  for (let i = 0; i < 20 && !item; i++) {
    item = ((await s.get('/api/v1/admin/applications?tab=NEW')).body.items as { id: string; reference: string }[]).find(
      (x) => x.reference === reference
    );
    if (!item) await sleep(1000);
  }
  if (!item) throw new Error('application ' + reference + ' is not in the review queue');
  const detail = (await s.get(`/api/v1/admin/applications/${item.id}`)).body;
  const ticked = await s.put(`/api/v1/admin/applications/${item.id}/rubric`, {
    version: detail.version,
    checked: Object.fromEntries((detail.rubric as { key: string }[]).map((r) => [r.key, true])),
  });
  expect(ticked.status).toBe(200);
  const approved = await s.post(`/api/v1/admin/applications/${item.id}/approve`, {
    version: ticked.body.version,
    note: '',
  });
  expect(approved.status, JSON.stringify(approved.body)).toBe(200);
}

/** Staff approve a creator's profile that is waiting for its first review. */
export async function approveProfile(s: Api, slug: string) {
  const list = (await s.get('/api/v1/admin/profiles?status=IN_REVIEW')).body.items as {
    id: string;
    slug: string;
  }[];
  const p = list.find((x) => x.slug === slug);
  if (!p) throw new Error('profile ' + slug + ' is not waiting for review');
  const detail = (await s.get(`/api/v1/admin/profiles/${p.id}`)).body as { version: number };
  const ok = await s.post(`/api/v1/admin/profiles/${p.id}/approve`, { version: detail.version });
  expect(ok.status, JSON.stringify(ok.body)).toBe(200);
}

export interface Creator {
  name: string;
  email: string;
  password: string;
  slug: string;
  profileId: string;
  client: Api;
}
/**
 * A creator through the real HTTP flow: apply, confirm the email from Mailpit, staff approval, claim from the
 * approval email. With `publish`, also a headline and one piece of work, publication and the staff review.
 */
export async function newCreator(name: string, opts: { publish?: boolean } = {}): Promise<Creator> {
  const id = uid();
  const email = `e2e.${id}@example.com`;
  const visitor = await api(WEB);
  const submissionId = 'e2e-' + id;
  const submitted = await visitor.post(
    '/api/v1/public/applications',
    {
      submissionId,
      fullName: name,
      email,
      category: 'Food and Culinary',
      location: 'Raipur, Chhattisgarh',
      city: 'Raipur',
      instagram: '@' + name.toLowerCase().replace(/[^a-z]/g, ''),
      otherLink: null,
      intro: 'Home recipes and street food from Raipur.',
      phone: '9876543210',
      ageConfirmed: true,
      consentVersion: CONSENT_VERSION,
      website_hp: '',
      source: 'landing',
    },
    { 'Idempotency-Key': submissionId }
  );
  expect(submitted.status, JSON.stringify(submitted.body)).toBe(201);
  const confirm = await waitForMail(email, 'Confirm');
  expect(
    (await visitor.post('/api/v1/public/applications/confirm-email', { token: tokenFrom(confirm.text, '/apply/confirm') }))
      .status
  ).toBe(200);
  const s = await staff();
  await approveApplication(s, submitted.body.reference);
  const approval = await waitForMail(email, 'approved');
  const client = await api(WEB);
  const claimed = await client.post('/api/v1/auth/claim', { token: tokenFrom(approval.text, '/claim'), password: PASSWORD });
  expect(claimed.status, JSON.stringify(claimed.body)).toBe(201);
  // Writes need the CSRF token of the new session.
  const me = await api(WEB, await saveState(client.ctx));
  const profile = (await me.get('/api/v1/me/profile')).body as { id: string; slug: string; version: number };
  if (opts.publish) {
    const patched = await me.patch('/api/v1/me/profile', {
      version: profile.version,
      headline: 'Home recipes and street food from Raipur',
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(
      (await me.post('/api/v1/me/portfolio', { kind: 'LINK', title: 'Raipur street food walk', url: 'https://example.com/walk' }))
        .status
    ).toBe(201);
    const ob = (await me.get('/api/v1/me/onboarding')).body as { consentVersion: string };
    const pub = await me.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: ob.consentVersion });
    expect(pub.status, JSON.stringify(pub.body)).toBe(200);
    await approveProfile(s, profile.slug);
  }
  return { name, email, password: PASSWORD, slug: profile.slug, profileId: profile.id, client: me };
}

/** Saves a request context's cookies to a file (so another context can reuse the session). */
async function saveState(ctx: APIRequestContext): Promise<string> {
  const file = resolve(ROOT, '.e2e/state-' + uid() + '.json');
  await ctx.storageState({ path: file });
  return file;
}

/** Signs in through the login page. */
export async function signIn(page: Page, email: string, password: string = PASSWORD) {
  await page.goto('/login');
  await page.locator('#lg1').fill(email);
  await page.locator('#lg2').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app\/today/);
}

/** Waits for the workspace toast to show a message. */
export async function toast(page: Page, text: string | RegExp) {
  await expect(page.locator('#toast')).toContainText(text);
}
