/**
 * KV contract shared by the control plane (Edge Functions) and the Router Worker.
 *
 * A route record exists only for a published site with an active subdomain.
 * Hostnames are lower-case and one-level under the configured root; the Router
 * Worker still re-validates the request Host before reading KV.
 */

export const SITE_ROUTE_KEY_PREFIX = 'site:';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HOSTNAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export interface SiteRouteRecord {
  readonly organizationId: string;
  readonly siteId: string;
  readonly hostname: string;
  readonly status: 'active';
  readonly artifactPrefix: string | null;
  readonly updatedAt: string;
}

export interface SiteRouteInput {
  readonly organizationId: string;
  readonly siteId: string;
  readonly hostname: string;
  readonly siteStatus: string;
  readonly subdomainStatus: string;
  readonly artifactPrefix?: string | null;
  readonly updatedAt: string;
}

/** Read binding used by the Router Worker. */
export interface SiteRouteKv {
  get(key: string): Promise<string | null>;
}

/** Write operations used by the server-side sync path. */
export interface SiteRouteKvWrite {
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

function normaliseHostname(hostname: string): string | null {
  const normalised = hostname.trim().toLowerCase().replace(/\.$/, '');
  return HOSTNAME.test(normalised) ? normalised : null;
}

/** Normalises a one-level hostname (trim, lower-case, drop trailing dot) or null. */
export function normaliseSiteHostname(hostname: string): string | null {
  return normaliseHostname(hostname);
}

export function siteRouteKey(hostname: string): string {
  return `${SITE_ROUTE_KEY_PREFIX}${hostname.trim().toLowerCase().replace(/\.$/, '')}`;
}

/**
 * True when `hostname` is a normalised one-level subdomain of `rootDomain`
 * (e.g. `shop.livocal.tech` under `livocal.tech`). Nested labels, a different
 * root and malformed names all return false.
 */
export function isSiteHostUnderRoot(hostname: string, rootDomain: string): boolean {
  const normalisedHost = normaliseHostname(hostname);
  const normalisedRoot = rootDomain.trim().toLowerCase().replace(/\.$/, '');
  if (normalisedHost === null || !HOSTNAME.test(normalisedRoot)) return false;
  const suffix = `.${normalisedRoot}`;
  if (!normalisedHost.endsWith(suffix)) return false;
  const label = normalisedHost.slice(0, -suffix.length);
  return label.length > 0 && !label.includes('.');
}

/**
 * Returns the KV record to write for a site/subdomain pair, or null when the
 * pair must not be routable (draft/suspended/deleted site or non-active
 * subdomain). Callers should delete the KV key when this returns null.
 */
export function buildSiteRoute(input: SiteRouteInput): SiteRouteRecord | null {
  if (input.siteStatus !== 'published' || input.subdomainStatus !== 'active') {
    return null;
  }
  if (!UUID.test(input.organizationId) || !UUID.test(input.siteId)) {
    return null;
  }

  const hostname = normaliseHostname(input.hostname);
  if (hostname === null || !input.updatedAt.trim()) {
    return null;
  }

  const artifactPrefix =
    input.artifactPrefix === undefined ||
    input.artifactPrefix === null ||
    input.artifactPrefix === ''
      ? null
      : input.artifactPrefix;

  return Object.freeze({
    organizationId: input.organizationId,
    siteId: input.siteId,
    hostname,
    status: 'active' as const,
    artifactPrefix,
    updatedAt: input.updatedAt,
  });
}

export function serializeSiteRoute(record: SiteRouteRecord): string {
  return JSON.stringify(record);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function parseSiteRoute(raw: string | null): SiteRouteRecord | null {
  if (raw === null || raw.trim().length === 0) return null;

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(value)) return null;
  if (value['status'] !== 'active') return null;
  if (typeof value['organizationId'] !== 'string' || !UUID.test(value['organizationId'])) {
    return null;
  }
  if (typeof value['siteId'] !== 'string' || !UUID.test(value['siteId'])) return null;
  if (typeof value['hostname'] !== 'string') return null;
  if (typeof value['updatedAt'] !== 'string' || value['updatedAt'].trim().length === 0) {
    return null;
  }
  if (
    value['artifactPrefix'] !== null &&
    (typeof value['artifactPrefix'] !== 'string' || value['artifactPrefix'].trim().length === 0)
  ) {
    return null;
  }

  const hostname = normaliseHostname(value['hostname']);
  if (hostname === null) return null;

  return Object.freeze({
    organizationId: value['organizationId'],
    siteId: value['siteId'],
    hostname,
    status: 'active' as const,
    artifactPrefix: value['artifactPrefix'],
    updatedAt: value['updatedAt'],
  });
}

/**
 * Idempotently writes or deletes the KV route for a site/subdomain pair.
 * Callers must use their own retry/idempotency policy; the operation is safe to
 * repeat because it derives the key from the hostname and the value from the
 * current database state.
 */
export async function syncSiteRoute(
  kv: SiteRouteKvWrite,
  input: SiteRouteInput,
): Promise<'written' | 'deleted'> {
  const key = siteRouteKey(input.hostname);
  const record = buildSiteRoute(input);

  if (record === null) {
    await kv.delete(key);
    return 'deleted';
  }

  await kv.put(key, serializeSiteRoute(record));
  return 'written';
}

export async function deleteSiteRoute(kv: SiteRouteKvWrite, hostname: string): Promise<void> {
  await kv.delete(siteRouteKey(hostname));
}
