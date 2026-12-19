// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import {
  parseSiteRoute,
  type SiteRouteKvWrite,
} from '../../../supabase/functions/_shared/cloudflare/site-route';
import {
  applySiteRouteRebuildPlan,
  planSiteRouteRebuild,
  runSiteRouteRebuild,
} from '../../../supabase/functions/_shared/cloudflare/site-route-rebuild';
import type {
  SiteRouteSyncSite,
  SiteRouteSyncSubdomain,
} from '../../../supabase/functions/_shared/cloudflare/site-route-sync';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const ORG_2_ID = '99999999-9999-4999-8999-999999999999';
const SITE_ID = '22222222-2222-4222-8222-222222222222';
const SITE_2_ID = '88888888-8888-4888-8888-888888888888';

const PUBLISHED_SITE: SiteRouteSyncSite = {
  id: SITE_ID,
  organizationId: ORG_ID,
  status: 'published',
};
const DRAFT_SITE: SiteRouteSyncSite = {
  id: SITE_2_ID,
  organizationId: ORG_2_ID,
  status: 'draft',
};

function subdomain(
  overrides: Partial<SiteRouteSyncSubdomain> & Pick<SiteRouteSyncSubdomain, 'hostname'>,
): SiteRouteSyncSubdomain {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    siteId: SITE_ID,
    organizationId: ORG_ID,
    status: 'active',
    updatedAt: '2026-12-19T10:00:00.000Z',
    ...overrides,
  };
}

describe('planSiteRouteRebuild', () => {
  it('plans puts for published+active pairs and deletes orphan site: keys only', () => {
    const plan = planSiteRouteRebuild({
      sites: [PUBLISHED_SITE],
      subdomains: [
        subdomain({ hostname: 'shop.livocal.tech' }),
        subdomain({
          id: '44444444-4444-4444-8444-444444444444',
          hostname: 'preview.livocal.tech',
          status: 'reserved',
        }),
        subdomain({
          id: '55555555-5555-4555-8555-555555555555',
          hostname: 'old.livocal.tech',
          status: 'disabled',
        }),
      ],
      existingKeys: [
        'site:shop.livocal.tech',
        'site:preview.livocal.tech',
        'site:old.livocal.tech',
        'site:orphan-deleted-tenant.livocal.tech',
        'unrelated:key',
      ],
    });

    expect(plan.puts.map((put) => put.key)).toEqual(['site:shop.livocal.tech']);
    expect(plan.deletes).toEqual([
      'site:old.livocal.tech',
      'site:orphan-deleted-tenant.livocal.tech',
      'site:preview.livocal.tech',
    ]);
    const record = parseSiteRoute(plan.puts[0]?.value ?? null);
    expect(record).toEqual({
      organizationId: ORG_ID,
      siteId: SITE_ID,
      hostname: 'shop.livocal.tech',
      status: 'active',
      artifactPrefix: null,
      updatedAt: '2026-12-19T10:00:00.000Z',
    });
    expect(plan.puts[0]?.value).not.toContain('unrelated');
  });

  it('plans removals when the site is not published, even with active subdomains', () => {
    const plan = planSiteRouteRebuild({
      sites: [DRAFT_SITE],
      subdomains: [
        subdomain({
          hostname: 'draft-site.livocal.tech',
          siteId: SITE_2_ID,
          organizationId: ORG_2_ID,
        }),
      ],
      existingKeys: ['site:draft-site.livocal.tech'],
    });

    expect(plan.puts).toEqual([]);
    expect(plan.deletes).toEqual(['site:draft-site.livocal.tech']);
  });

  it('returns an empty plan for an empty snapshot and treats removed keys as no-ops', () => {
    expect(planSiteRouteRebuild({ sites: [], subdomains: [], existingKeys: [] })).toEqual({
      puts: [],
      deletes: [],
    });
  });

  it('sorts puts and deletes deterministically and ignores duplicate existing keys', () => {
    const plan = planSiteRouteRebuild({
      sites: [PUBLISHED_SITE],
      subdomains: [
        subdomain({
          id: '44444444-4444-4444-8444-444444444444',
          hostname: 'zulu.livocal.tech',
        }),
        subdomain({
          id: '55555555-5555-4555-8555-555555555555',
          hostname: 'alpha.livocal.tech',
        }),
      ],
      existingKeys: ['site:beta.livocal.tech', 'site:beta.livocal.tech'],
    });

    expect(plan.puts.map((put) => put.key)).toEqual([
      'site:alpha.livocal.tech',
      'site:zulu.livocal.tech',
    ]);
    expect(plan.deletes).toEqual(['site:beta.livocal.tech']);
  });

  it('rejects subdomains with a missing site, mismatched organization or duplicate sites', () => {
    expect(() =>
      planSiteRouteRebuild({
        sites: [PUBLISHED_SITE],
        subdomains: [
          subdomain({
            hostname: 'orphan.livocal.tech',
            siteId: SITE_2_ID,
          }),
        ],
        existingKeys: [],
      }),
    ).toThrow(/missing site/);

    expect(() =>
      planSiteRouteRebuild({
        sites: [PUBLISHED_SITE],
        subdomains: [
          subdomain({
            hostname: 'wrong-org.livocal.tech',
            organizationId: ORG_2_ID,
          }),
        ],
        existingKeys: [],
      }),
    ).toThrow(/organization does not match/);

    expect(() =>
      planSiteRouteRebuild({
        sites: [PUBLISHED_SITE, PUBLISHED_SITE],
        subdomains: [],
        existingKeys: [],
      }),
    ).toThrow(/Duplicate site/);
  });

  it('rejects subdomain hostnames outside the configured root domain', () => {
    expect(() =>
      planSiteRouteRebuild({
        sites: [PUBLISHED_SITE],
        subdomains: [subdomain({ hostname: 'shop.example.com' })],
        existingKeys: [],
        rootDomain: 'livocal.tech',
      }),
    ).toThrow(/outside the configured sites root domain/);

    expect(() =>
      planSiteRouteRebuild({
        sites: [PUBLISHED_SITE],
        subdomains: [subdomain({ hostname: 'nested.shop.livocal.tech' })],
        existingKeys: [],
        rootDomain: 'livocal.tech',
      }),
    ).toThrow(/outside the configured sites root domain/);

    expect(
      planSiteRouteRebuild({
        sites: [PUBLISHED_SITE],
        subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
        existingKeys: [],
        rootDomain: 'livocal.tech',
      }).puts,
    ).toHaveLength(1);
  });
});

