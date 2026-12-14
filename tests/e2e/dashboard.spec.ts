import { expect, test } from '@playwright/test';

test.describe('dashboard at desktop width', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('shows the persistent sidebar and the overview screen', async ({ page }) => {
    await page.goto('/dashboard');

    const sidebar = page.getByRole('complementary', { name: 'Dashboard sidebar' });
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole('navigation', { name: 'Dashboard sections' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    // The drawer toggle belongs to the mobile layout only.
    await expect(page.getByRole('button', { name: 'Open navigation' })).toBeHidden();
  });

  test('disables unbuilt sections instead of linking them', async ({ page }) => {
    await page.goto('/dashboard');

    const sidebar = page.getByRole('complementary', { name: 'Dashboard sidebar' });

    await expect(sidebar.locator('[aria-disabled="true"]')).toHaveCount(4);
    await expect(sidebar.getByRole('link', { name: 'Sites' })).toHaveCount(0);
    await expect(sidebar.getByText('Coming soon')).toHaveCount(4);
  });
});

test.describe('dashboard at a 360px viewport', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test('hides the sidebar and opens the drawer with the keyboard', async ({ page }) => {
    await page.goto('/dashboard');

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

    // Tab cycles inside the panel: close button -> Overview -> close button.
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('link', { name: 'Overview' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('renders the dashboard without horizontal overflow', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
