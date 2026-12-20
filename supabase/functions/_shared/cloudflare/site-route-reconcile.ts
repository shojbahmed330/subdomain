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

/** Maximum concurrent KV value reads during one reconciliation check. */
export const SITE_ROUTE_CHECK_READ_CONCURRENCY = 8;

type ReadOutcome = 'ok' | 'missing' | 'mismatch';

export async function checkSiteRoutes(input: CheckSiteRoutesInput): Promise<SiteRouteDriftReport> {
  const plan = planSiteRouteRebuild({
    sites: input.sites,
    subdomains: input.subdomains,
    existingKeys: input.existingKeys,
    rootDomain: input.rootDomain,
    ...(input.prefix !== undefined ? { prefix: input.prefix } : {}),
  });

  const existingKeys = new Set(input.existingKeys);
  const puts = plan.puts;
  const outcomes: Array<ReadOutcome | undefined> = new Array<ReadOutcome | undefined>(puts.length);
  let checkedValues = 0;
  let nextIndex = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      const put = puts[index];
      if (put === undefined) return;
      if (!existingKeys.has(put.key)) {
        outcomes[index] = 'missing';
        continue;
      }
      checkedValues += 1;
      const value = await input.readValue(put.key);
      outcomes[index] = value === null ? 'missing' : value === put.value ? 'ok' : 'mismatch';
    }
  }

  const workerCount = Math.min(SITE_ROUTE_CHECK_READ_CONCURRENCY, puts.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const missingKeys: string[] = [];
  const mismatchedKeys: string[] = [];
  for (let index = 0; index < puts.length; index += 1) {
    const put = puts[index];
    if (put === undefined) continue;
    const outcome = outcomes[index];
    if (outcome === 'missing') missingKeys.push(put.key);
    else if (outcome === 'mismatch') mismatchedKeys.push(put.key);
  }

  const orphanKeys = [...plan.deletes];

  return {
    activeRoutes: puts.length,
    missingKeys,
    mismatchedKeys,
    orphanKeys,
    checkedValues,
    drift: missingKeys.length + mismatchedKeys.length + orphanKeys.length > 0,
  };
}
