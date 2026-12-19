import {
  buildSiteRoute,
  isSiteHostUnderRoot,
  serializeSiteRoute,
  siteRouteKey,
  SITE_ROUTE_KEY_PREFIX,
  type SiteRouteKvWrite,
} from './site-route.ts';
import {
  SiteRouteIntegrityError,
  type SiteRouteSyncSite,
  type SiteRouteSyncSubdomain,
} from './site-route-sync.ts';

/**
 * Rebuild/repair planner for the `SITES` KV namespace.
 *
 * The database is the source of truth. Given a snapshot of sites, subdomains
 * and the keys currently in KV, the planner computes:
 * - `puts`: every route that must exist for published+active pairs;
 * - `deletes`: existing `site:` keys that no longer correspond to such a pair
 *   (orphans, disabled/reserved routes, stale values for deleted rows).
 *
 * Applying the plan is idempotent. Keys outside the `site:` prefix are never
 * touched.
 */

export interface SiteRouteRebuildPut {
  readonly key: string;
  readonly value: string;
  readonly hostname: string;
}

export interface SiteRouteRebuildPlan {
  readonly puts: readonly SiteRouteRebuildPut[];
  readonly deletes: readonly string[];
}

export interface PlanSiteRouteRebuildInput {
  readonly sites: readonly SiteRouteSyncSite[];
  readonly subdomains: readonly SiteRouteSyncSubdomain[];
  readonly existingKeys: readonly string[];
  readonly prefix?: string;
  /** When set, every subdomain hostname must be one-level under this root. */
  readonly rootDomain?: string;
}

export function planSiteRouteRebuild(input: PlanSiteRouteRebuildInput): SiteRouteRebuildPlan {
  const sitesById = new Map<string, SiteRouteSyncSite>();
  for (const site of input.sites) {
    if (sitesById.has(site.id)) {
      throw new SiteRouteIntegrityError('Duplicate site id in the rebuild snapshot');
    }
    sitesById.set(site.id, site);
  }

  const desired = new Map<string, SiteRouteRebuildPut>();
  for (const subdomain of input.subdomains) {
    const site = sitesById.get(subdomain.siteId);
    if (site === undefined) {
      throw new SiteRouteIntegrityError('Subdomain references a missing site');
    }
    if (site.organizationId !== subdomain.organizationId) {
      throw new SiteRouteIntegrityError('Subdomain organization does not match its site');
    }
    if (
      input.rootDomain !== undefined &&
      !isSiteHostUnderRoot(subdomain.hostname, input.rootDomain)
    ) {
      throw new SiteRouteIntegrityError(
        'Subdomain hostname is outside the configured sites root domain',
      );
    }

    const record = buildSiteRoute({
      organizationId: site.organizationId,
      siteId: site.id,
      hostname: subdomain.hostname,
      siteStatus: site.status,
      subdomainStatus: subdomain.status,
      artifactPrefix: null,
      updatedAt: subdomain.updatedAt,
    });
    if (record === null) continue;

    const key = siteRouteKey(record.hostname);
    if (!desired.has(key)) {
      desired.set(key, {
        key,
        value: serializeSiteRoute(record),
        hostname: record.hostname,
      });
    }
  }

  const prefix = input.prefix ?? SITE_ROUTE_KEY_PREFIX;
  const existing = [...new Set(input.existingKeys)];
  const deletes = existing
    .filter((key) => key.startsWith(prefix) && !desired.has(key))
    .sort((left, right) => left.localeCompare(right));
  const puts = [...desired.values()].sort((left, right) => left.key.localeCompare(right.key));

  return { puts, deletes };
}

export interface SiteRouteRebuildApplyResult {
  readonly written: number;
  readonly deleted: number;
}

/** Applies a plan: writes all desired routes, then removes orphan keys. */
export async function applySiteRouteRebuildPlan(
  kv: SiteRouteKvWrite,
  plan: SiteRouteRebuildPlan,
): Promise<SiteRouteRebuildApplyResult> {
  let written = 0;
  let deleted = 0;

  for (const put of plan.puts) {
    await kv.put(put.key, put.value);
    written += 1;
  }
  for (const key of plan.deletes) {
    await kv.delete(key);
    deleted += 1;
  }

  return { written, deleted };
}

export interface SiteRouteRebuildSnapshot {
  readonly sites: readonly SiteRouteSyncSite[];
  readonly subdomains: readonly SiteRouteSyncSubdomain[];
}

export interface RunSiteRouteRebuildDeps {
  /** Loads the current database snapshot (source of truth). */
  readonly loadSnapshot: () => Promise<SiteRouteRebuildSnapshot>;
  /** Lists keys currently in the KV namespace (optionally scoped by prefix). */
  readonly listExistingKeys: () => Promise<readonly string[]>;
  readonly kv: SiteRouteKvWrite;
  /** False = dry-run (plan only, no KV calls); true = write the plan. */
  readonly apply: boolean;
  readonly rootDomain?: string;
  readonly prefix?: string;
}

export interface SiteRouteRebuildSummary {
  readonly mode: 'dry-run' | 'apply';
  readonly plannedPuts: readonly string[];
  readonly plannedDeletes: readonly string[];
  readonly written: number;
  readonly deleted: number;
}

/**
 * End-to-end rebuild: load snapshot + existing keys, compute the plan, and
 * write it only when `apply` is true. Planning errors happen before any write;
 * applying is idempotent, so rerunning after a partial failure converges.
 */
export async function runSiteRouteRebuild(
  deps: RunSiteRouteRebuildDeps,
): Promise<SiteRouteRebuildSummary> {
  const snapshot = await deps.loadSnapshot();
  const existingKeys = await deps.listExistingKeys();
  const plan = planSiteRouteRebuild({
    sites: snapshot.sites,
    subdomains: snapshot.subdomains,
    existingKeys,
    ...(deps.prefix !== undefined ? { prefix: deps.prefix } : {}),
    ...(deps.rootDomain !== undefined ? { rootDomain: deps.rootDomain } : {}),
  });

  let written = 0;
  let deleted = 0;
  if (deps.apply) {
    const result = await applySiteRouteRebuildPlan(deps.kv, plan);
    written = result.written;
    deleted = result.deleted;
  }

  return {
    mode: deps.apply ? 'apply' : 'dry-run',
    plannedPuts: plan.puts.map((put) => put.key),
    plannedDeletes: plan.deletes,
    written,
    deleted,
  };
}
