// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import {
  checkSiteRoutes,
  SITE_ROUTE_CHECK_READ_CONCURRENCY,
} from '../../../supabase/functions/_shared/cloudflare/site-route-reconcile';
import {
  buildSiteRoute,
  serializeSiteRoute,
} from '../../../supabase/functions/_shared/cloudflare/site-route';
import {
  SiteRouteIntegrityError,
  type SiteRouteSyncSite,
  type SiteRouteSyncSubdomain,
} from '../../../supabase/functions/_shared/cloudflare/site-route-sync';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const SITE_ID = '22222222-2222-4222-8222-222222222222';
const SITE_2_ID = '88888888-8888-4888-8888-888888888888';
const ROOT_DOMAIN = 'livocal.tech';
const UPDATED_AT = '2026-12-19T10:00:00.000Z';

const PUBLISHED_SITE: SiteRouteSyncSite = {
  id: SITE_ID,
  organizationId: ORG_ID,
  status: 'published',
};

function canonicalRouteValue(hostname: string, updatedAt = UPDATED_AT): string {
  const record = buildSiteRoute({
    organizationId: ORG_ID,
    siteId: SITE_ID,
    hostname,
    siteStatus: PUBLISHED_SITE.status,
    subdomainStatus: 'active',
    artifactPrefix: null,
    updatedAt,
  });
  if (record === null) throw new Error('Expected a routable published+active fixture');
  return serializeSiteRoute(record);
}

function subdomain(
  overrides: Partial<SiteRouteSyncSubdomain> & Pick<SiteRouteSyncSubdomain, 'hostname'>,
): SiteRouteSyncSubdomain {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    siteId: SITE_ID,
    organizationId: ORG_ID,
    status: 'active',
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

describe('checkSiteRoutes', () => {
  it('reports a clean snapshot when every desired route key exists and matches', async () => {
    const values = new Map<string, string>([
      ['site:blog.livocal.tech', canonicalRouteValue('blog.livocal.tech')],
      ['site:shop.livocal.tech', canonicalRouteValue('shop.livocal.tech')],
    ]);
    const readValue = vi.fn((key: string) => Promise.resolve(values.get(key) ?? null));

    const report = await checkSiteRoutes({
      sites: [PUBLISHED_SITE],
      subdomains: [
        subdomain({ hostname: 'shop.livocal.tech' }),
        subdomain({
          id: '44444444-4444-4444-8444-444444444444',
          hostname: 'blog.livocal.tech',
        }),
      ],
      existingKeys: ['site:shop.livocal.tech', 'site:blog.livocal.tech'],
      rootDomain: ROOT_DOMAIN,
      readValue,
    });

    expect(report).toEqual({
      activeRoutes: 2,
      missingKeys: [],
      mismatchedKeys: [],
      orphanKeys: [],
      checkedValues: 2,
      drift: false,
    });
    expect(readValue).toHaveBeenCalledTimes(2);
    expect(readValue).toHaveBeenCalledWith('site:blog.livocal.tech');
    expect(readValue).toHaveBeenCalledWith('site:shop.livocal.tech');
  });

  it('reports a desired key missing from existingKeys without reading it', async () => {
    const readValue = vi.fn(() => Promise.resolve(null));

    const report = await checkSiteRoutes({
      sites: [PUBLISHED_SITE],
      subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
      existingKeys: [],
      rootDomain: ROOT_DOMAIN,
      readValue,
    });

    expect(report).toEqual({
      activeRoutes: 1,
      missingKeys: ['site:shop.livocal.tech'],
      mismatchedKeys: [],
      orphanKeys: [],
      checkedValues: 0,
      drift: true,
    });
    expect(readValue).not.toHaveBeenCalled();
  });

  it('reports a mismatched value without exposing the KV value in the report', async () => {
    const staleValue = 'stale-kv-value-must-not-leak';
    const readValue = vi.fn(() => Promise.resolve(staleValue));

    const report = await checkSiteRoutes({
      sites: [PUBLISHED_SITE],
      subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
      existingKeys: ['site:shop.livocal.tech'],
      rootDomain: ROOT_DOMAIN,
      readValue,
    });

    expect(report).toEqual({
      activeRoutes: 1,
      missingKeys: [],
      mismatchedKeys: ['site:shop.livocal.tech'],
      orphanKeys: [],
      checkedValues: 1,
      drift: true,
    });
    expect(JSON.stringify(report)).not.toContain(staleValue);
    expect(readValue).toHaveBeenCalledTimes(1);
    expect(readValue).toHaveBeenCalledWith('site:shop.livocal.tech');
  });

  it('reports sorted orphan site: keys and ignores keys outside the site: prefix', async () => {
    const values = new Map<string, string>([
      ['site:shop.livocal.tech', canonicalRouteValue('shop.livocal.tech')],
    ]);
    const readValue = vi.fn((key: string) => Promise.resolve(values.get(key) ?? null));

    const report = await checkSiteRoutes({
      sites: [PUBLISHED_SITE],
      subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
      existingKeys: [
        'site:zeta.livocal.tech',
        'unrelated:key',
        'site:shop.livocal.tech',
        'site:alpha.livocal.tech',
      ],
      rootDomain: ROOT_DOMAIN,
      readValue,
    });

    expect(report).toEqual({
      activeRoutes: 1,
      missingKeys: [],
      mismatchedKeys: [],
      orphanKeys: ['site:alpha.livocal.tech', 'site:zeta.livocal.tech'],
      checkedValues: 1,
      drift: true,
    });
    expect(readValue.mock.calls).toEqual([['site:shop.livocal.tech']]);
  });

  it('marks a present desired key missing when readValue resolves null', async () => {
    const readValue = vi.fn(() => Promise.resolve(null));

    const report = await checkSiteRoutes({
      sites: [PUBLISHED_SITE],
      subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
      existingKeys: ['site:shop.livocal.tech'],
      rootDomain: ROOT_DOMAIN,
      readValue,
    });

    expect(report).toEqual({
      activeRoutes: 1,
      missingKeys: ['site:shop.livocal.tech'],
      mismatchedKeys: [],
      orphanKeys: [],
      checkedValues: 1,
      drift: true,
    });
    expect(readValue).toHaveBeenCalledTimes(1);
    expect(readValue).toHaveBeenCalledWith('site:shop.livocal.tech');
  });

  it('forwards a custom prefix when filtering orphan keys', async () => {
    const values = new Map<string, string>([
      ['site:shop.livocal.tech', canonicalRouteValue('shop.livocal.tech')],
    ]);
    const readValue = vi.fn((key: string) => Promise.resolve(values.get(key) ?? null));

    const report = await checkSiteRoutes({
      sites: [PUBLISHED_SITE],
      subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
      existingKeys: [
        'alt:orphan.livocal.tech',
        'site:shop.livocal.tech',
        'site:outside-prefix-orphan.livocal.tech',
      ],
      rootDomain: ROOT_DOMAIN,
      prefix: 'alt:',
      readValue,
    });

    expect(report).toEqual({
      activeRoutes: 1,
      missingKeys: [],
      mismatchedKeys: [],
      orphanKeys: ['alt:orphan.livocal.tech'],
      checkedValues: 1,
      drift: true,
    });
    expect(readValue.mock.calls).toEqual([['site:shop.livocal.tech']]);
  });

  it('bounds concurrent KV reads while preserving deterministic key order', async () => {
    const subdomains = Array.from({ length: 20 }, (_, index) =>
      subdomain({
        id: `555555${index.toString(16).padStart(2, '0')}-5555-4555-8555-555555555555`,
        hostname: `site-${String(index).padStart(2, '0')}.livocal.tech`,
      }),
    );
    const existingKeys = subdomains.map((entry) => `site:${entry.hostname}`);
    let active = 0;
    let maxActive = 0;
    const readValue = vi.fn((key: string) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      const index = subdomains.findIndex((entry) => `site:${entry.hostname}` === key);
      return new Promise<string | null>((resolve) => {
        queueMicrotask(() => {
          active -= 1;
          if (index === 5) resolve(null);
          else if (index === 12) resolve('stale-value');
          else resolve(canonicalRouteValue(subdomains[index]?.hostname ?? 'unknown.livocal.tech'));
        });
      });
    });

    const report = await checkSiteRoutes({
      sites: [PUBLISHED_SITE],
      subdomains,
      existingKeys,
      rootDomain: ROOT_DOMAIN,
      readValue,
    });

    expect(maxActive).toBe(SITE_ROUTE_CHECK_READ_CONCURRENCY);
    expect(report.checkedValues).toBe(20);
    expect(report.missingKeys).toEqual(['site:site-05.livocal.tech']);
    expect(report.mismatchedKeys).toEqual(['site:site-12.livocal.tech']);
    expect(report.drift).toBe(true);
  });

  it('propagates readValue failures', async () => {
    const failure = new Error('kv read unavailable');
    const readValue = vi.fn(() => Promise.reject(failure));

    await expect(
      checkSiteRoutes({
        sites: [PUBLISHED_SITE],
        subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
        existingKeys: ['site:shop.livocal.tech'],
        rootDomain: ROOT_DOMAIN,
        readValue,
      }),
    ).rejects.toBe(failure);
    expect(readValue).toHaveBeenCalledTimes(1);
  });
});

