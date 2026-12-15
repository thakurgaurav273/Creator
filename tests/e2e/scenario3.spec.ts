// BUILD_SPEC §12 scenario 3: connection request → accept → collab request → decline; block removes the connection
// and hides the profiles from each other.
import { expect, test } from '@playwright/test';
import { newCreator, signIn, toast, uid } from './lib';

test('connect, request a collaboration, decline, then block', async ({ browser }) => {
  const a = await newCreator('Arjun Frames ' + uid(), { publish: true });
  const b = await newCreator('Bela Edits ' + uid(), { publish: true });
  const pa = await (await browser.newContext()).newPage();
  const pb = await (await browser.newContext()).newPage();
  await signIn(pa, a.email);
  await signIn(pb, b.email);

  // A finds B in Discover and sends a connection request.
  await pa.goto('/app/discover');
  await pa.locator('#dq').fill(b.name);
  const card = pa.locator('article.pc', { hasText: b.name });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Connect' }).click();
  await pa.locator('#cm1').fill('Loved your food edits.');
  await pa.getByRole('button', { name: 'Send request' }).click();
  await toast(pa, 'Request sent');
  await expect(card.getByRole('button', { name: 'Requested' })).toBeVisible();

  // B accepts it in My network.
  await pb.goto('/app/network');
  await pb.getByRole('button', { name: /^Requests 1/ }).click();
  const req = pb.locator('li', { hasText: a.name });
  await expect(req).toContainText('Loved your food edits.');
  await req.getByRole('button', { name: 'Accept' }).click();
  await toast(pb, 'Connected with ' + a.name);
  await pb.getByRole('button', { name: /^Connections 1/ }).click();
  await expect(pb.locator('li', { hasText: a.name })).toBeVisible();

  // A sends a collaboration request from B's card; B declines it.
  await pa.reload();
  await pa.locator('#dq').fill(b.name);
  await pa.locator('article.pc', { hasText: b.name }).getByRole('button', { name: 'View' }).click();
  const drawer = pa.locator('#drawer');
  await expect(drawer.getByRole('button', { name: 'Connected' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Request a collaboration' }).click();
  await pa.locator('#cq2').fill('A joint Reel on Raipur street food, you edit and I shoot.');
  await pa.locator('#cq3').fill('Next month');
  await pa.getByRole('button', { name: 'Send request' }).click();
  await toast(pa, 'Collaboration request sent');

  await pb.goto('/app/requests');
  const idea = pb.locator('section.card', { hasText: 'A joint Reel on Raipur street food' });
  await expect(idea).toContainText('Pending');
  await idea.getByRole('button', { name: 'Decline' }).click();
  await toast(pb, 'Declined');
  await expect(idea).toContainText('Declined');
  await pa.goto('/app/requests');
  await pa.getByRole('button', { name: 'Sent' }).click();
  await expect(pa.locator('section.card', { hasText: 'A joint Reel' })).toContainText('Declined');

  // B blocks A: the connection goes, and neither appears in the other's Discover.
  await pb.goto('/app/network');
  await pb.locator('li', { hasText: a.name }).getByRole('button', { name: 'View' }).click();
  await pb.locator('#drawer').getByRole('button', { name: 'Block' }).click();
  await pb.getByRole('button', { name: 'Confirm' }).click();
  await toast(pb, 'Blocked');
  await pb.reload();
  await expect(pb.getByRole('button', { name: /^Connections 0/ })).toBeVisible();
  await pb.getByRole('button', { name: 'Blocked' }).click();
  await expect(pb.locator('li', { hasText: a.name })).toBeVisible();

  await pa.goto('/app/network');
  await expect(pa.getByRole('button', { name: /^Connections 0/ })).toBeVisible();
  await pa.goto('/app/discover');
  await pa.locator('#dq').fill(b.name);
  await expect(pa.getByText('No creators match these filters.')).toBeVisible();
  await pb.goto('/app/discover');
  await pb.locator('#dq').fill(a.name);
  await expect(pb.getByText('No creators match these filters.')).toBeVisible();
});
