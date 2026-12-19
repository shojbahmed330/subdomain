import type { SiteRouteKvWrite } from '../_shared/cloudflare/site-route.ts';
import {
  SiteRouteIntegrityError,
  syncSiteRoutesForSite,
  type SiteRouteSyncOutcome,
  type SiteRouteSyncSite,
  type SiteRouteSyncSubdomain,
} from '../_shared/cloudflare/site-route-sync.ts';

/**
 * HTTP handler for the `sync-site-route` Edge Function.
 *
 * Security model:
 * - Caller must present a Supabase user access token (`Authorization: Bearer`).
 * - The gateway verifies the token and loads the site/subdomains using the
 *   caller's token, so Postgres RLS applies; owners/admins of the site's
 *   organization are required (members get 403).
 * - The KV value is always derived from the current database rows — request
 *   input only selects the site id, never a hostname, status or KV value.
 * - No Cloudflare secret ever reaches the response or logs; failures return
 *   static messages and retries are safe because the sync is idempotent.
 */

const SITE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 4096;
const MAX_TOKEN_LENGTH = 8192;

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const PREFLIGHT_HEADERS: Readonly<Record<string, string>> = {
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Max-Age': '600',
};

export interface SyncSiteRouteUser {
  readonly id: string;
}

export type LoadSyncSiteRouteResult =
  | { readonly status: 'not_found' }
  | { readonly status: 'forbidden' }
  | {
      readonly status: 'ok';
      readonly site: SiteRouteSyncSite;
      readonly subdomains: readonly SiteRouteSyncSubdomain[];
    };

export type SyncSiteRouteErrorStage =
  'verify_access_token' | 'load_site' | 'sync_routes' | 'integrity';

export interface SyncSiteRouteDeps {
  readonly verifyAccessToken: (accessToken: string) => Promise<SyncSiteRouteUser | null>;
  readonly loadSiteForRouteSync: (input: {
    readonly accessToken: string;
    readonly siteId: string;
  }) => Promise<LoadSyncSiteRouteResult>;
  readonly siteRouteKv: SiteRouteKvWrite;
  /** Configured sites root domain (validated `CLOUDFLARE_SITES_ROOT_DOMAIN`). */
  readonly sitesRootDomain: string;
  /** Exact browser origin allowed for CORS (e.g. `https://dashboard.example`). */
  readonly allowedOrigin?: string;
  /** Server-side error reporting; receives no request data, tokens or messages. */
  readonly reportError?: (context: {
    readonly stage: SyncSiteRouteErrorStage;
    readonly errorName: string;
  }) => void;
}

interface ResponseOptions {
  readonly headers?: Readonly<Record<string, string>>;
}

function jsonResponse(status: number, body: unknown, options: ResponseOptions = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      ...options.headers,
    },
  });
}

function jsonError(status: number, error: string, options: ResponseOptions = {}): Response {
  return jsonResponse(status, { ok: false, error }, options);
}

function corsHeadersFor(
  request: Request,
  allowedOrigin: string | undefined,
): { readonly rejected: boolean; readonly headers: Record<string, string> } {
  const origin = request.headers.get('origin');
  if (origin === null) return { rejected: false, headers: {} };
  const allowed = allowedOrigin?.trim().replace(/\/+$/, '') ?? '';
  if (allowed.length > 0 && origin === allowed) {
    return {
      rejected: false,
      headers: { 'Access-Control-Allow-Origin': allowed, Vary: 'Origin' },
    };
  }
  return { rejected: true, headers: {} };
}

function bearerToken(header: string | null): string | null {
  if (header === null) return null;
  const match = /^Bearer[ \t]+(\S+)$/i.exec(header.trim());
  if (match === null) return null;
  const token = match[1];
  if (token === undefined || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
  return token;
}

function parseSiteId(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 1 || keys[0] !== 'siteId') return null;
  const value = record['siteId'];
  if (typeof value !== 'string' || !SITE_ID_PATTERN.test(value)) return null;
  return value.toLowerCase();
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

function report(deps: SyncSiteRouteDeps, stage: SyncSiteRouteErrorStage, error: unknown): void {
  deps.reportError?.({ stage, errorName: errorName(error) });
}

/**
 * Handles one request to `sync-site-route`.
 * Pure with respect to I/O: all auth, database and KV access goes through deps.
 */
export async function handleSyncSiteRouteRequest(
  request: Request,
  deps: SyncSiteRouteDeps,
): Promise<Response> {
  const cors = corsHeadersFor(request, deps.allowedOrigin);
  if (cors.rejected) {
    return jsonError(403, 'Origin not allowed.');
  }
  const headers = cors.headers;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...SECURITY_HEADERS, ...PREFLIGHT_HEADERS, ...headers },
    });
  }

  if (request.method !== 'POST') {
    return jsonError(405, 'Method not allowed.', {
      headers: { ...headers, Allow: 'POST, OPTIONS' },
    });
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType.trim())) {
    return jsonError(415, 'Content-Type must be application/json.', { headers });
  }

  const contentLength = request.headers.get('content-length');
  if (contentLength !== null && Number(contentLength) > MAX_BODY_BYTES) {
    return jsonError(413, 'Request body is too large.', { headers });
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return jsonError(400, 'Send a JSON body with a valid siteId.', { headers });
  }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonError(413, 'Request body is too large.', { headers });
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return jsonError(400, 'Send a JSON body with a valid siteId.', { headers });
  }
  const siteId = parseSiteId(parsedBody);
  if (siteId === null) {
    return jsonError(400, 'Send a JSON body with a valid siteId.', { headers });
  }

  const token = bearerToken(request.headers.get('authorization'));
  if (token === null) {
    return jsonError(401, 'Authentication required.', {
      headers: { ...headers, 'WWW-Authenticate': 'Bearer' },
    });
  }

  let user: SyncSiteRouteUser | null;
  try {
    user = await deps.verifyAccessToken(token);
  } catch (error) {
    report(deps, 'verify_access_token', error);
    return jsonError(503, 'Service temporarily unavailable. Retry is safe.', { headers });
  }
  if (user === null) {
    return jsonError(401, 'Authentication required.', {
      headers: { ...headers, 'WWW-Authenticate': 'Bearer' },
    });
  }

  let loaded: LoadSyncSiteRouteResult;
  try {
    loaded = await deps.loadSiteForRouteSync({ accessToken: token, siteId });
  } catch (error) {
    report(deps, 'load_site', error);
    return jsonError(503, 'Service temporarily unavailable. Retry is safe.', { headers });
  }

  if (loaded.status === 'not_found') {
    return jsonError(404, 'Site not found.', { headers });
  }
  if (loaded.status === 'forbidden') {
    return jsonError(403, 'Only organization owners and admins can sync site routes.', {
      headers,
    });
  }

  let synced: SiteRouteSyncOutcome[];
  try {
    synced = await syncSiteRoutesForSite(deps.siteRouteKv, loaded.site, loaded.subdomains, {
      rootDomain: deps.sitesRootDomain,
    });
  } catch (error) {
    if (error instanceof SiteRouteIntegrityError) {
      report(deps, 'integrity', error);
      return jsonError(500, 'Route sync failed.', { headers });
    }
    report(deps, 'sync_routes', error);
    return jsonError(502, 'Route sync failed. Retry is safe.', { headers });
  }

  return jsonResponse(200, { ok: true, synced }, { headers });
}
