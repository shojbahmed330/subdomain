import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { envResult } from '@/config/env';
import type { Database } from '@/types/database';

/**
 * Browser Supabase client for the control plane.
 *
 * SECURITY
 * - This client only ever uses the **public anon/publishable key**, which is
 *   safe to ship in the bundle because every table is protected by RLS.
 * - The **service_role key must never appear here**, in any `VITE_*` variable,
 *   or anywhere else in the browser bundle. It bypasses RLS and belongs only on
 *   a trusted server or in an Edge Function (a later step).
 * - `src/config/env.ts` rejects service_role keys during validation.
 */

export type SupabaseBrowserClient = SupabaseClient<Database>;

export function createSupabaseBrowserClient(url: string, anonKey: string): SupabaseBrowserClient {
  return createClient<Database>(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
    global: {
      headers: { 'x-application-name': 'subdomain-dashboard' },
    },
  });
}

let cachedClient: SupabaseBrowserClient | null = null;

/**
 * Memoised singleton. Creation is deferred so that importing this module can
 * never throw before the configuration error screen has had a chance to render.
 */
export function getSupabaseClient(): SupabaseBrowserClient {
  if (cachedClient !== null) {
    return cachedClient;
  }

  if (!envResult.ok) {
    throw new Error(
      'The Supabase client was requested while the environment configuration is invalid.',
    );
  }

  cachedClient = createSupabaseBrowserClient(
    envResult.config.supabaseUrl,
    envResult.config.supabaseAnonKey,
  );

  return cachedClient;
}

/**
 * Convenience handle for feature code (`supabase.from('profiles')`). Every
 * property access resolves the singleton lazily, so this object is safe to
 * import at module load in any environment.
 */
export const supabase: SupabaseBrowserClient = new Proxy({} as SupabaseBrowserClient, {
  get(_target, property) {
    const client = getSupabaseClient();
    const value: unknown = Reflect.get(client, property);

    if (typeof value !== 'function') {
      return value;
    }

    const bound: unknown = value.bind(client);
    return bound;
  },
});
