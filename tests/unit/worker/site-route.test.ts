// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  buildSiteRoute,
  deleteSiteRoute,
  isSiteHostUnderRoot,
  parseSiteRoute,
  serializeSiteRoute,
  siteRouteKey,
  syncSiteRoute,
  type SiteRouteInput,
  type SiteRouteKvWrite,
} from '../../../supabase/functions/_shared/cloudflare/site-route';

const INPUT: SiteRouteInput = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  siteId: '22222222-2222-4222-8222-222222222222',
  hostname: 'myshop.livocal.tech',
  siteStatus: 'published',
  subdomainStatus: 'active',
  artifactPrefix: 'org/111/site/222/version-1',
  updatedAt: '2026-12-15T00:00:00.000Z',
};

describe('siteRouteKey', () => {
  it('namespaces the hostname', () => {
    expect(siteRouteKey('myshop.livocal.tech')).toBe('site:myshop.livocal.tech');
  });
});

describe('isSiteHostUnderRoot', () => {
  it.each([
    ['one label under the root', 'myshop.livocal.tech', 'livocal.tech', true],
    ['normalised whitespace/case', ' MyShop.Livocal.Tech. ', 'LIVOCAL.TECH', true],
    ['the apex itself', 'livocal.tech', 'livocal.tech', false],
    ['nested labels', 'a.myshop.livocal.tech', 'livocal.tech', false],
    ['a different root', 'myshop.example.com', 'livocal.tech', false],
    ['a suffix trick', 'myshop.notlivocal.tech', 'livocal.tech', false],
    ['an empty label', '.livocal.tech', 'livocal.tech', false],
    ['an invalid root', 'myshop.livocal.tech', 'not a root', false],
  ])('%s', (_label, hostname, rootDomain, expected) => {
    expect(isSiteHostUnderRoot(hostname, rootDomain)).toBe(expected);
  });
});

describe('buildSiteRoute', () => {
  it('builds an active route only for a published site and active subdomain', () => {
    expect(buildSiteRoute(INPUT)).toEqual({
      organizationId: INPUT.organizationId,
      siteId: INPUT.siteId,
      hostname: INPUT.hostname,
      status: 'active',
      artifactPrefix: INPUT.artifactPrefix,
      updatedAt: INPUT.updatedAt,
    });
  });

  it.each([
    ['draft site', { siteStatus: 'draft' }],
    ['suspended site', { siteStatus: 'suspended' }],
    ['deleted site', { siteStatus: 'deleted' }],
    ['reserved subdomain', { subdomainStatus: 'reserved' }],
    ['disabled subdomain', { subdomainStatus: 'disabled' }],
  ] as const)('returns null for a %s', (_label, patch) => {
    expect(buildSiteRoute({ ...INPUT, ...patch })).toBeNull();
  });

  it('normalises the hostname and defaults artifactPrefix to null', () => {
    expect(
      buildSiteRoute({ ...INPUT, hostname: '  MyShop.Livocal.Tech. ', artifactPrefix: undefined }),
    ).toEqual({
      organizationId: INPUT.organizationId,
      siteId: INPUT.siteId,
      hostname: 'myshop.livocal.tech',
      status: 'active',
      artifactPrefix: null,
      updatedAt: INPUT.updatedAt,
    });
  });

  it('rejects invalid ids/hostnames', () => {
    expect(buildSiteRoute({ ...INPUT, organizationId: 'not-a-uuid' })).toBeNull();
    expect(buildSiteRoute({ ...INPUT, siteId: 'not-a-uuid' })).toBeNull();
    expect(buildSiteRoute({ ...INPUT, hostname: 'not a host' })).toBeNull();
  });
});

describe('serialize/parseSiteRoute', () => {
  it('round-trips a valid record', () => {
    const record = buildSiteRoute(INPUT);
    expect(record).not.toBeNull();
    if (record === null) return;
    expect(parseSiteRoute(serializeSiteRoute(record))).toEqual(record);
  });

  it.each([
    ['null', null],
    ['empty', ''],
    ['not JSON', '{'],
    ['wrong status', JSON.stringify({ ...buildSiteRoute(INPUT), status: 'disabled' })],
    ['missing ids', JSON.stringify({ status: 'active', hostname: 'myshop.livocal.tech' })],
    ['bad artifact type', JSON.stringify({ ...buildSiteRoute(INPUT), artifactPrefix: 42 })],
  ])('rejects %s', (_label, raw) => {
    expect(parseSiteRoute(raw)).toBeNull();
  });
});

describe('sync/deleteSiteRoute', () => {
  function memoryKv(): SiteRouteKvWrite & { readonly map: Map<string, string> } {
    const map = new Map<string, string>();
    return {
      map,
      put: (key, value) => {
        map.set(key, value);
        return Promise.resolve();
      },
      delete: (key) => {
        map.delete(key);
        return Promise.resolve();
      },
    };
  }

  it('writes an active route under the hostname key', async () => {
    const kv = memoryKv();
    await expect(syncSiteRoute(kv, INPUT)).resolves.toBe('written');
    const raw = kv.map.get('site:myshop.livocal.tech');
    expect(raw).toBeDefined();
    expect(parseSiteRoute(raw ?? null)?.siteId).toBe(INPUT.siteId);
  });

  it('deletes the route when the site/subdomain is not active', async () => {
    const kv = memoryKv();
    await syncSiteRoute(kv, INPUT);
    await expect(syncSiteRoute(kv, { ...INPUT, siteStatus: 'draft' })).resolves.toBe('deleted');
    expect(kv.map.has('site:myshop.livocal.tech')).toBe(false);
  });

  it('deletes a route explicitly', async () => {
    const kv = memoryKv();
    await syncSiteRoute(kv, INPUT);
    await deleteSiteRoute(kv, '  MyShop.Livocal.Tech. ');
    expect(kv.map.size).toBe(0);
  });
});
