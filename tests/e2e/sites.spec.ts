import { expect, test } from '@playwright/test';

import { createUserViaApi, signInViaUi } from './support/auth';

function suffix(): string {
  return Math.random().toString(36).slice(2, 8);
}

test.describe('sites and subdomains', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('owner creates a site, reserves a subdomain and sees the plan limit', async ({ page }) => {
    const user = await createUserViaApi('e2e-sites');
    const siteName = `Portfolio ${suffix()}`;
    const label = `shop-${suffix()}`;
    const secondLabel = `second-${suffix()}`;

    await signInViaUi(page, user);

    const sidebar = page.getByRole('complementary', { name: 'Dashboard sidebar' });
    await sidebar.getByRole('link', { name: 'Sites' }).click();
    await expect(page).toHaveURL(/\/dashboard\/sites$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Sites' })).toBeVisible();

    await page.getByLabel('Site name').fill(siteName);
    await page.getByRole('button', { name: 'Create site' }).click();

    await expect(page).toHaveURL(/\/dashboard\/sites\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1, name: siteName })).toBeVisible();
    await expect(page.getByText('draft').first()).toBeVisible();
    await expect(page.getByText('No subdomain yet.')).toBeVisible();

    await page.getByRole('textbox', { name: 'Subdomain' }).fill(label);
    await expect(page.getByText(`${label}.sites.example.com`)).toBeVisible();
    await page.getByRole('button', { name: 'Reserve subdomain' }).click();

    await expect(page.getByText(`${label}.sites.example.com`)).toBeVisible();
    await expect(page.getByText('reserved')).toBeVisible();
    await expect(page.getByText('primary')).toBeVisible();

    // The subdomain persists across a reload and is read from the database.
    await page.reload();
    await expect(page.getByText(`${label}.sites.example.com`)).toBeVisible();

    // The free plan has one subdomain: the next attempt is rejected by Postgres.
    await page.getByRole('textbox', { name: 'Subdomain' }).fill(secondLabel);
    await page.getByRole('button', { name: 'Reserve subdomain' }).click();
    await expect(page.getByText("Your plan's subdomain limit has been reached.")).toBeVisible();

    // The list page shows the created site.
    await page.getByRole('link', { name: 'All sites' }).click();
    await expect(page).toHaveURL(/\/dashboard\/sites$/);
    await expect(page.getByRole('main').getByText(siteName)).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'Open site' })).toBeVisible();
  });
});
