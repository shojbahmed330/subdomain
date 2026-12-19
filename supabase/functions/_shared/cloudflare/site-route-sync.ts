import { isSiteHostUnderRoot, syncSiteRoute, type SiteRouteKvWrite } from './site-route.ts';

/**
 * Server-side orchestration for syncing a site's subdomains into the `SITES`
 * KV namespace.
 *
 * The database is the source of truth: every call derives the desired KV state
 * from the current site/subdomain rows and calls `syncSiteRoute`, which is
 * idempotent. Retrying the whole operation after a partial failure converges.
 * No DNS API is involved.
 */

export interface SiteRouteSyncSite {
  readonly id: string;
  readonly organizationId: string;
  readonly status: string;
}

export interface SiteRouteSyncSubdomain {
  readonly id: string;
  readonly siteId: string;
  readonly organizationId: string;
  readonly hostname: string;
  readonly status: string;
  readonly updatedAt: string;
}

export type SiteRouteSyncAction = 'written' | 'deleted';

export interface SiteRouteSyncOutcome {
  readonly hostname: string;
  readonly action: SiteRouteSyncAction;
}

/** Raised when loaded rows violate tenant/site integrity; never retried. */
export class SiteRouteIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SiteRouteIntegrityError';
  }
}

function integrityMessage(): string {
  return 'Subdomain does not belong to the site being synced';
}

export interface SyncSiteRoutesOptions {
  /** When set, every hostname must be one-level under this root or nothing is written. */
  readonly rootDomain?: string;
}

/**
 * Syncs every subdomain of a site into KV.
 *
 * - A key is written only when the site is published and the subdomain active.
 * - Otherwise the key is deleted (draft/suspended/deleted site, reserved/disabled
 *   subdomain), so stale routes never survive a status change.
 * - Subdomains that do not belong to the given site/organization are rejected
 *   before any write, as a defense-in-depth check on top of RLS.
 * - When `rootDomain` is supplied, hostnames outside that root are rejected
 *   before any write (the database stores the root domain per row).
 */
export async function syncSiteRoutesForSite(
  kv: SiteRouteKvWrite,
  site: SiteRouteSyncSite,
  subdomains: readonly SiteRouteSyncSubdomain[],
  options: SyncSiteRoutesOptions = {},
): Promise<SiteRouteSyncOutcome[]> {
  for (const subdomain of subdomains) {
    if (subdomain.siteId !== site.id || subdomain.organizationId !== site.organizationId) {
      throw new SiteRouteIntegrityError(integrityMessage());
    }
    if (
      options.rootDomain !== undefined &&
      !isSiteHostUnderRoot(subdomain.hostname, options.rootDomain)
    ) {
      throw new SiteRouteIntegrityError(
        'Subdomain hostname is outside the configured sites root domain',
      );
    }
  }

  const outcomes: SiteRouteSyncOutcome[] = [];
  for (const subdomain of subdomains) {
    const action = await syncSiteRoute(kv, {
      organizationId: site.organizationId,
      siteId: site.id,
      hostname: subdomain.hostname,
      siteStatus: site.status,
      subdomainStatus: subdomain.status,
      artifactPrefix: null,
      updatedAt: subdomain.updatedAt,
    });
    outcomes.push({ hostname: subdomain.hostname, action });
  }
  return outcomes;
}
