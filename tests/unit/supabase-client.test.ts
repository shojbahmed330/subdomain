import { describe, expect, it } from 'vitest';

import { envResult } from '@/config/env';
import {
  createSupabaseBrowserClient,
  getSupabaseClient,
  supabase,
  type SupabaseBrowserClient,
} from '@/lib/supabase/client';

/**
 * supabase-js keeps the URL and key protected. Reading them is the only way to
 * assert which credentials a client was built with, without making a request.
 */
function readCredentials(client: SupabaseBrowserClient): { url: string; key: string } {
  const internal = client as unknown as { supabaseUrl: string; supabaseKey: string };
  return { url: internal.supabaseUrl, key: internal.supabaseKey };
}

describe('supabase browser client', () => {
  it('memoises a single client built from the validated public config', () => {
    const client = getSupabaseClient();

    expect(client).toBe(getSupabaseClient());
    expect(envResult.ok).toBe(true);
    if (!envResult.ok) return;

    expect(readCredentials(client)).toEqual({
      url: envResult.config.supabaseUrl,
      key: envResult.config.supabaseAnonKey,
    });
  });

  it('exposes the typed table API used by feature code', () => {
    expect(typeof getSupabaseClient().from).toBe('function');
    expect(typeof getSupabaseClient().auth.getUser).toBe('function');
  });

  it('provides a lazy singleton handle that delegates to the client', () => {
    expect(supabase).toBe(supabase);
    expect(typeof supabase.from).toBe('function');
    expect(typeof supabase.auth.getUser).toBe('function');
  });

  it('creates independent clients for explicit credentials', () => {
    const first = createSupabaseBrowserClient('http://127.0.0.1:54421', 'public-anon-key');
    const second = createSupabaseBrowserClient('http://127.0.0.1:54421', 'public-anon-key');

    expect(first).not.toBe(second);
    expect(readCredentials(first)).toEqual({
      url: 'http://127.0.0.1:54421',
      key: 'public-anon-key',
    });
  });
});
