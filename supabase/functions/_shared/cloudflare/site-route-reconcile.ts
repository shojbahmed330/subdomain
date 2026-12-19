import { planSiteRouteRebuild } from './site-route-rebuild.ts';
import type { SiteRouteSyncSite, SiteRouteSyncSubdomain } from './site-route-sync.ts';

/**
 * Read-only reconciliation check for the `SITES` KV namespace.
 *
 * Compares the desired routes derived from Postgres (via the rebuild planner)
 * with the existing keys and route values. It never writes KV and reports only
 * key names and counts, never KV values.
 */

export interface CheckSiteRoutesInput {
  readonly sites: readonly SiteRouteSyncSite[];
  readonly subdomains: readonly SiteRouteSyncSubdomain[];
  readonly existingKeys: readonly string[];
  readonly rootDomain: string;
  readonly readValue: (key: string) => Promise<string | null>;
  readonly prefix?: string;
}

export interface SiteRouteDriftReport {
  readonly activeRoutes: number;
  readonly missingKeys: readonly string[];
  readonly mismatchedKeys: readonly string[];
  readonly orphanKeys: readonly string[];
  readonly checkedValues: number;
  readonly drift: boolean;
}

export async function checkSiteRoutes(input: CheckSiteRoutesInput): Promise<SiteRouteDriftReport> {
  const plan = planSiteRouteRebuild({
    sites: input.sites,
    subdomains: input.subdomains,
    existingKeys: input.existingKeys,
    rootDomain: input.rootDomain,
    ...(input.prefix !== undefined ? { prefix: input.prefix } : {}),
  });

  const existingKeys = new Set(input.existingKeys);
  const missingKeys: string[] = [];
  const mismatchedKeys: string[] = [];
  let checkedValues = 0;

  for (const put of plan.puts) {
    if (!existingKeys.has(put.key)) {
      missingKeys.push(put.key);
      continue;
    }

    checkedValues += 1;
    const value = await input.readValue(put.key);
    if (value === null) {
      missingKeys.push(put.key);
      continue;
    }
    if (value !== put.value) {
      mismatchedKeys.push(put.key);
    }
  }

  const orphanKeys = [...plan.deletes];

  return {
    activeRoutes: plan.puts.length,
    missingKeys,
    mismatchedKeys,
    orphanKeys,
    checkedValues,
    drift: missingKeys.length + mismatchedKeys.length + orphanKeys.length > 0,
  };
}
