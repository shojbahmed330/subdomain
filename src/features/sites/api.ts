import { queryOptions } from '@tanstack/react-query';

import { getSupabaseClient } from '@/lib/supabase/client';
import type { Database } from '@/types/database';

/**
 * Sites and subdomains data access. Every request uses the typed browser client
 * with the public anon key; RLS, triggers and plan-limit checks in Postgres are
 * the security boundary. Components never call `supabase.from()` directly.
 */

export type Site = Database['public']['Tables']['sites']['Row'];
export type Subdomain = Database['public']['Tables']['subdomains']['Row'];

export type SiteStatus = 'draft' | 'published' | 'suspended' | 'deleted';
export type SubdomainStatus = 'reserved' | 'active' | 'disabled';

export type SitesErrorCode =
  | 'not_authenticated'
  | 'not_allowed'
  | 'not_found'
  | 'conflict'
  | 'limit_reached'
  | 'invalid'
  | 'network'
  | 'unknown';

export interface SitesError {
  readonly code: SitesErrorCode;
  readonly message: string;
}

export type SitesResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: SitesError };

export const SITE_ERROR_MESSAGES = {
  notAllowed: 'You do not have permission to perform this action.',
  notFound: 'This site could not be found.',
  network: 'Unable to reach the server. Please try again.',
  unknown: 'Something went wrong. Please try again.',
  websitesLimit: "Your plan's website limit has been reached.",
  subdomainsLimit: "Your plan's subdomain limit has been reached.",
  subdomainTaken: 'This subdomain is already taken.',
  siteSlugConflict: 'A site with this slug already exists.',
  invalidSubdomain: 'Choose a valid one-level subdomain.',
  invalidSiteSlug: 'Choose a valid site slug.',
} as const;

interface DatabaseErrorLike {
  readonly code?: string | null;
  readonly message?: string | null;
  readonly name?: string | null;
  readonly status?: number | null;
}

export function mapSitesError(error: DatabaseErrorLike | null): SitesError {
  const code = error?.code ?? '';
  const message = (error?.message ?? '').toLowerCase();
  const name = error?.name ?? '';

  if (message.includes('plan limit reached for websites')) {
    return { code: 'limit_reached', message: SITE_ERROR_MESSAGES.websitesLimit };
  }
  if (message.includes('plan limit reached for subdomains')) {
    return { code: 'limit_reached', message: SITE_ERROR_MESSAGES.subdomainsLimit };
  }
  if (message.includes('subdomains_hostname_key')) {
    return { code: 'conflict', message: SITE_ERROR_MESSAGES.subdomainTaken };
  }
  if (message.includes('sites_organization_slug_key')) {
    return { code: 'conflict', message: SITE_ERROR_MESSAGES.siteSlugConflict };
  }
  if (message.includes('subdomains_label_check')) {
    return { code: 'invalid', message: SITE_ERROR_MESSAGES.invalidSubdomain };
  }
  if (message.includes('subdomains_root_domain_check')) {
    return { code: 'invalid', message: 'The configured sites root domain is invalid.' };
  }
  if (message.includes('sites_slug_check')) {
    return { code: 'invalid', message: SITE_ERROR_MESSAGES.invalidSiteSlug };
  }
  if (message.includes('sites_name_check')) {
    return { code: 'invalid', message: 'Enter a valid site name.' };
  }
  if (
    code === '42501' ||
    message.includes('permission denied') ||
    message.includes('row-level security')
  ) {
    return { code: 'not_allowed', message: SITE_ERROR_MESSAGES.notAllowed };
  }
  if (code === '23505' || message.includes('duplicate key')) {
    return { code: 'conflict', message: 'This item already exists.' };
  }
  if (
    code === '23514' ||
    message.includes('check constraint') ||
    message.includes('violates check')
  ) {
    return { code: 'invalid', message: 'Check the highlighted fields and try again.' };
  }
  if (
    name === 'AuthRetryableFetchError' ||
    error?.status === 0 ||
    message.includes('failed to fetch') ||
    message.includes('fetch failed') ||
    message.includes('network')
  ) {
    return { code: 'network', message: SITE_ERROR_MESSAGES.network };
  }

  return { code: 'unknown', message: SITE_ERROR_MESSAGES.unknown };
}

