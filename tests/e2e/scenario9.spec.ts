// Scenario 9: fixing records, images, the shared media kit, view tracking, and the staff screens for what creators
// send in. Everything is done through the screens; the API only prepares data.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, newCreator, signIn, staff, STATE, toast, uid } from './lib';

// A plain 640×640 PNG (the API refuses anything under 100 px a side).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAoAAAAKACAIAAACDr150AAAH7klEQVR42u3VMQ0AAAgEsZeEFGQjCxcMpEkV3HKZLgDgWCQAAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgADBgAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYAAwYADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgADBgAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYAAwYADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgADBgAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYAAwYADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAANWAQAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAMWAUAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYADBgADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAwYAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYADBgADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAwYAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYADBgADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAwYAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYADBgADBgADBgCQDAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAwIABwIABwIABAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAcCAAQADBgADBgAMGAAMGAAwYAAwYADAgAHAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAwIABwIABwIABAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAcCAAQADBgADBgAMGAAMGAAwYAAwYADAgAHAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAwIABwIABwIABAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAcCAAQADBgADBgAMGAAMGAAwYAAwYADAgAHAgAHAgFUAAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgADBgAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYAAwYADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgADBgAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYAAwYADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgADBgAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYAAwYADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAANWAQAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgADBgAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYAAwYADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAMGAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgADFgCADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAwYAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYADBgADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAwYAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYADBgADBgADBgAMCAAcCAAQADBgADBgAMGAAMGAAwYAAwYAAwYADAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAMGAAwIABwIABAAMGAAMGAAwYAAwYADBgADBgADBgFQDAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAwIABwIABwIABAAMGAAMGAAwYAAwYADBgADBgAMCAAcCAAcCAAQADBgADBgAMGAAMGAAwYAAwYADAgAHAgAHAgAEAAwYAAwYADBgADBgAMGAAMGAAwIABwIABwIABAAMGgI8WaOZ4HwCL0LYAAAAASUVORK5CYII=',
  'base64'
);

const confirm = (page: Page) => page.getByRole('button', { name: 'Confirm', exact: true }).click();

test.setTimeout(90_000);

test('correct invoices and expenses, add a photo, share the kit, and take a profile down and back', async ({
  page,
  browser,
}) => {
  const c = await newCreator('Manage Creator ' + uid(), { publish: true });
  const due = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const invoice = await c.client.post(
    '/api/v1/me/invoices',
    {
      clientName: 'Test Cafe',
      lines: [{ description: 'One reel', unitPricePaise: 500000 }],
      gstRateBp: 0,
      gstType: 'NONE',
      tdsRateBp: 0,
      dueDate: due,
      issueNow: true,
    },
    { 'Idempotency-Key': 'e2e9-invoice-' + uid() }
  );
  expect(invoice.status, JSON.stringify(invoice.body)).toBe(201);
  expect((await c.client.post('/api/v1/me/expenses', { description: 'Tripod', amountPaise: 90000 })).status).toBe(201);
  await signIn(page, c.email);

  // Money: record a payment, delete it, void the invoice; edit then delete the expense.
  await page.goto('/app/money');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.locator('#rp-a').fill('1000');
  await page.locator('form button[type=submit]', { hasText: 'Record payment' }).click();
  await page.getByRole('button', { name: 'Payments', exact: true }).click();
  await page.getByRole('button', { name: 'Delete payment' }).click();
  await confirm(page);
  await toast(page, 'Payment deleted');
  await page.getByRole('button', { name: 'Void', exact: true }).click();
  await page.locator('#vi1').fill('Raised by mistake');
  await page.getByRole('button', { name: 'Void invoice' }).click();
  await toast(page, 'Invoice voided');
  await page.getByRole('button', { name: 'Expenses', exact: true }).click();
  const expense = page.locator('tr', { hasText: 'Tripod' });
  await expense.getByRole('button', { name: 'Edit' }).click();
  await page.locator('#ex2').fill('1200');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(expense).toContainText('1,200');
  await expense.getByRole('button', { name: 'Delete' }).click();
  await confirm(page);
  await toast(page, 'Expense deleted');

  // A profile photo goes to object storage from the browser and comes back processed.
  await page.goto('/app/profile');
  await page.getByLabel('Change photo').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  await toast(page, 'Image saved');

  // The kit link opens for someone who is not signed in, and stops working when turned off.
  await page.goto('/app/kit');
  await page.getByRole('button', { name: /kit link$/i }).first().click();
  const url = await page.getByRole('textbox', { name: 'Kit link' }).inputValue();
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  await expect(visitor.getByRole('heading', { name: c.name })).toBeVisible();

  // A visitor's view is counted in the creator's Insights.
  await visitor.goto('/creators/' + c.slug);
  await expect
    .poll(async () => (await c.client.get('/api/v1/me/insights?days=7')).body.totals.profileViews)
    .toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Turn off kit link' }).click();
  await confirm(page);
  await toast(page, 'Kit link turned off');
  await visitor.goto(url);
  await expect(visitor.getByText('This link is no longer active.')).toBeVisible();

  // Staff: take the profile down and restore it; feedback shows in the inbox.
  const sent = 'Please add dark mode ' + uid();
  const fb = await c.client.post('/api/v1/me/feedback', { kind: 'IDEA', message: sent, contactOk: false });
  expect(fb.status, JSON.stringify(fb.body)).toBeLessThan(300);
  const { storageState } = JSON.parse(readFileSync(STATE, 'utf8')) as { storageState: string };
  const console_ = await (await browser.newContext({ storageState })).newPage();
  await console_.goto(ADMIN + '/#creators');
  await console_.getByLabel('Search creators').fill(c.name);
  await console_.getByRole('row', { name: new RegExp(c.name) }).click();
  const drawer = console_.locator('aside.drawer');
  await drawer.getByRole('button', { name: 'Take profile down' }).click();
  await console_.locator('#rm1').fill('Taken down by the e2e run');
  await console_.getByRole('button', { name: 'Take down', exact: true }).click();
  await drawer.getByRole('button', { name: 'Restore profile' }).click();
  await console_.locator('#rm1').fill('Restored by the e2e run');
  await console_.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(drawer.getByRole('button', { name: 'Take profile down' })).toBeVisible();
  await console_.keyboard.press('Escape');
  await console_.goto(ADMIN + '/#inbox');
  await expect(console_.getByText(sent)).toBeVisible();

  // Staff publish an opportunity.
  const title = 'Cafe launch ' + uid();
  await console_.goto(ADMIN + '/#opportunities');
  await console_.getByRole('button', { name: 'New opportunity' }).click();
  await console_.locator('#op1').fill('Test Cafe');
  await console_.locator('#op2').fill(title);
  await console_.locator('#op3').fill('Two reels about the new menu, shot in Raipur.');
  await console_.locator('#op4').fill(due);
  await console_.getByRole('button', { name: 'Save draft' }).click();
  const row = console_.getByRole('row', { name: new RegExp(title) });
  await row.getByRole('button', { name: 'Publish' }).click();
  await expect(row.getByRole('button', { name: 'Close' })).toBeVisible();
  const s = await staff();
  expect(JSON.stringify((await s.get('/api/v1/admin/opportunities')).body)).toContain(title);
});
