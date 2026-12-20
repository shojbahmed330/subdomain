// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { buildSiteRouteCheckOutput } from '../../../supabase/functions/_shared/cloudflare/site-route-check-output';
import type { SiteRouteDriftReport } from '../../../supabase/functions/_shared/cloudflare/site-route-reconcile';

describe('buildSiteRouteCheckOutput', () => {
  it('prints counts and exits 0 when there is no drift', () => {
    const report: SiteRouteDriftReport = {
      activeRoutes: 3,
      missingKeys: [],
      mismatchedKeys: [],
      orphanKeys: [],
      checkedValues: 3,
      drift: false,
    };

    const output = buildSiteRouteCheckOutput(report);

    expect(output.exitCode).toBe(0);
    expect(output.lines).toEqual([
      'Mode: check',
      'Active routes: 3',
      'Missing KV routes (orphan DB rows): 0',
      'Mismatched KV values: 0',
      'Orphan KV keys: 0',
      'No route drift detected.',
    ]);
  });

  it('prints labeled key names only and exits 1 when drift is detected', () => {
    const report: SiteRouteDriftReport = {
      activeRoutes: 2,
      missingKeys: ['site:missing.livocal.tech'],
      mismatchedKeys: ['site:stale.livocal.tech'],
      orphanKeys: ['site:alpha.livocal.tech', 'site:zeta.livocal.tech'],
      checkedValues: 1,
      drift: true,
    };

    const output = buildSiteRouteCheckOutput(report);

    expect(output.exitCode).toBe(1);
    expect(output.lines).toEqual([
      'Mode: check',
      'Active routes: 2',
      'Missing KV routes (orphan DB rows): 1',
      'Mismatched KV values: 1',
      'Orphan KV keys: 2',
      '  missing site:missing.livocal.tech',
      '  mismatch site:stale.livocal.tech',
      '  orphan site:alpha.livocal.tech',
      '  orphan site:zeta.livocal.tech',
      'Drift detected: run pnpm rebuild:kv for a dry-run plan, then an approved pnpm rebuild:kv:apply.',
    ]);
  });
});