function mapUnexpectedError(cause: unknown): SitesError {
  if (cause instanceof Error && /fetch|network/i.test(cause.message)) {
    return { code: 'network', message: SITE_ERROR_MESSAGES.network };
  }
  return { code: 'unknown', message: SITE_ERROR_MESSAGES.unknown };
}

function failure<T>(code: SitesErrorCode, message: string): SitesResult<T> {
  return { ok: false, error: { code, message } };
}

export async function listSites(orgId: string): Promise<SitesResult<Site[]>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('sites')
      .select('*')
      .eq('organization_id', orgId)
      .neq('status', 'deleted')
      .order('created_at', { ascending: false });

    if (error !== null) return { ok: false, error: mapSitesError(error) };
    return { ok: true, data: data ?? [] };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export async function getSite(siteId: string): Promise<SitesResult<Site>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('sites')
      .select('*')
      .eq('id', siteId)
      .maybeSingle();

    if (error !== null) return { ok: false, error: mapSitesError(error) };
    if (data === null) return failure('not_found', SITE_ERROR_MESSAGES.notFound);
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export interface CreateSiteInput {
  readonly name: string;
  readonly slug: string;
}

export async function createSite(
  orgId: string,
  input: CreateSiteInput,
): Promise<SitesResult<Site>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('sites')
      .insert({ organization_id: orgId, name: input.name, slug: input.slug })
      .select('*')
      .single();

    if (error !== null) return { ok: false, error: mapSitesError(error) };
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export interface UpdateSiteInput {
  readonly name?: string;
  readonly slug?: string;
  readonly status?: SiteStatus;
}

export async function updateSite(
  siteId: string,
  patch: UpdateSiteInput,
): Promise<SitesResult<Site>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('sites')
      .update(patch)
      .eq('id', siteId)
      .select('*')
      .single();

    if (error !== null) return { ok: false, error: mapSitesError(error) };
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export async function listSiteSubdomains(siteId: string): Promise<SitesResult<Subdomain[]>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('subdomains')
      .select('*')
      .eq('site_id', siteId)
      .order('created_at', { ascending: true });

    if (error !== null) return { ok: false, error: mapSitesError(error) };
    return { ok: true, data: data ?? [] };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export interface CreateSubdomainInput {
  readonly organizationId: string;
  readonly siteId: string;
  readonly label: string;
  readonly rootDomain: string;
  readonly isPrimary?: boolean;
}

export async function createSubdomain(
  input: CreateSubdomainInput,
): Promise<SitesResult<Subdomain>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('subdomains')
      .insert({
        organization_id: input.organizationId,
        site_id: input.siteId,
        label: input.label,
        root_domain: input.rootDomain,
        is_primary: input.isPrimary ?? false,
      })
      .select('*')
      .single();

    if (error !== null) return { ok: false, error: mapSitesError(error) };
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export async function releaseSubdomain(subdomainId: string): Promise<SitesResult<Subdomain>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('subdomains')
      .update({ status: 'disabled' })
      .eq('id', subdomainId)
      .select('*')
      .single();

    if (error !== null) return { ok: false, error: mapSitesError(error) };
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export function unwrapSitesResult<T>(result: SitesResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
}

export const sitesQueryKeys = {
  list: (orgId: string) => ['organizations', orgId, 'sites'] as const,
  site: (orgId: string, siteId: string) => ['organizations', orgId, 'sites', siteId] as const,
  subdomains: (orgId: string, siteId: string) =>
    ['organizations', orgId, 'sites', siteId, 'subdomains'] as const,
};

export function sitesQueryOptions(orgId: string) {
  return queryOptions({
    queryKey: sitesQueryKeys.list(orgId),
    queryFn: async () => unwrapSitesResult(await listSites(orgId)),
  });
}

export function siteQueryOptions(orgId: string, siteId: string) {
  return queryOptions({
    queryKey: sitesQueryKeys.site(orgId, siteId),
    queryFn: async () => unwrapSitesResult(await getSite(siteId)),
  });
}

export function siteSubdomainsQueryOptions(orgId: string, siteId: string) {
  return queryOptions({
    queryKey: sitesQueryKeys.subdomains(orgId, siteId),
    queryFn: async () => unwrapSitesResult(await listSiteSubdomains(siteId)),
  });
}
