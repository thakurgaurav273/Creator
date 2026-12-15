// BUILD_SPEC §12 scenario 5: data export and deletion via the worker.
import { expect, test } from '@playwright/test';
import { newCreator, PASSWORD, psql, signIn, sleep, toast, uid, waitForMail } from './lib';

test('export my data, then delete my account', async ({ page }) => {
  const c = await newCreator('Nisha Kitchen ' + uid(), { publish: true });
  await signIn(page, c.email);
  // Something of theirs to export.
  await page.locator('#leb').click();
  await page.locator('#le1').fill('Export Test Brand');
  await page.getByRole('button', { name: 'Save enquiry' }).click();
  await toast(page, 'is on today');

  // Export: the worker builds the file; the request then offers a download.
  await page.goto('/app/settings');
  await page.getByRole('button', { name: 'Your data' }).click();
  await page.getByRole('button', { name: 'Export everything' }).click();
  await toast(page, 'Export requested');
  await waitForMail(c.email, 'export');
  await expect(async () => {
    await page.reload();
    await page.getByRole('button', { name: 'Your data' }).click();
    await expect(page.getByRole('link', { name: 'Download' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 90_000 });
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href');
  const file = await page.request.get(href!);
  expect(file.status()).toBe(200);
  expect((await file.body()).length).toBeGreaterThan(100);

  // Deletion: password and confirmation; the profile goes offline at once.
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.locator('#da1').fill(PASSWORD);
  await page.locator('#modal').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Request deletion' }).click();
  await toast(page, 'Deletion scheduled');
  const visitor = await page.context().browser()!.newContext();
  expect((await visitor.request.get('/api/v1/public/creators/' + c.slug)).status()).toBe(404);

  // The grace period passes (moved in the database) and the worker deletes the account.
  const reqId = psql(
    `SELECT r.id FROM privacy_requests r JOIN users u ON u.id = r.user_id WHERE u.email = '${c.email}' AND r.kind = 'DELETE' AND r.status = 'OPEN'`
  );
  expect(reqId).toMatch(/^[0-9a-f-]{36}$/);
  const userId = psql(`SELECT id FROM users WHERE email = '${c.email}'`);
  psql(`UPDATE privacy_requests SET scheduled_for = now() - interval '1 minute' WHERE id = '${reqId}'`);
  psql(`INSERT INTO jobs (type, payload, run_at, max_attempts) VALUES ('privacy.process', '{}'::jsonb, now(), 3)`);
  let status = '';
  for (let i = 0; i < 60 && status !== 'DELETED'; i++) {
    await sleep(1000);
    status = psql(`SELECT status FROM users WHERE id = '${userId}'`);
  }
  expect(status).toBe('DELETED');
  await waitForMail(c.email, 'has been deleted');

  // The old session is gone and the password no longer works.
  await page.goto('/app/today');
  await expect(page).toHaveURL(/\/login/);
  await page.locator('#lg1').fill(c.email);
  await page.locator('#lg2').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#merr')).not.toBeEmpty();
  await expect(page).toHaveURL(/\/login/);
});
