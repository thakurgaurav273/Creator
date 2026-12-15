// Global setup: one super admin for the run, created through the real flow (bootstrap CLI invitation → accept →
// 2FA setup → enroll). Its signed-in session is saved for the scenarios' staff steps.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { generate } from 'otplib';
import { ADMIN, api, psql, ROOT, STATE, uid, WEB } from './lib';

export default async function setup() {
  for (const [name, url] of [
    ['web', WEB + '/api/v1/auth/session'],
    ['admin', ADMIN + '/api/v1/auth/csrf'],
  ] as const) {
    const ok = await fetch(url).then((r) => r.ok, () => false);
    if (!ok) throw new Error(`The ${name} app is not reachable at ${url}. Start the stack: docker compose up -d --build --wait`);
  }
  mkdirSync(resolve(ROOT, '.e2e'), { recursive: true });
  // Every scenario comes from this one machine's IP address. Repeated local runs would hit the per-IP limits for
  // applications and logins (which are working as designed), so a run starts from empty counters. Local stack only.
  psql('DELETE FROM rate_limit_buckets');
  const email = `e2e.staff.${uid()}@example.com`;
  const out = execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'api', 'node', 'dist/cli/bootstrap-admin.js', '--email', email, '--name', 'E2E Admin', '--roles', 'SUPER_ADMIN', '--allow-additional'],
    { cwd: ROOT, encoding: 'utf8' }
  );
  const token = /token=([^\s]+)/.exec(out)?.[1];
  if (!token) throw new Error('bootstrap-admin printed no invitation link:\n' + out);
  const s = await api(ADMIN);
  const password = 'e2e-staff-' + uid() + '-passphrase';
  const accepted = await s.post('/api/v1/admin/auth/invite/accept', { token: decodeURIComponent(token), password });
  if (accepted.status !== 200) throw new Error('invite accept ' + accepted.status + ' ' + JSON.stringify(accepted.body));
  const setupRes = await s.post('/api/v1/admin/auth/mfa/setup');
  const secret = setupRes.body.secret as string;
  const enrollCode = await generate({ secret });
  const enrolled = await s.post('/api/v1/admin/auth/mfa/enroll', { code: enrollCode });
  if (enrolled.status !== 200) throw new Error('enroll ' + enrolled.status + ' ' + JSON.stringify(enrolled.body));
  const storageState = resolve(ROOT, '.e2e/staff-session.json');
  await s.ctx.storageState({ path: storageState });
  // The password and 2FA secret are kept for the console scenario, which signs in through the real sign-in screens.
  writeFileSync(STATE, JSON.stringify({ email, password, secret, enrollCode, storageState }));
}
