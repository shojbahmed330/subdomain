import { render, type RenderResult } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { AppConfigProvider } from '@/app/app-config-provider';
import { AppProviders } from '@/app/providers';
import { appRoutes } from '@/app/router';
import type { AppConfig } from '@/config/env';

export const testConfig: AppConfig = Object.freeze({
  environment: 'development',
  sitesRootDomain: 'sites.example.com',
  dashboardUrl: 'http://localhost:5173',
  supabaseUrl: 'http://127.0.0.1:54421',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.test-signature',
});

/** Mounts the real route table in memory at the given path. */
export function renderAtPath(path: string): RenderResult {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });

  return render(
    <AppConfigProvider config={testConfig}>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </AppConfigProvider>,
  );
}
