import { expect, test } from '@playwright/test';

test.describe('landing page', () => {
  test('loads the hero and the primary navigation', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(/Subdomain/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Give every customer site its own subdomain.' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open the dashboard' })).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();
  });

  test('navigates from the landing page to the dashboard', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Open the dashboard' }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  });

  test.describe('at a 360px viewport', () => {
    test.use({ viewport: { width: 360, height: 740 } });

    test('renders the landing page without horizontal overflow', async ({ page }) => {
      await page.goto('/');

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });
});
