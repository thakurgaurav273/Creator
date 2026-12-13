// Scenario 1 up to login against a running stack (docker compose), through the web and admin proxies, with real
// email via Mailpit. Usage (from apps/api, stack running):
//   ADMIN_INVITE_URL="$(docker compose run --rm api node dist/cli/bootstrap-admin.js ... | tail -1)" \
//   pnpm exec tsx scripts/smoke-scenario1.ts
// Env: WEB (default http://127.0.0.1:8080), ADMIN (http://127.0.0.1:8082), MAILPIT (http://127.0.0.1:8025),
// ADMIN_INVITE_URL (required). Creates obviously synthetic test data only.
import { randomBytes } from 'node:crypto';
import { generate } from 'otplib';

const WEB = process.env.WEB ?? 'http://127.0.0.1:8080';
const ADMIN = process.env.ADMIN ?? 'http://127.0.0.1:8082';
const MAILPIT = process.env.MAILPIT ?? 'http://127.0.0.1:8025';
const INVITE = process.env.ADMIN_INVITE_URL;
if (!INVITE) throw new Error('ADMIN_INVITE_URL is required');

class Client {
  private cookies = new Map<string, string>();
  private csrf = '';
  constructor(private readonly origin: string) {}
  private store(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair = ''] = c.split(';');
      const i = pair.indexOf('=');
      const v = pair.slice(i + 1);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) || v === '') this.cookies.delete(pair.slice(0, i));
      else this.cookies.set(pair.slice(0, i), v);
    }
  }
  async call(method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
    if (method !== 'GET' && !this.csrf) {
      const r = await this.call('GET', '/api/v1/auth/csrf');
      this.csrf = String(r.body.csrfToken);
    }
    const res = await fetch(this.origin + path, {
      method,
      headers: {
        Accept: 'application/json',
        Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'X-CSRF-Token': this.csrf, Origin: this.origin } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.store(res);
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  }
}

function expect(cond: unknown, what: string, detail?: unknown): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${what}`, detail ?? '');
    process.exit(1);
  }
  console.warn(`ok   ${what}`);
}

/** Waits for an email to `to` whose subject contains `subject`, and returns the token in its link to `path`. */
async function tokenFromMail(to: string, subject: string, path: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}" subject:"${subject}"`)}`)).json()) as {
      messages: { ID: string }[];
    };
    const id = r.messages[0]?.ID;
    if (id) {
      const m = (await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as { Text: string };
      const match = m.Text.match(new RegExp(`${path.replace(/[/#?]/g, '\\$&')}[^\\s]*[?&]token=([A-Za-z0-9_%-]+)`));
      if (match?.[1]) return decodeURIComponent(match[1]);
      throw new Error(`no ${path} link in "${subject}" email`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no "${subject}" email for ${to}`);
}

const id = randomBytes(4).toString('hex');
const email = `smoke.creator.${id}@example.com`;

// 1. Staff: accept the bootstrap invitation, set up the authenticator.
const staff = new Client(ADMIN);
const inviteToken = decodeURIComponent(INVITE.split('token=')[1] ?? '');
const staffPassword = `smoke-staff-${randomBytes(6).toString('hex')}`;
expect((await staff.call('POST', '/api/v1/admin/auth/invite/accept', { token: inviteToken, password: staffPassword })).status === 200, 'staff accepts invitation');
const setup = await staff.call('POST', '/api/v1/admin/auth/mfa/setup');
const secret = String(setup.body.secret);
const enrolled = await staff.call('POST', '/api/v1/admin/auth/mfa/enroll', { code: await generate({ secret }) });
expect(enrolled.status === 200, 'staff enrolls authenticator (MFA on)', enrolled.body);

// 2. Applicant: apply through the web proxy, confirm the email from Mailpit.
const applicant = new Client(WEB);
const submitted = await applicant.call('POST', '/api/v1/public/applications', {
  submissionId: `smoke-${id}`,
  fullName: 'Smoke Test Creator 001',
  email,
  category: 'Photography',
  location: 'Durg, Chhattisgarh',
  city: 'Bhilai',
  instagram: '@smoke.test',
  otherLink: null,
  intro: null,
  phone: null,
  ageConfirmed: true,
  consentVersion: '2026-11-v1',
  website_hp: '',
  source: 'landing',
});
expect(submitted.status === 201, 'application submitted (201)', submitted.body);
const reference = String(submitted.body.reference);
const confirmToken = await tokenFromMail(email, 'Confirm your email', '/apply/confirm');
expect((await applicant.call('POST', '/api/v1/public/applications/confirm-email', { token: confirmToken })).status === 200, 'email confirmed from the Mailpit link');

// 3. Staff approves through the admin proxy.
const list = await staff.call('GET', `/api/v1/admin/applications?tab=NEW&q=${reference}`);
const item = (list.body.items as { id: string; version: number }[] | undefined)?.[0];
expect(item, 'application in the review queue', list.body);
const approved = await staff.call('POST', `/api/v1/admin/applications/${item.id}/approve`, { version: item.version, note: 'Smoke test approval.' });
expect(approved.status === 200 && approved.body.state === 'APPROVED', 'approved and admitted', approved.body);

// 4. Claim from the approval email, then sign in again from a fresh client.
const claimToken = await tokenFromMail(email, 'approved', '/claim');
const password = `smoke-creator-${randomBytes(6).toString('hex')}`;
const claimed = await applicant.call('POST', '/api/v1/auth/claim', { token: claimToken, password });
expect(claimed.status === 201, 'account claimed (signed in)', claimed.body);
const device = new Client(WEB);
expect((await device.call('GET', '/api/v1/me')).status === 401, 'new device is signed out');
const login = await device.call('POST', '/api/v1/auth/login', { email, password });
expect(login.status === 200, 'creator logs in', login.body);
const me = await device.call('GET', '/api/v1/me');
const app = me.body.application as { reference: string; state: string } | null;
expect(me.status === 200 && app?.reference === reference && app.state === 'ACTIVATED', 'GET /me shows the activated application', me.body);
console.warn(`\nscenario 1 (up to login) passed for ${reference}`);
