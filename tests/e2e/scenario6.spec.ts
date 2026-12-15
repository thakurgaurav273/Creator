// P8b scenario 6: the operations console, driven through its real screens. A staff member signs in with a password and
// a 2FA code, approves an application in the review queue (the creator gets the approval email), finds a published
// creator, adds a note, suspends and reinstates the account (a sensitive action that asks for a fresh confirmation),
// and every screen in the navigation opens without an error.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { generate } from 'otplib';
import { CONSENT_VERSION } from '@grovyn/contracts';
import { ADMIN, api, newCreator, sleep, STATE, uid, waitForMail, tokenFrom, WEB } from './lib';

const creds = () => JSON.parse(readFileSync(STATE, 'utf8')) as { email: string; password: string; secret: string; enrollCode: string };

/** A code that was not used for the sign-in: waits for the next 30-second window when needed. */
async function freshCode(secret: string, notThis?: string): Promise<string> {
  for (let i = 0; i < 35; i++) {
    const code = await generate({ secret });
    if (code !== notThis) return code;
    await sleep(1000);
  }
  throw new Error('the 2FA code did not change');
}

async function signInConsole(page: Page): Promise<string> {
  const { email, password, secret, enrollCode } = creds();
  await page.goto(ADMIN + '/#overview');
  await page.locator('#si1').fill(email);
  await page.locator('#si2').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // A code is single-use: the one that enrolled 2FA in setup cannot sign in, so wait for the next window.
  const code = await freshCode(secret, enrollCode);
  await page.locator('#mf1').fill(code);
  await page.locator('form').filter({ has: page.locator('#mf1') }).locator('button[type=submit]').click();
  await expect(page.locator('.side')).toContainText('Operations console');
  return code;
}

test('the console: sign in, approve in the queue, creator note, suspend with step-up, every screen opens', async ({ page }) => {
  const id = uid();

  // An applicant who has confirmed their email (applications are created through the public API, as the landing form does).
  const name = 'Console Applicant ' + id;
  const email = `e2e.s6.${id}@example.com`;
  const visitor = await api(WEB);
  const submissionId = 'e2e6-' + id;
  const submitted = await visitor.post(
    '/api/v1/public/applications',
    {
      submissionId,
      fullName: name,
      email,
      category: 'Food and Culinary',
      location: 'Raipur, Chhattisgarh',
      city: 'Raipur',
      instagram: '@consoleapplicant',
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
  expect((await visitor.post('/api/v1/public/applications/confirm-email', { token: tokenFrom(confirm.text, '/apply/confirm') })).status).toBe(200);

  // A published creator to work on in the Creators screen.
  const creator = await newCreator('Console Creator ' + id, { publish: true });

  const signInCode = await signInConsole(page);

  // Review queue: open the applicant, tick the whole checklist, approve.
  await page.locator('.side').getByRole('link', { name: /Review queue/ }).click();
  await page.locator('.qi', { hasText: name }).click();
  const boxes = page.locator('.rub input[type=checkbox]');
  await expect(boxes).toHaveCount(4);
  for (let i = 0; i < 4; i++) await boxes.nth(i).check();
  await expect(page.getByText(/Review checklist · (\d+) of \1/)).toBeVisible();
  await page.getByRole('button', { name: /^Approve/ }).click();
  await page.locator('.modal, [role=dialog]').getByRole('button', { name: 'Approve' }).click();
  await expect(page.locator('.toast.on')).toContainText('Approved');
  await waitForMail(email, 'approved');

  // Creators: search, open the drawer, add a note.
  await page.locator('.side').getByRole('link', { name: 'Creators' }).click();
  await page.getByLabel('Search creators').fill(creator.name);
  await page.getByRole('row', { name: new RegExp(creator.name) }).click();
  const drawer = page.locator('aside.drawer');
  await expect(drawer).toContainText(creator.name);
  await drawer.getByRole('button', { name: 'Notes' }).click();
  await drawer.getByLabel('Note', { exact: true }).fill('Checked by the e2e run');
  await drawer.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(drawer).toContainText('Checked by the e2e run');

  // Suspend asks for a reason and then a fresh confirmation (password and a new code); reinstate follows.
  await drawer.getByRole('button', { name: 'Overview' }).click();
  await drawer.getByRole('button', { name: 'Suspend account' }).click();
  await page.locator('#rm1').fill('Suspended by the e2e run');
  await page.getByRole('button', { name: 'Suspend', exact: true }).click();
  await expect(page.locator('#su1')).toBeVisible();
  await page.locator('#su1').fill(creds().password);
  await page.locator('#su2').fill(await freshCode(creds().secret, signInCode));
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(drawer.getByRole('button', { name: 'Reinstate account' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Reinstate account' }).click();
  await page.locator('#rm1').fill('Reinstated by the e2e run');
  await page.getByRole('button', { name: 'Reinstate', exact: true }).click();
  await expect(drawer.getByRole('button', { name: 'Suspend account' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Every screen in the navigation loads from the API without an error state.
  const hrefs = await page.locator('.side a[href^="#"]').evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).getAttribute('href')!));
  expect(hrefs.length).toBeGreaterThanOrEqual(10);
  for (const href of hrefs) {
    await page.goto(ADMIN + '/' + href);
    await expect(page.locator('main.view h1, main.view h2').first()).toBeVisible();
    await expect(page.getByText(/We couldn't load/)).toHaveCount(0);
  }
});
