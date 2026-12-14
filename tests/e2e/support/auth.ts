import { createClient } from '@supabase/supabase-js';
import type { Page } from '@playwright/test';

import type { Database } from '../../../src/types/database';
import { getLocalSupabase } from './local-supabase';

export const TEST_PASSWORD = 'E2e-password-123!';

export interface TestUser {
  readonly id: string;
  readonly email: string;
  readonly password: string;
}

let sequence = 0;

/** Unique, non-production email address for each test run. */
export function uniqueEmail(prefix: string): string {
  sequence += 1;
  const stamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${stamp}-${sequence}-${random}@example.test`;
}

export function createAnonClient() {
  const { url, anonKey } = getLocalSupabase();
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Creates a user through the public sign-up API (local confirmations are off). */
export async function createUserViaApi(prefix: string): Promise<TestUser> {
  const email = uniqueEmail(prefix);
  const client = createAnonClient();
  const { data, error } = await client.auth.signUp({ email, password: TEST_PASSWORD });

  if (error !== null) {
    throw new Error(`Could not create e2e user: ${error.message}`);
  }
  if (data.user === null) {
    throw new Error('Sign-up returned no user');
  }

  return { id: data.user.id, email, password: TEST_PASSWORD };
}

/** Signs in through the real /login form and waits for the dashboard. */
export async function signInViaUi(page: Page, user: TestUser): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/dashboard$/);
}

/** Signs in through the public API and returns the authenticated user id. */
export async function signInViaApi(email: string, password: string): Promise<string> {
  const client = createAnonClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error !== null || data.user === null) {
    throw new Error(`Could not sign in via API: ${error?.message ?? 'no user returned'}`);
  }
  return data.user.id;
}

/** Reads the profiles visible to the given signed-in user. */
export async function readOwnProfiles(
  email: string,
  password: string,
): Promise<{ id: string; email: string | null }[]> {
  const client = createAnonClient();
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError !== null) {
    throw new Error(`Could not sign in for profile check: ${signInError.message}`);
  }

  const { data, error } = await client.from('profiles').select('id, email');
  if (error !== null) {
    throw new Error(`Could not read profiles: ${error.message}`);
  }

  return data ?? [];
}
