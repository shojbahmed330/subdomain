import type { SiteRouteSyncSite, SiteRouteSyncSubdomain } from './site-route-sync.ts';

/**
 * Shared operator-only Postgres snapshot loader for the `SITES` KV rebuild and
 * read-only route reconciliation CLIs.
 *
 * SECURITY
 * - Reads the service-role key from server-side environment only and never
 *   echoes env values, credentials or response bodies in errors.
 * - Every row from the REST API is validated against the expected shape before
 *   it can influence KV reads/writes.
 * - Runs with the full service-role key, so this module must never be imported
 *   into client code (`src/`). It lives under `supabase/functions/_shared/`.
 */

const PAGE_SIZE = 1000;
const MAX_PAGES = 1000;
const REQUEST_TIMEOUT_MS = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SupabaseOperatorConfig {
  readonly supabaseUrl: string;
  readonly serviceRoleKey: string;
}

function requireEnv(env: Record<string, string | undefined>, name: string): string {
  const value = env[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Validates the operator Supabase environment. Error messages name variables
 * and rules only; they never include the provided values.
 */
export function readSupabaseOperatorConfig(env: Record<string, string | undefined>): {
  supabaseUrl: string;
  serviceRoleKey: string;
} {
  const rawUrl = requireEnv(env, 'SUPABASE_URL').trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('SUPABASE_URL must be a valid http(s) URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('SUPABASE_URL must be a valid http(s) URL.');
  }

  const serviceRoleKey = requireEnv(env, 'SUPABASE_SERVICE_ROLE_KEY');
  if (/\s/.test(serviceRoleKey)) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY must not contain whitespace.');
  }
  if (serviceRoleKey.startsWith('sb_publishable_')) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY must not be a publishable key.');
  }
  return { supabaseUrl: rawUrl, serviceRoleKey };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function isUuidString(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

async function fetchPage(
  url: string,
  serviceRoleKey: string,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  type FetchOutcome =
    | { readonly ok: true; readonly response: Response }
    | { readonly ok: false; readonly errorName: string };
  let outcome: FetchOutcome;
  try {
    const response = await fetchImpl(url, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    outcome = { ok: true, response };
  } catch (error) {
    outcome = {
      ok: false,
      errorName: error instanceof Error && error.name.length > 0 ? error.name : 'UnknownError',
    };
  }
  if (!outcome.ok) {
    throw new Error(`Supabase request failed (${outcome.errorName}).`);
  }
  const { response } = outcome;
  if (!response.ok) {
    throw new Error(`Supabase request failed (HTTP ${response.status}).`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error('Supabase returned an unreadable response.');
  }
}

/** Keyset-paginates a table ordered by id; stops on the first empty page. */
async function fetchAllRows(
  config: SupabaseOperatorConfig,
  table: 'sites' | 'subdomains',
  select: string,
  fetchImpl: typeof fetch,
): Promise<unknown[]> {
  const rows: unknown[] = [];
  let lastId: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(`${config.supabaseUrl}/rest/v1/${table}`);
    url.searchParams.set('select', select);
    url.searchParams.set('order', 'id.asc');
    url.searchParams.set('limit', String(PAGE_SIZE));
    if (lastId !== null) {
      url.searchParams.set('id', `gt.${lastId}`);
    }

    const body = await fetchPage(url.toString(), config.serviceRoleKey, fetchImpl);
    if (!isUnknownArray(body)) {
      throw new Error(`Loading ${table} returned an unexpected response.`);
    }
    if (body.length === 0) return rows;

    rows.push(...body);
    const last = body[body.length - 1];
    if (!isRecord(last) || !isUuidString(last.id)) {
      throw new Error(`Loading ${table} returned an unexpected row shape.`);
    }
    lastId = last.id.toLowerCase();
  }
  throw new Error(`Loading ${table} exceeded the page limit.`);
}

function mapSnapshot(
  siteRows: readonly unknown[],
  subdomainRows: readonly unknown[],
): { sites: SiteRouteSyncSite[]; subdomains: SiteRouteSyncSubdomain[] } {
  const sites = siteRows.map((row): SiteRouteSyncSite => {
    if (
      !isRecord(row) ||
      !isUuidString(row.id) ||
      !isUuidString(row.organization_id) ||
      !isNonEmptyString(row.status)
    ) {
      throw new Error('Unexpected sites row shape.');
    }
    return {
      id: row.id.toLowerCase(),
      organizationId: row.organization_id.toLowerCase(),
      status: row.status,
    };
  });

  const subdomains = subdomainRows.map((row): SiteRouteSyncSubdomain => {
    if (
      !isRecord(row) ||
      !isUuidString(row.id) ||
      !isUuidString(row.site_id) ||
      !isUuidString(row.organization_id) ||
      !isNonEmptyString(row.hostname) ||
      !isNonEmptyString(row.status) ||
      !isNonEmptyString(row.updated_at)
    ) {
      throw new Error('Unexpected subdomains row shape.');
    }
    return {
      id: row.id.toLowerCase(),
      siteId: row.site_id.toLowerCase(),
      organizationId: row.organization_id.toLowerCase(),
      hostname: row.hostname,
      status: row.status,
      updatedAt: row.updated_at,
    };
  });

  return { sites, subdomains };
}

/**
 * Loads every site and subdomain row from Postgres with the service-role key
 * using keyset pagination (`id.asc`) and validates every row shape.
 */
export async function loadSiteRouteSnapshot(
  config: SupabaseOperatorConfig,
  fetchImpl?: typeof fetch,
): Promise<{ sites: SiteRouteSyncSite[]; subdomains: SiteRouteSyncSubdomain[] }> {
  const fetchImplementation: typeof fetch = fetchImpl ?? fetch;
  const [siteRows, subdomainRows] = await Promise.all([
    fetchAllRows(config, 'sites', 'id,organization_id,status', fetchImplementation),
    fetchAllRows(
      config,
      'subdomains',
      'id,site_id,organization_id,hostname,status,updated_at',
      fetchImplementation,
    ),
  ]);
  return mapSnapshot(siteRows, subdomainRows);
}
