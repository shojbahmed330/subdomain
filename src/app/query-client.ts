import { QueryClient } from '@tanstack/react-query';

/** Data is considered fresh for 30s; the basement of the dashboard's read model. */
export const DEFAULT_STALE_TIME_MS = 30_000;

/**
 * Documented TanStack Query defaults (no queries exist yet: Step 1.2 adds data):
 * - staleTime 30s: avoids refetch storms when navigating between screens.
 * - gcTime 5min: keeps unmounted screens warm without unbounded memory growth.
 * - retry once for failed reads; mutations never retry (they are not idempotent
 *   by default and may already have been applied server-side).
 * - No refetch on window focus: dashboards are long-lived tabs and Step 1.2 will
 *   decide per-query freshness instead of refetching everything globally.
 * - throwOnError false: errors render as inline states, not error boundaries.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        throwOnError: false,
      },
      mutations: {
        retry: 0,
        throwOnError: false,
      },
    },
  });
}
