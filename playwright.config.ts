import { defineConfig, devices } from '@playwright/test';

import { getLocalSupabase } from './tests/e2e/support/local-supabase';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

// Auth flows run against the real local Supabase stack (Docker). Start it with
// `pnpm supabase:start` before running `pnpm test:e2e`.
const supabase = getLocalSupabase();

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm dev --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Public browser-safe values only; mirrors .env.example.
    env: {
      VITE_APP_ENV: 'development',
      VITE_SITES_ROOT_DOMAIN: 'sites.example.com',
      VITE_DASHBOARD_URL: BASE_URL,
      VITE_SUPABASE_URL: supabase.url,
      VITE_SUPABASE_ANON_KEY: supabase.anonKey,
    },
  },
});
