import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { AppConfigProvider } from '@/app/app-config-provider';
import { appRoutes } from '@/app/router';
import type { AppConfig } from '@/config/env';
import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context';
import { createAuthValue } from './auth/test-auth';

export const testConfig: AppConfig = Object.freeze({
  environment: 'development',
  sitesRootDomain: 'sites.example.com',
  dashboardUrl: 'http://localhost:5173',
  supabaseUrl: 'http://127.0.0.1:54421',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.test-signature',
});

export interface RenderAtPathOptions {
  /** Overrides for the auth context (defaults to a signed-out, settled session). */
  readonly auth?: Partial<AuthContextValue>;
}

/** Mounts the real route table in memory at the given path. */
export function renderAtPath(path: string, options: RenderAtPathOptions = {}): RenderResult {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <AppConfigProvider config={testConfig}>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={createAuthValue(options.auth)}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>
    </AppConfigProvider>,
  );
}
