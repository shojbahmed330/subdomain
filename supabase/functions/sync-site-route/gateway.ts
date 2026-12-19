import type {
  SiteRouteSyncSite,
  SiteRouteSyncSubdomain,
} from '../_shared/cloudflare/site-route-sync.ts';
import type { LoadSyncSiteRouteResult, SyncSiteRouteUser } from './handler.ts';

/**
 * Supabase gateway for the `sync-site-route` Edge Function.
 *
 * Uses only the public anon/publishable key plus the caller's access token for
 * every request: there is no service_role usage. RLS on `sites`/`subdomains`
 * and the `is_org_admin` RPC provide tenant isolation and RBAC, and this module
 * additionally validates every response shape before trusting it.
 *
 * Error messages contain only an operation label and HTTP status — never the
 * Authorization header, API key, token or response body.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_TIMEOUT_MS = 8000;

export class SiteRouteGatewayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SiteRouteGatewayError';
  }
}

export interface SupabaseSiteRouteGatewayOptions {
  readonly supabaseUrl: string;
  readonly anonKey: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export interface SupabaseSiteRouteGateway {
  verifyAccessToken(accessToken: string): Promise<SyncSiteRouteUser | null>;
  loadSiteForRouteSync(input: {
    readonly accessToken: string;
    readonly siteId: string;
  }): Promise<LoadSyncSiteRouteResult>;
}

interface JsonResult {
  readonly status: number;
  readonly body: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isUuidString(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** Creates a gateway bound to one Supabase project and fetch implementation. */
