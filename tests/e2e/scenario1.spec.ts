// BUILD_SPEC §12 scenario 1: apply → admin approve → claim → login → onboarding → publish → appears in directory.
import { expect, test } from '@playwright/test';
import { approveApplication, approveProfile, PASSWORD, staff, toast, tokenFrom, uid, waitForMail } from './lib';

test('apply, approve, claim, set up, publish and appear in the directory', async ({ page }) => {
  const id = uid();
  const name = 'Kavya Bhoj ' + id;
  const email = `e2e.s1.${id}@example.com`;

  // The landing form (two steps) submits a real application.
  await page.goto('/?apply=1');
  await page.locator('#a_name').fill(name);
  await page.locator('#a_email').fill(email);
  await page.locator('#a_cat').selectOption('Food and Culinary');
  await page.locator('#applyNext').click();
  await page.locator('#a_loc').selectOption('Raipur, Chhattisgarh');
  await page.locator('#a_city').fill('Raipur');
  await page.locator('#a_ig').fill('@kavyabhoj');
  await page.locator('#a_intro').fill('Home recipes and street food from Raipur.');
  await page.locator('#a_phone').fill('9876543210');
  await page.locator('#a_age').check();
  await page.locator('#a_consent').check();
  await page.locator('#applySubmit').click();
  await expect(page.locator('.ref')).toBeVisible();
  const reference = (await page.locator('.ref').innerText()).trim();

  // The confirmation link from the email confirms it.
  const confirm = await waitForMail(email, 'Confirm');
  await page.goto('/apply/confirm?token=' + encodeURIComponent(tokenFrom(confirm.text, '/apply/confirm')));
  await expect(page.getByText('Your email is confirmed')).toBeVisible();

  // Staff approve (the console is wired in P8b); the approval email carries the claim link.
  const s = await staff();
  await approveApplication(s, reference);
  const approval = await waitForMail(email, 'approved');
  await page.goto('/claim?token=' + encodeURIComponent(tokenFrom(approval.text, '/claim')));
  await page.locator('#pw1').fill(PASSWORD);
  await page.locator('#pw2').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page).toHaveURL(/\/app\/today/);
  await expect(page.getByRole('heading', { name: 'Set up your profile, then publish it.' })).toBeVisible();

  // Onboarding: a headline and one piece of work, then publish with consent.
  await page.getByRole('link', { name: 'Edit my profile' }).click();
  await expect(page).toHaveURL(/\/app\/profile/);
  await page.locator('#p2').fill('Home recipes and street food from Raipur');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await toast(page, 'Saved');
  await page.goto('/app/portfolio');
  await page.getByRole('button', { name: 'Add work' }).first().click();
  await page.locator('#wk1').selectOption('Link');
  await page.locator('#wk3').fill('https://example.com/raipur-walk');
  await page.locator('#wk4').fill('Raipur street food walk');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await toast(page, 'Added');
  await page.goto('/app/today');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Publish my profile' }).click();
  await expect(page.getByRole('heading', { name: 'Your profile is with the Grovyn team.' })).toBeVisible();

  // Staff review → live. The workspace opens and the profile is public.
  const slug = (await (await page.request.get('/api/v1/me/profile')).json()).slug as string;
  await approveProfile(s, slug);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'What needs you' })).toBeVisible();
  await expect(page.locator('.side .me')).toContainText('Public');

  await page.goto('/creators?q=' + encodeURIComponent('Kavya Bhoj ' + id));
  const card = page.locator('article.cc', { hasText: name });
  await expect(card).toBeVisible();
  await card.getByRole('link', { name: 'View profile' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByText('Profile reviewed by the Grovyn team on')).toBeVisible();
});
