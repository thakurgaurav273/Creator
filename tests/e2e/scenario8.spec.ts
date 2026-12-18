// Scenario 8: trust and safety through the screens. A visitor reports a public profile, staff open a case from the
// report in the console and unpublish the profile, and the public page is gone.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ADMIN, newCreator, STATE, uid } from './lib';

test('report a profile, decide the case in the console, and the profile comes down', async ({ page, browser }) => {
  const c = await newCreator('Reported Creator ' + uid(), { publish: true });

  await page.goto('/creators/' + c.slug);
  await page.getByRole('button', { name: 'Report this profile' }).click();
  await page.locator('#rp2').fill('This looks like it copies another page.');
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Report sent. The Grovyn team will review it.')).toBeVisible();

  const { storageState } = JSON.parse(readFileSync(STATE, 'utf8')) as { storageState: string };
  const consolePage = await (await browser.newContext({ storageState })).newPage();
  await consolePage.goto(ADMIN + '/#safety');
  const report = consolePage.getByRole('row', { name: new RegExp(c.name) });
  await report.getByRole('button', { name: 'Open case' }).click();
  await consolePage.locator('.modal, [role=dialog]').getByRole('button', { name: 'Open case' }).click();
  await expect(consolePage.locator('.toast.on')).toContainText('Case opened');

  await consolePage.getByRole('row', { name: new RegExp(c.name) }).first().click();
  const drawer = consolePage.locator('aside.drawer');
  await drawer.locator('#d1').selectOption('UNPUBLISH_PROFILE');
  await drawer.locator('#d2').fill('Copies another page; taken down by the e2e run.');
  await drawer.getByRole('button', { name: 'Record decision' }).click();
  await expect(consolePage.locator('.toast.on')).toContainText('Decision recorded');

  // The browser may keep the page for 60 s (Cache-Control), so ask the server.
  expect((await page.request.get('/creators/' + c.slug)).status()).toBe(404);
});
