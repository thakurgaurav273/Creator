// BUILD_SPEC §12 scenario 4: brand enquiry → admin routes it → creator notified → accepts → deal with source
// GROVYN_ENQUIRY.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ADMIN, newCreator, signIn, staff, STATE, toast, uid } from './lib';

test('a brand enquiry from the directory reaches the creator and becomes a deal', async ({ page, browser }) => {
  const c = await newCreator('Meera Rasoi ' + uid(), { publish: true });
  const company = 'Sunrise Foods ' + uid();

  // A brand visitor (signed out) sends an enquiry from the creator's public profile.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/creators/' + c.slug);
  await visitor.getByRole('button', { name: 'Send an enquiry' }).first().click();
  const m = visitor.locator('#modal');
  await m.locator('#e1').fill('Asha Verma');
  await m.locator('#e2').fill(company);
  await m.locator('#e3').fill(`asha.${uid()}@example.com`);
  await m.locator('#e4').fill('9876543210');
  await m.locator('#e8').fill('Raipur');
  await m.locator('#e10').selectOption({ index: 1 });
  await m.locator('#e11').selectOption('Food and Culinary');
  await m.locator('#e5').selectOption({ index: 1 });
  await m.locator('#e6').selectOption({ index: 1 });
  await m.locator('#e7').fill('Two Reels for our new menu, shot in our Raipur outlet next month.');
  await m.getByRole('checkbox').check();
  await m.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(visitor.locator('#toast')).toContainText('Enquiry received');

  // Staff take the lead and route it to the creator the brand picked.
  const s = await staff();
  const lead = ((await s.get('/api/v1/admin/brand-enquiries?filter=unowned')).body.items as {
    id: string;
    organisation: string;
    version: number;
  }[]).find((l) => l.organisation === company);
  expect(lead).toBeTruthy();
  const routed = await s.post(`/api/v1/admin/brand-enquiries/${lead!.id}/route`, { creatorIds: [c.profileId] });
  expect(routed.status, JSON.stringify(routed.body)).toBe(200);

  // The creator is notified and accepts in the Deals inbox; the deal is marked as from Grovyn.
  await signIn(page, c.email);
  await page.goto('/app/notifications');
  await expect(page.locator('li', { hasText: 'Brand enquiries' }).first()).toBeVisible();
  await page.goto('/app/deals');
  const card = page.locator('article.enq-card', { hasText: company });
  await expect(card).toContainText('Two Reels for our new menu');
  await card.getByRole('button', { name: 'Accept' }).click();
  await toast(page, "contact details are now in Brands");
  const deal = page.locator('button.kc', { hasText: company });
  await expect(deal).toContainText('Grovyn');
  await deal.click();
  await expect(page.locator('#drawer')).toContainText('Routed to you by the Grovyn team.');
  const deals = (await (await page.request.get('/api/v1/me/deals?filter=all')).json()) as {
    items: { brand: { name: string }; source: string }[];
  };
  expect(deals.items.find((d) => d.brand.name === company)?.source).toBe('GROVYN_ENQUIRY');

  // Staff move the enquiry along the board by dragging its card; closing asks for a reason.
  const { storageState } = JSON.parse(readFileSync(STATE, 'utf8')) as { storageState: string };
  const board = await (await browser.newContext({ storageState, viewport: { width: 1600, height: 900 } })).newPage();
  await board.goto(ADMIN + '/#leads');
  const column = (name: string) => board.getByRole('region', { name, exact: true });
  const mine = (name: string) => column(name).locator('button.lc', { hasText: company });
  // Two hovers: a real pointer keeps sending dragover; a single jump sends only one.
  const drag = async (from: string, to: string) => {
    // Scroll first: scrolling with the button already down would move the card from under the pointer.
    await column(to).scrollIntoViewIfNeeded();
    await mine(from).hover();
    await board.mouse.down();
    await column(to).locator('h3').hover();
    await column(to).locator('h3').hover();
    await board.mouse.up();
  };
  await drag('New', 'Contacted');
  await expect(mine('Contacted')).toBeVisible();
  await drag('Contacted', 'Closed');
  const dialog = board.getByRole('dialog', { name: `Close ${company}` });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Reason').selectOption('BUDGET');
  await dialog.getByRole('button', { name: 'Close enquiry' }).click();
  await expect(mine('Closed')).toBeVisible();
});
