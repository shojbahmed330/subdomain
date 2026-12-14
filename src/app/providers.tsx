import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { createQueryClient } from '@/app/query-client';
import { AuthProvider } from '@/features/auth/AuthProvider';

export function AppProviders({ children }: { readonly children: ReactNode }) {
  // Created once per app instance; never inside render on every pass.
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
}
