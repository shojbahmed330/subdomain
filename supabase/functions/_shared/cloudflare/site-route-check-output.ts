import type { SiteRouteDriftReport } from './site-route-reconcile.ts';

/**
 * Formats the read-only `pnpm check:kv` drift report for stdout. Only mode,
 * counts, key names and static guidance are emitted; KV values never appear in
 * the report type, so they cannot be printed here.
 */

export interface SiteRouteCheckCliOutput {
  readonly lines: readonly string[];
  readonly exitCode: 0 | 1;
}

export function buildSiteRouteCheckOutput(report: SiteRouteDriftReport): SiteRouteCheckCliOutput {
  const lines: string[] = [
    'Mode: check',
    `Active routes: ${report.activeRoutes}`,
    `Missing KV routes (orphan DB rows): ${report.missingKeys.length}`,
    `Mismatched KV values: ${report.mismatchedKeys.length}`,
    `Orphan KV keys: ${report.orphanKeys.length}`,
    ...report.missingKeys.map((key) => `  missing ${key}`),
    ...report.mismatchedKeys.map((key) => `  mismatch ${key}`),
    ...report.orphanKeys.map((key) => `  orphan ${key}`),
  ];

  if (report.drift) {
    lines.push(
      'Drift detected: run pnpm rebuild:kv for a dry-run plan, then an approved pnpm rebuild:kv:apply.',
    );
    return { lines, exitCode: 1 };
  }

  lines.push('No route drift detected.');
  return { lines, exitCode: 0 };
}
