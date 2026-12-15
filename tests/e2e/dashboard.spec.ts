import { expect, test } from '@playwright/test';

import { createUserViaApi, signInViaUi } from './support/auth';

test.describe('dashboard at desktop width', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test.beforeEach(async ({ page }) => {
    const user = await createUserViaApi('e2e-dash');
    await signInViaUi(page, user);
    await page.goto('/dashboard');
  });

  test('shows the persistent sidebar, the overview screen and the signed-in email', async ({
    page,
  }) => {
    const sidebar = page.getByRole('complementary', { name: 'Dashboard sidebar' });
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole('navigation', { name: 'Dashboard sections' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(sidebar.getByText(/e2e-dash-.*@example\.test/)).toBeVisible();
    await expect(sidebar.getByRole('button', { name: 'Sign out' })).toBeVisible();

    // The drawer toggle belongs to the mobile layout only.
    await expect(page.getByRole('button', { name: 'Open navigation' })).toBeHidden();
  });

  test('links built sections and disables unbuilt ones', async ({ page }) => {
    const sidebar = page.getByRole('complementary', { name: 'Dashboard sidebar' });

    await expect(sidebar.locator('[aria-disabled="true"]')).toHaveCount(3);
    await expect(sidebar.getByRole('link', { name: 'Sites' })).toHaveAttribute(
      'href',
      '/dashboard/sites',
    );
    await expect(sidebar.getByText('Coming soon')).toHaveCount(3);
  });
});

test.describe('dashboard at a 360px viewport', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test.beforeEach(async ({ page }) => {
    const user = await createUserViaApi('e2e-dash-mobile');
    await signInViaUi(page, user);
    await page.goto('/dashboard');
  });

  test('hides the sidebar and opens the drawer with the keyboard', async ({ page }) => {
    const sidebar = page.getByRole('complementary', { name: 'Dashboard sidebar' });
    await expect(sidebar).toBeHidden();

    const trigger = page.getByRole('button', { name: 'Open navigation' });
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await trigger.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: 'Navigation' });
    await expect(dialog).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();

    // Tab cycles inside the panel:
    // close -> Switch organization -> Overview -> Team -> Sites -> Sign out -> close.
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Switch organization' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('link', { name: 'Overview' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('link', { name: 'Team' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('link', { name: 'Sites' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Sign out' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('renders the dashboard without horizontal overflow', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
