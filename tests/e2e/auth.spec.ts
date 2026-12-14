import { expect, test } from '@playwright/test';

import {
  TEST_PASSWORD,
  createUserViaApi,
  readOwnProfiles,
  signInViaUi,
  uniqueEmail,
} from './support/auth';

test.describe('authentication', () => {
  test('redirects unauthenticated visitors from /dashboard to /login', async ({ page }) => {
    await page.goto('/dashboard');

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('signs up a new user, lands on the dashboard and creates a profile row', async ({
    page,
  }) => {
    const email = uniqueEmail('e2e-signup');

    await page.goto('/signup');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
    await page.getByLabel('Confirm password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();

    // Local Supabase has email confirmation disabled, so sign-up returns a session.
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByText(email).first()).toBeVisible();

    // The handle_new_user trigger created exactly one profile row, and RLS
    // lets the new user read only their own row.
    const profiles = await readOwnProfiles(email, TEST_PASSWORD);
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.email).toBe(email);
  });

  test('signs in an existing user and returns to the intended page', async ({ page }) => {
    const user = await createUserViaApi('e2e-signin');

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByText(user.email).first()).toBeVisible();
  });

  test('shows a friendly error for wrong credentials', async ({ page }) => {
    const user = await createUserViaApi('e2e-wrong');

    await page.goto('/login');
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill('Definitely-not-the-password-1!');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('signs out and protects the dashboard again', async ({ page }) => {
    const user = await createUserViaApi('e2e-signout');
    await signInViaUi(page, user);

    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Give every customer site its own subdomain.' }),
    ).toBeVisible();

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('shows a generic confirmation for password reset requests', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.getByLabel('Email').fill(uniqueEmail('e2e-reset'));
    await page.getByRole('button', { name: 'Send reset link' }).click();

    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByText(/If an account exists for that email address/)).toBeVisible();
  });

  test('redirects /reset-password to /forgot-password without a recovery session', async ({
    page,
  }) => {
    await page.goto('/reset-password');

    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  });

  test('shows an error page for an invalid auth callback link', async ({ page }) => {
    await page.goto('/auth/callback');

    await expect(page.getByRole('heading', { name: 'This link did not work' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  test.describe('at a 360px viewport', () => {
    test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

    test('signs in and signs out from the mobile drawer', async ({ page }) => {
      const user = await createUserViaApi('e2e-mobile');

      await page.goto('/dashboard');
      await expect(page).toHaveURL(/\/login$/);

      await page.getByLabel('Email').fill(user.email);
      await page.getByLabel('Password', { exact: true }).fill(user.password);
      await page.getByRole('button', { name: 'Sign in' }).click();

      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

      await page.getByRole('button', { name: 'Open navigation' }).click();
      const dialog = page.getByRole('dialog', { name: 'Navigation' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(user.email)).toBeVisible();

      await dialog.getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(/\/$/);

      await page.goto('/dashboard');
      await expect(page).toHaveURL(/\/login$/);
    });

    test('renders the login form without horizontal overflow', async ({ page }) => {
      await page.goto('/login');
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });
});
