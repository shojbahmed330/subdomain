import { createContext, useContext } from 'react';

import type { AppConfig } from '@/config/env';

export const AppConfigContext = createContext<AppConfig | null>(null);

/**
 * Access to the validated, frozen configuration. Throwing here is intentional:
 * a component rendered outside the provider is a programming error, not a
 * runtime condition to recover from.
 */
export function useAppConfig(): AppConfig {
  const config = useContext(AppConfigContext);
  if (config === null) {
    throw new Error('useAppConfig() must be used inside <AppConfigProvider>.');
  }
  return config;
}