describe('checkSiteRoutes snapshot integrity', () => {
  it('rejects duplicate site ids before reading KV', async () => {
    const readValue = vi.fn(() => Promise.resolve(canonicalRouteValue('shop.livocal.tech')));

    await expect(
      checkSiteRoutes({
        sites: [PUBLISHED_SITE, PUBLISHED_SITE],
        subdomains: [subdomain({ hostname: 'shop.livocal.tech' })],
        existingKeys: ['site:shop.livocal.tech'],
        rootDomain: ROOT_DOMAIN,
        readValue,
      }),
    ).rejects.toBeInstanceOf(SiteRouteIntegrityError);
    expect(readValue).not.toHaveBeenCalled();
  });

  it('rejects subdomains that reference a missing site before reading KV', async () => {
    const readValue = vi.fn(() => Promise.resolve(canonicalRouteValue('orphan.livocal.tech')));

    await expect(
      checkSiteRoutes({
        sites: [PUBLISHED_SITE],
        subdomains: [subdomain({ hostname: 'orphan.livocal.tech', siteId: SITE_2_ID })],
        existingKeys: ['site:orphan.livocal.tech'],
        rootDomain: ROOT_DOMAIN,
        readValue,
      }),
    ).rejects.toBeInstanceOf(SiteRouteIntegrityError);
    expect(readValue).not.toHaveBeenCalled();
  });

  it('rejects hostnames outside the configured root domain before reading KV', async () => {
    const readValue = vi.fn(() => Promise.resolve(canonicalRouteValue('shop.example.com')));

    await expect(
      checkSiteRoutes({
        sites: [PUBLISHED_SITE],
        subdomains: [subdomain({ hostname: 'shop.example.com' })],
        existingKeys: ['site:shop.example.com'],
        rootDomain: ROOT_DOMAIN,
        readValue,
      }),
    ).rejects.toBeInstanceOf(SiteRouteIntegrityError);
    expect(readValue).not.toHaveBeenCalled();
  });
});