describe('applySiteRouteRebuildPlan', () => {
  it('writes puts, deletes orphan keys and is idempotent on repeat', async () => {
    const map = new Map<string, string>([
      ['site:shop.livocal.tech', 'stale-value'],
      ['site:orphan.livocal.tech', '{"old":true}'],
      ['unrelated:key', 'keep'],
    ]);
    const putKv = vi.fn<SiteRouteKvWrite['put']>((key, value) => {
      map.set(key, value);
      return Promise.resolve();
    });
    const deleteKv = vi.fn<SiteRouteKvWrite['delete']>((key) => {
      map.delete(key);
      return Promise.resolve();
    });
    const kv: SiteRouteKvWrite = { put: putKv, delete: deleteKv };
    const plan = planSiteRouteRebuild({
      sites: [PUBLISHED_SITE],
      subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
      existingKeys: [...map.keys()],
    });

    await expect(applySiteRouteRebuildPlan(kv, plan)).resolves.toEqual({
      written: 1,
      deleted: 1,
    });
    expect(map.get('unrelated:key')).toBe('keep');
    expect(map.has('site:orphan.livocal.tech')).toBe(false);
    const record = parseSiteRoute(map.get('site:shop.livocal.tech') ?? null);
    expect(record?.siteId).toBe(SITE_ID);

    const afterFirst = new Map(map);
    await expect(applySiteRouteRebuildPlan(kv, plan)).resolves.toEqual({
      written: 1,
      deleted: 1,
    });
    expect(map).toEqual(afterFirst);
    expect(putKv).toHaveBeenCalledTimes(2);
    expect(deleteKv).toHaveBeenCalledTimes(2);
  });
});

describe('runSiteRouteRebuild', () => {
  function harness(apply: boolean) {
    const map = new Map<string, string>([
      ['site:orphan.livocal.tech', 'old'],
      ['unrelated:key', 'keep'],
    ]);
    const putKv = vi.fn<SiteRouteKvWrite['put']>((key, value) => {
      map.set(key, value);
      return Promise.resolve();
    });
    const deleteKv = vi.fn<SiteRouteKvWrite['delete']>((key) => {
      map.delete(key);
      return Promise.resolve();
    });
    const loadSnapshot = vi.fn(() =>
      Promise.resolve({
        sites: [PUBLISHED_SITE],
        subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
      }),
    );
    const listExistingKeys = vi.fn(() => Promise.resolve([...map.keys()]));
    return {
      deps: {
        loadSnapshot,
        listExistingKeys,
        kv: { put: putKv, delete: deleteKv } as SiteRouteKvWrite,
        apply,
        rootDomain: 'livocal.tech',
      },
      map,
      putKv,
      deleteKv,
      loadSnapshot,
      listExistingKeys,
    };
  }

  it('dry-run computes the plan with zero KV reads/writes beyond key listing', async () => {
    const h = harness(false);
    const before = new Map(h.map);

    const summary = await runSiteRouteRebuild(h.deps);

    expect(summary).toEqual({
      mode: 'dry-run',
      plannedPuts: ['site:shop.livocal.tech'],
      plannedDeletes: ['site:orphan.livocal.tech'],
      written: 0,
      deleted: 0,
    });
    expect(h.putKv).not.toHaveBeenCalled();
    expect(h.deleteKv).not.toHaveBeenCalled();
    expect(h.map).toEqual(before);
  });

  it('applies puts/deletes only when apply=true and is idempotent on repeat', async () => {
    const h = harness(true);

    await expect(runSiteRouteRebuild(h.deps)).resolves.toEqual({
      mode: 'apply',
      plannedPuts: ['site:shop.livocal.tech'],
      plannedDeletes: ['site:orphan.livocal.tech'],
      written: 1,
      deleted: 1,
    });
    expect(h.map.has('site:orphan.livocal.tech')).toBe(false);
    expect(h.map.get('unrelated:key')).toBe('keep');
    const firstValue = h.map.get('site:shop.livocal.tech');
    expect(firstValue).toBeDefined();

    const second = await runSiteRouteRebuild(h.deps);
    expect(second).toMatchObject({
      mode: 'apply',
      plannedPuts: ['site:shop.livocal.tech'],
      plannedDeletes: [],
      written: 1,
      deleted: 0,
    });
    expect(h.map.get('site:shop.livocal.tech')).toBe(firstValue);
  });

  it('fails before any KV write when the snapshot is inconsistent', async () => {
    const h = harness(true);
    h.loadSnapshot.mockResolvedValueOnce({
      sites: [PUBLISHED_SITE],
      subdomains: [subdomain({ hostname: 'foreign.example.com' })],
    });

    await expect(runSiteRouteRebuild(h.deps)).rejects.toMatchObject({
      name: 'SiteRouteIntegrityError',
    });
    expect(h.putKv).not.toHaveBeenCalled();
    expect(h.deleteKv).not.toHaveBeenCalled();
  });
});
