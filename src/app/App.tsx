import { RouterProvider } from 'react-router';

import { AppConfigProvider } from '@/app/app-config-provider';
import { appRouter } from '@/app/router';
import { AppProviders } from '@/app/providers';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import type { AppConfig } from '@/config/env';

export interface AppProps {
  readonly config: AppConfig;
}

export function App({ config }: AppProps) {
  return (
    <ErrorBoundary onReset={() => globalThis.location.replace('/')}>
      <AppConfigProvider config={config}>
        <AppProviders>
          <RouterProvider router={appRouter} />
        </AppProviders>
      </AppConfigProvider>
    </ErrorBoundary>
  );
}
