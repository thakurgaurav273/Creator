// Scenario 7: the flows 1–6 leave out. Password reset and email change from their emailed links, the applicant's
// "more information" and rejection loop, and a correction request from the workspace.
import { expect, test } from '@playwright/test';
import { CONSENT_VERSION } from '@grovyn/contracts';
import { api, newCreator, signIn, staff, toast, tokenFrom, uid, waitForMail, WEB } from './lib';

const NEW_PASSWORD = 'e2e-another-unusual-passphrase-02';

test('reset a forgotten password, then change the email and ask for a correction', async ({ page }) => {
  const c = await newCreator('Reset Creator ' + uid());

  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await page.locator('#fp1').fill(c.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('a reset link is on its way');
  const reset = await waitForMail(c.email, 'Reset your Grovyn password');
  const resetUrl = '/reset-password?token=' + encodeURIComponent(tokenFrom(reset.text, '/reset-password'));
  await page.goto(resetUrl);
  await page.locator('#pw1').fill(NEW_PASSWORD);
  await page.locator('#pw2').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByRole('status')).toContainText('Your password was changed');

  // The link works once, and the old password is refused.
  await page.goto(resetUrl);
  await page.locator('#pw1').fill(NEW_PASSWORD);
  await page.locator('#pw2').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByRole('alert')).toContainText('expired or was already used');
  await page.goto('/login');
  await page.locator('#lg1').fill(c.email);
  await page.locator('#lg2').fill(c.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).not.toBeEmpty();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, c.email, NEW_PASSWORD);

  const newEmail = `e2e.changed.${uid()}@example.com`;
  await page.goto('/app/settings');
  await page.getByRole('button', { name: 'Change email' }).click();
  await page.locator('#ce1').fill(newEmail);
  await page.locator('#ce2').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Send confirmation link' }).click();
  await toast(page, 'Check ' + newEmail);
  const change = await waitForMail(newEmail, 'Confirm your new email');
  await page.goto('/confirm-email?token=' + encodeURIComponent(tokenFrom(change.text, '/confirm-email')));
  const confirmButton = page.getByRole('button', { name: /Confirm/ });
  if (await confirmButton.isVisible().catch(() => false)) await confirmButton.click();
  await waitForMail(c.email, 'email address was changed');
  await page.context().clearCookies();
  await signIn(page, newEmail, NEW_PASSWORD);

  await page.goto('/app/settings?tab=data');
  await page.getByRole('button', { name: 'Request a correction' }).click();
  const details = 'My city should read Bilaspur, not Raipur. Ref ' + uid();
  await page.locator('#pc1').fill(details);
  await page.getByRole('button', { name: 'Send request' }).click();
  await toast(page, 'Request sent');
  const s = await staff();
  const queue = await s.get('/api/v1/admin/privacy-requests');
  // The queue masks the address, so the request is found by its own words.
  expect(JSON.stringify(queue.body)).toContain(details);
});

test('an applicant is asked for more information, answers, and is then turned down', async ({ page }) => {
  const id = uid();
  const email = `e2e.s7.${id}@example.com`;
  const visitor = await api(WEB);
  const submissionId = 'e2e7-' + id;
  const submitted = await visitor.post(
    '/api/v1/public/applications',
    {
      submissionId,
      fullName: 'Loop Applicant ' + id,
      email,
      category: 'Photography',
      location: 'Raipur, Chhattisgarh',
      city: 'Raipur',
      instagram: '@loopapplicant',
      otherLink: null,
      intro: 'Portraits and street photography from Raipur.',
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
  await page.goto('/apply/confirm?token=' + encodeURIComponent(tokenFrom(confirm.text, '/apply/confirm')));
  const confirmButton = page.getByRole('button', { name: /Confirm/ });
  if (await confirmButton.isVisible().catch(() => false)) await confirmButton.click();

  const s = await staff();
  const find = async () => {
    for (const tab of ['NEW', 'REVIEW', 'INFO']) {
      const list = (await s.get('/api/v1/admin/applications?tab=' + tab)).body.items as { id: string; reference: string }[];
      const hit = list?.find((x) => x.reference === submitted.body.reference);
      if (hit) return (await s.get('/api/v1/admin/applications/' + hit.id)).body as { id: string; version: number };
    }
    throw new Error('application not in any queue tab');
  };
  await expect.poll(async () => find().then(() => true, () => false)).toBe(true);
  let app = await find();
  const asked = await s.post(`/api/v1/admin/applications/${app.id}/request-info`, {
    version: app.version,
    message: 'Please share a link to three recent portraits.',
  });
  expect(asked.status, JSON.stringify(asked.body)).toBe(200);
  await waitForMail(email, 'A few changes are needed');

  await page.goto('/apply/status');
  await page.locator('input[type=email]').fill(email);
  await page.locator('form button[type=submit]').click();
  await expect(page.getByRole('status')).toContainText('a link is on its way');
  const link = await waitForMail(email, 'Your Grovyn application (');
  await page.goto('/apply/status?token=' + encodeURIComponent(tokenFrom(link.text, '/apply/status')));
  await expect(page.getByText('Please share a link to three recent portraits.')).toBeVisible();
  await page.locator('#ar1').fill('Loop Applicant');
  await page.locator('#ar2').fill('Raipur');
  await page.locator('#ar3').fill('https://example.com/portraits');
  await page.getByRole('button', { name: 'Send my answer' }).click();
  await expect(page.getByText(/Thank you\. You answered on/)).toBeVisible();

  app = await find();
  const rejected = await s.post(`/api/v1/admin/applications/${app.id}/reject`, {
    version: app.version,
    reason: 'INSUFFICIENT_PORTFOLIO',
    message: 'Add a few more recent pieces and apply again.',
  });
  expect(rejected.status, JSON.stringify(rejected.body)).toBe(200);
  await waitForMail(email, 'About your Grovyn application');
  await page.reload();
  await expect(page.getByText('We could not approve your application this time.')).toBeVisible();
});