export function createSupabaseSiteRouteGateway(
  options: SupabaseSiteRouteGatewayOptions,
): SupabaseSiteRouteGateway {
  const baseUrl = options.supabaseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new TypeError('A valid Supabase URL is required.');
  }
  if (options.anonKey.trim().length === 0) {
    throw new TypeError('A Supabase anon key is required.');
  }
  const anonKey = options.anonKey;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  async function requestJson(
    url: string,
    init: {
      readonly method: 'GET' | 'POST';
      readonly headers: Record<string, string>;
      readonly body?: string;
    },
  ): Promise<JsonResult> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: init.method,
        headers: init.headers,
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: controller.signal,
      });
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        body = undefined;
      }
      return { status: response.status, body };
    } catch (error) {
      if (controller.signal.aborted) {
        throw new SiteRouteGatewayError('Supabase request timed out.');
      }
      const name = error instanceof Error ? error.name : '';
      if (name === 'AbortError' || name === 'TimeoutError') {
        throw new SiteRouteGatewayError('Supabase request timed out.');
      }
      throw new SiteRouteGatewayError('Unable to reach Supabase.');
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function authHeaders(accessToken: string, withJsonBody = false): Record<string, string> {
    return {
      apikey: anonKey,
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(withJsonBody ? { 'Content-Type': 'application/json' } : {}),
    };
  }

  return {
    async verifyAccessToken(accessToken: string): Promise<SyncSiteRouteUser | null> {
      const result = await requestJson(`${baseUrl}/auth/v1/user`, {
        method: 'GET',
        headers: authHeaders(accessToken),
      });

      if (result.status === 401 || result.status === 403) return null;
      if (result.status !== 200) {
        throw new SiteRouteGatewayError(`Auth verification failed (HTTP ${result.status}).`);
      }
      if (!isRecord(result.body) || !isUuidString(result.body.id)) {
        throw new SiteRouteGatewayError('Auth verification returned an unexpected response.');
      }
      return { id: result.body.id.toLowerCase() };
    },

    async loadSiteForRouteSync(input): Promise<LoadSyncSiteRouteResult> {
      const siteId = input.siteId.toLowerCase();
      if (!isUuidString(siteId)) {
        return { status: 'not_found' };
      }

      const siteUrl = new URL(`${baseUrl}/rest/v1/sites`);
      siteUrl.searchParams.set('select', 'id,organization_id,status');
      siteUrl.searchParams.set('id', `eq.${siteId}`);
      siteUrl.searchParams.set('limit', '1');

      const siteResult = await requestJson(siteUrl.toString(), {
        method: 'GET',
        headers: authHeaders(input.accessToken),
      });
      if (siteResult.status !== 200 || !Array.isArray(siteResult.body)) {
        throw new SiteRouteGatewayError(`Loading site failed (HTTP ${siteResult.status}).`);
      }
      if (siteResult.body.length === 0) {
        return { status: 'not_found' };
      }
      if (siteResult.body.length !== 1) {
        throw new SiteRouteGatewayError('Loading site returned an unexpected response.');
      }

      const siteRow: unknown = siteResult.body[0];
      if (!isRecord(siteRow)) {
        throw new SiteRouteGatewayError('Loading site returned an unexpected response.');
      }
      if (
        !isUuidString(siteRow['id']) ||
        !isUuidString(siteRow['organization_id']) ||
        !isNonEmptyString(siteRow['status'])
      ) {
        throw new SiteRouteGatewayError('Loading site returned an unexpected response.');
      }
      if (siteRow['id'].toLowerCase() !== siteId) {
        throw new SiteRouteGatewayError('Loading site returned an unexpected response.');
      }

      const site: SiteRouteSyncSite = {
        id: siteRow['id'].toLowerCase(),
        organizationId: siteRow['organization_id'].toLowerCase(),
        status: siteRow['status'],
      };

      const adminResult = await requestJson(`${baseUrl}/rest/v1/rpc/is_org_admin`, {
        method: 'POST',
        headers: authHeaders(input.accessToken, true),
        body: JSON.stringify({ org_id: site.organizationId }),
      });
      if (adminResult.status !== 200 || typeof adminResult.body !== 'boolean') {
        throw new SiteRouteGatewayError(`Authorization check failed (HTTP ${adminResult.status}).`);
      }
      if (!adminResult.body) {
        return { status: 'forbidden' };
      }

      const subdomainsUrl = new URL(`${baseUrl}/rest/v1/subdomains`);
      subdomainsUrl.searchParams.set(
        'select',
        'id,site_id,organization_id,hostname,status,updated_at',
      );
      subdomainsUrl.searchParams.set('site_id', `eq.${siteId}`);
      subdomainsUrl.searchParams.set('order', 'created_at.asc');

      const subdomainsResult = await requestJson(subdomainsUrl.toString(), {
        method: 'GET',
        headers: authHeaders(input.accessToken),
      });
      if (subdomainsResult.status !== 200 || !Array.isArray(subdomainsResult.body)) {
        throw new SiteRouteGatewayError(
          `Loading subdomains failed (HTTP ${subdomainsResult.status}).`,
        );
      }

      const subdomains: SiteRouteSyncSubdomain[] = [];
      for (const row of subdomainsResult.body) {
        if (!isRecord(row)) {
          throw new SiteRouteGatewayError('Loading subdomains returned an unexpected response.');
        }
        const id = row['id'];
        const siteIdValue = row['site_id'];
        const organizationId = row['organization_id'];
        const hostname = row['hostname'];
        const status = row['status'];
        const updatedAt = row['updated_at'];
        if (
          !isUuidString(id) ||
          !isUuidString(siteIdValue) ||
          !isUuidString(organizationId) ||
          !isNonEmptyString(hostname) ||
          !isNonEmptyString(status) ||
          !isNonEmptyString(updatedAt)
        ) {
          throw new SiteRouteGatewayError('Loading subdomains returned an unexpected response.');
        }
        subdomains.push({
          id: id.toLowerCase(),
          siteId: siteIdValue.toLowerCase(),
          organizationId: organizationId.toLowerCase(),
          hostname,
          status,
          updatedAt,
        });
      }

      return { status: 'ok', site, subdomains };
    },
  };
}
