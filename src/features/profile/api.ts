import { queryOptions } from '@tanstack/react-query';

import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/types/database';

/**
 * Typed data access for the signed-in user's profile.
 *
 * RLS is the security boundary: these queries are scoped by `id = auth.uid()`
 * in Postgres. The explicit filter below keeps the intent readable and lets the
 * query planner use the primary key; it is not what enforces isolation.
 */

export type Profile = Database['public']['Tables']['profiles']['Row'];
export type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

export const profileQueryKey = ['profiles', 'current'] as const;

async function requireAuthenticatedUserId(): Promise<string> {
  const { data, error } = await getSupabaseClient().auth.getUser();

  if (error !== null) {
    throw new Error(`Could not resolve the current user: ${error.message}`);
  }
  if (data.user === null) {
    throw new Error('Could not resolve the current user: no authenticated session.');
  }

  return data.user.id;
}

/** Returns the signed-in user's profile, or null if the row is missing. */
export async function fetchCurrentProfile(): Promise<Profile | null> {
  const userId = await requireAuthenticatedUserId();

  const { data, error } = await getSupabaseClient()
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error !== null) {
    throw new Error(`Could not load the profile: ${error.message}`);
  }

  return data;
}

/** Updates the signed-in user's profile and returns the stored row. */
export async function updateCurrentProfile(patch: ProfileUpdate): Promise<Profile> {
  const userId = await requireAuthenticatedUserId();

  const { data, error } = await getSupabaseClient()
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('*')
    .single();

  if (error !== null) {
    throw new Error(`Could not update the profile: ${error.message}`);
  }

  return data;
}

/** Query options for screens that arrive in a later step. */
export function currentProfileQueryOptions() {
  return queryOptions({
    queryKey: profileQueryKey,
    queryFn: fetchCurrentProfile,
  });
}
