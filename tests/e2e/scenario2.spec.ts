// BUILD_SPEC §12 scenario 2: log enquiry → stages → win → collaboration with deliverables → advance invoice issued →
// partial payment → balance invoice → full payment → money summary matches.
import { expect, test } from '@playwright/test';
import { newCreator, signIn, toast, uid } from './lib';

test('from an enquiry to a fully paid collaboration, with the money summary matching', async ({ page }) => {
  const c = await newCreator('Ritu Swaad ' + uid(), { publish: true });
  const brand = 'Sunrise Foods ' + uid();
  await signIn(page, c.email);

  // Log an enquiry from the top bar.
  await page.locator('#leb').click();
  await page.locator('#le1').fill(brand);
  await page.locator('#le3').fill('40000');
  await page.locator('#le4').fill('2 Reels for a menu launch');
  await page.getByRole('button', { name: 'Save enquiry' }).click();
  await toast(page, 'is on today');

  // Move it along the pipeline in the deal drawer.
  await page.goto('/app/deals');
  await page.locator('button.kc', { hasText: brand }).click();
  const drawer = page.locator('#drawer');
  await expect(drawer).toContainText(brand);
  await drawer.locator('#dd1').selectOption('Talking');
  await drawer.getByRole('button', { name: 'Save', exact: true }).click();
  await toast(page, 'Saved.');
  await expect(drawer).toContainText('Talking');

  // Win it: the collaboration is created with deliverables and a 50% advance invoice.
  await drawer.getByRole('button', { name: 'Mark as won' }).click();
  const modal = page.locator('#modal');
  await modal.locator('#w1').fill('40000');
  await modal.locator('#w3').fill('2 x Reel');
  await modal.locator('#w6').selectOption('50');
  await modal.getByRole('button', { name: 'Confirm and start' }).click();
  await toast(page, 'Collaboration created');
  await expect(drawer).toContainText('COLLABORATION');
  await expect(drawer.locator('.dl').first()).toContainText('Reel');

  // Money tab: the advance invoice is there; record a part payment of it.
  await drawer.getByRole('button', { name: 'Money and barter' }).click();
  await expect(drawer).toContainText('₹20,000');
  await expect(drawer.locator('li', { hasText: 'advance' })).toContainText('Draft');
  await drawer.getByRole('button', { name: 'Issue', exact: true }).click();
  await toast(page, 'issued');
  await drawer.getByRole('button', { name: 'Record payment' }).first().click();
  await modal.locator('#rp-a').fill('5000');
  await modal.getByRole('button', { name: 'Record payment' }).click();
  await toast(page, '₹15,000 still to come');

  // Invoice the balance (the server's figure) and record both remaining payments.
  await drawer.getByRole('button', { name: /^Invoice ₹20,000$/ }).click();
  await expect(modal.locator('#in5')).toHaveValue('20000');
  await modal.getByRole('button', { name: 'Create invoice' }).click();
  await toast(page, 'created');
  for (let i = 0; i < 2; i++) {
    await drawer.getByRole('button', { name: 'Record payment' }).first().click();
    await modal.getByRole('button', { name: 'Record payment' }).click();
    await toast(page, i === 0 ? /still to come|Fully paid/ : 'Fully paid');
  }

  // The Money page shows the server's totals, and they match the summary endpoint.
  await page.locator('#drawer button[aria-label="Close"]').click();
  await page.goto('/app/money');
  const summary = (await (await page.request.get('/api/v1/me/money/summary')).json()) as {
    kpis: { receivedThisMonthPaise: number; outstandingPaise: number; overduePaise: number; wonNotInvoicedPaise: number };
  };
  expect(summary.kpis).toMatchObject({ receivedThisMonthPaise: 4_000_000, outstandingPaise: 0, wonNotInvoicedPaise: 0 });
  const kpi = (label: string) => page.locator('.kpis > *', { hasText: label });
  await expect(kpi('Received this month')).toContainText('₹40,000');
  await expect(kpi('Outstanding')).toContainText('₹0');
  await expect(kpi('Won, not invoiced')).toContainText('₹0');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await expect(page.locator('tbody')).not.toContainText('Due');
});
