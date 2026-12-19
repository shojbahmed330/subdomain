/**
 * Router Worker request handling.
 *
 * The Router Worker identifies a one-level subdomain under the configured root
 * domain and looks up its route in the optional `SITES` KV namespace. Only a
 * published site with an active subdomain produces a route; everything else is
 * a 404. R2 artefact serving arrives in Phase 5. No customer code runs here,
 * and no secret or request host is echoed in error responses.
 */

import {
  parseSiteRoute,
  siteRouteKey,
  type SiteRouteKv,
} from '../../../supabase/functions/_shared/cloudflare/site-route';

export const ROUTER_HEALTH_PATH = '/__router/health';

export const DEFAULT_RESERVED_LABELS: readonly string[] = Object.freeze([
  'admin',
  'api',
  'app',
  'billing',
  'cdn',
  'dashboard',
  'mail',
  'status',
  'support',
  'www',
]);

const BARE_HOSTNAME = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;
const DNS_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const HOST_CHARACTERS = /^[a-z0-9.-]+$/;
const PORT_SUFFIX = /^(.+):(\d{1,5})$/;

export type HostParseFailure =
  | 'missing-host'
  | 'invalid-host'
  | 'invalid-root'
  | 'apex'
  | 'outside-root'
  | 'nested-subdomain'
  | 'invalid-label'
  | 'reserved-label';

export type HostParseResult =
  | { readonly ok: true; readonly label: string; readonly hostname: string }
  | { readonly ok: false; readonly reason: HostParseFailure };

export interface RouterOptions {
  readonly rootDomain?: string | undefined;
  readonly reservedLabels?: readonly string[];
  /** Optional KV binding; when absent the Worker returns the Step 3.2a scaffold response. */
  readonly siteRoutes?: SiteRouteKv | undefined;
}

export interface RouterEnv {
  readonly SITES_ROOT_DOMAIN?: string | undefined;
  readonly SITES?: SiteRouteKv | undefined;
}

function normaliseRootDomain(rootDomain: string | undefined): string | null {
  if (rootDomain === undefined) return null;
  const normalised = rootDomain.trim().toLowerCase().replace(/\.$/, '');
  return BARE_HOSTNAME.test(normalised) ? normalised : null;
}

function normaliseHost(hostHeader: string | null): string | null {
  if (hostHeader === null) return null;
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.length === 0 || /[\s/\\[\]]/.test(trimmed)) return null;

  const withoutPort = trimmed.replace(PORT_SUFFIX, '$1');
  if (withoutPort.includes(':')) return null;

  const withoutTrailingDot = withoutPort.endsWith('.') ? withoutPort.slice(0, -1) : withoutPort;
  if (withoutTrailingDot.length === 0 || !HOST_CHARACTERS.test(withoutTrailingDot)) {
    return null;
  }
  return withoutTrailingDot;
}

/**
 * Classifies a Host header as a supported customer subdomain, or explains why
 * it is rejected. Only `<label>.<root>` is accepted: no apex, no nested labels,
 * no reserved infrastructure labels and no punycode labels.
 */
export function parseSiteHost(
  hostHeader: string | null,
  rootDomain: string | undefined,
  reservedLabels: readonly string[] = DEFAULT_RESERVED_LABELS,
): HostParseResult {
  const root = normaliseRootDomain(rootDomain);
  if (root === null) return { ok: false, reason: 'invalid-root' };

  const hostname = normaliseHost(hostHeader);
  if (hostname === null) {
    return {
      ok: false,
      reason:
        hostHeader === null || hostHeader.trim().length === 0 ? 'missing-host' : 'invalid-host',
    };
  }

  if (hostname === root) return { ok: false, reason: 'apex' };

  const suffix = `.${root}`;
  if (!hostname.endsWith(suffix)) return { ok: false, reason: 'outside-root' };

  const label = hostname.slice(0, -suffix.length);
  if (label.includes('.')) return { ok: false, reason: 'nested-subdomain' };
  if (!DNS_LABEL.test(label) || label.startsWith('xn--')) {
    return { ok: false, reason: 'invalid-label' };
  }

  const reserved = new Set(
    reservedLabels.map((entry) => entry.trim().toLowerCase()).filter((entry) => entry.length > 0),
  );
  if (reserved.has(label)) return { ok: false, reason: 'reserved-label' };

  return { ok: true, label, hostname };
}

function baseHeaders(contentType: string): Headers {
  return new Headers({
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
}

function textResponse(
  status: number,
  body: string,
  method: string,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers = baseHeaders('text/plain; charset=utf-8');
  for (const [name, value] of Object.entries(extraHeaders)) {
    headers.set(name, value);
  }
  return new Response(method === 'HEAD' ? null : body, { status, headers });
}

export async function handleRouterRequest(
  request: Request,
  options: RouterOptions = {},
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return textResponse(405, 'Method not allowed.\n', method, { Allow: 'GET, HEAD' });
  }

  const url = new URL(request.url);
  if (url.pathname === ROUTER_HEALTH_PATH) {
    const body = JSON.stringify({ ok: true, service: 'router', status: 'ok' });
    return new Response(method === 'HEAD' ? null : body, {
      status: 200,
      headers: baseHeaders('application/json; charset=utf-8'),
    });
  }

  const root = normaliseRootDomain(options.rootDomain);
  if (root === null) {
    return textResponse(
      503,
      'Router configuration error: SITES_ROOT_DOMAIN is missing or invalid.\n',
      method,
    );
  }

  const parsed = parseSiteHost(request.headers.get('Host'), root, options.reservedLabels);
  if (!parsed.ok) {
    return textResponse(404, 'Not found.\n', method);
  }

  // No KV binding yet (Step 3.2a scaffold): keep the clearly marked placeholder.
  if (options.siteRoutes === undefined) {
    return textResponse(
      200,
      'Router Worker scaffold: site serving is not configured yet.\n',
      method,
    );
  }

  let raw: string | null;
  try {
    raw = await options.siteRoutes.get(siteRouteKey(parsed.hostname));
  } catch {
    return textResponse(503, 'Site routing is temporarily unavailable.\n', method);
  }

  const route = parseSiteRoute(raw);
  if (route === null) {
    return textResponse(404, 'Not found.\n', method);
  }

  // The route exists and is active; artefact serving from R2 arrives in Phase 5.
  return textResponse(
    200,
    'Site route is active; content serving is not configured yet.\n',
    method,
  );
}
