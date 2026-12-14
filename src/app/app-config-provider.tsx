import type { ReactNode } from 'react';

import { AppConfigContext } from '@/app/app-config-context';
import type { AppConfig } from '@/config/env';

export interface AppConfigProviderProps {
  readonly config: AppConfig;
  readonly children: ReactNode;
}

export function AppConfigProvider({ config, children }: AppConfigProviderProps) {
  return <AppConfigContext.Provider value={config}>{children}</AppConfigContext.Provider>;
}
