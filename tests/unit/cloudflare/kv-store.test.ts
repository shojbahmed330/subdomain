// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import {
  CLOUDFLARE_API_BASE_URL,
  createCloudflareClient,
  type CloudflareResponse,
} from '../../../supabase/functions/_shared/cloudflare/client';
import { createCloudflareSiteRouteKv } from '../../../supabase/functions/_shared/cloudflare/kv-store';
import {
  syncSiteRoute,
  type SiteRouteKvWrite,
} from '../../../supabase/functions/_shared/cloudflare/site-route';
import { syncSiteRoutesForSite } from '../../../supabase/functions/_shared/cloudflare/site-route-sync';

const API_TOKEN = 'cf-test-token-abc123';
const ACCOUNT_ID = 'a'.repeat(32);
const ZONE_ID = 'b'.repeat(32);
const NAMESPACE_ID = 'c'.repeat(32);
const ORG_ID = '11111111-1111-4111-8111-111111111111';
const SITE_ID = '22222222-2222-4222-8222-222222222222';

function successEnvelope<T>(result: T): CloudflareResponse<T> {
  return { success: true, errors: [], messages: [], result };
}

describe('server-side site route sync', () => {
  it('writes active routes for a published site and deletes inactive/disabled ones', async () => {
    const calls: unknown[] = [];
    const mockFetch = vi.fn<typeof fetch>((input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, method: init?.method, body: init?.body });
      return Promise.resolve(
        new Response(JSON.stringify(successEnvelope({})), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    const client = createCloudflareClient({
      apiToken: API_TOKEN,
      accountId: ACCOUNT_ID,
      zoneId: ZONE_ID,
      fetchImpl: mockFetch,
    });
    const kv = createCloudflareSiteRouteKv(client, NAMESPACE_ID);

    const outcomes = await syncSiteRoutesForSite(
      kv,
      { id: SITE_ID, organizationId: ORG_ID, status: 'published' },
      [
        {
          id: '33333333-3333-4333-8333-333333333333',
          siteId: SITE_ID,
          organizationId: ORG_ID,
          hostname: 'live.livocal.tech',
          status: 'active',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
        {
          id: '44444444-4444-4444-8444-444444444444',
          siteId: SITE_ID,
          organizationId: ORG_ID,
          hostname: 'reserved.livocal.tech',
          status: 'reserved',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
        {
          id: '55555555-5555-4555-8555-555555555555',
          siteId: SITE_ID,
          organizationId: ORG_ID,
          hostname: 'disabled.livocal.tech',
          status: 'disabled',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
      ],
    );

    expect(outcomes).toEqual([
      { hostname: 'live.livocal.tech', action: 'written' },
      { hostname: 'reserved.livocal.tech', action: 'deleted' },
      { hostname: 'disabled.livocal.tech', action: 'deleted' },
    ]);

    // Only KV values endpoints are called — never a DNS endpoint.
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      const entry = call as { url: string; method: string; body?: string };
      expect(
        entry.url.startsWith(
          `${CLOUDFLARE_API_BASE_URL}/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${NAMESPACE_ID}/values/`,
        ),
      ).toBe(true);
      expect(entry.url).not.toContain('dns_records');
      expect(entry.url).not.toContain(ZONE_ID);
    }
    const put = calls[0] as { method: string; body?: string };
    expect(put.method).toBe('PUT');
    expect(put.body).toContain('"status":"active"');
    expect(put.body).toContain('"artifactPrefix":null');
    expect(calls[1]).toMatchObject({ method: 'DELETE' });
    expect(calls[2]).toMatchObject({ method: 'DELETE' });
    expect(JSON.stringify(calls)).not.toContain(API_TOKEN);
  });

  it('is idempotent: repeating a sync converges to the same KV state', async () => {
    const map = new Map<string, string>();
    const kv: SiteRouteKvWrite = {
      put: (key, value) => {
        map.set(key, value);
        return Promise.resolve();
      },
      delete: (key) => {
        map.delete(key);
        return Promise.resolve();
      },
    };
    const site = { id: SITE_ID, organizationId: ORG_ID, status: 'published' };
    const subdomains = [
      {
        id: '33333333-3333-4333-8333-333333333333',
        siteId: SITE_ID,
        organizationId: ORG_ID,
        hostname: 'shop.livocal.tech',
        status: 'active',
        updatedAt: '2026-12-19T10:00:00.000Z',
      },
    ];

    await syncSiteRoutesForSite(kv, site, subdomains);
    const first = new Map(map);
    await syncSiteRoutesForSite(kv, site, subdomains);

    expect(map).toEqual(first);
    expect([...map.keys()]).toEqual(['site:shop.livocal.tech']);

    // Unpublishing removes the route without touching other keys.
    map.set('site:unrelated.livocal.tech', 'keep');
    await syncSiteRoutesForSite(kv, { ...site, status: 'draft' }, subdomains);
    expect([...map.keys()]).toEqual(['site:unrelated.livocal.tech']);
  });

  it('rejects a subdomain from another site or organization before any KV write', async () => {
    const putKv = vi.fn<SiteRouteKvWrite['put']>(() => Promise.resolve());
    const deleteKv = vi.fn<SiteRouteKvWrite['delete']>(() => Promise.resolve());
    const kv: SiteRouteKvWrite = { put: putKv, delete: deleteKv };

    await expect(
      syncSiteRoutesForSite(kv, { id: SITE_ID, organizationId: ORG_ID, status: 'published' }, [
        {
          id: '33333333-3333-4333-8333-333333333333',
          siteId: '99999999-9999-4999-8999-999999999999',
          organizationId: ORG_ID,
          hostname: 'other.livocal.tech',
          status: 'active',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
      ]),
    ).rejects.toMatchObject({ name: 'SiteRouteIntegrityError' });

    await expect(
      syncSiteRoutesForSite(kv, { id: SITE_ID, organizationId: ORG_ID, status: 'published' }, [
        {
          id: '33333333-3333-4333-8333-333333333333',
          siteId: SITE_ID,
          organizationId: '99999999-9999-4999-8999-999999999999',
          hostname: 'other.livocal.tech',
          status: 'active',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
      ]),
    ).rejects.toMatchObject({ name: 'SiteRouteIntegrityError' });

    expect(putKv).not.toHaveBeenCalled();
    expect(deleteKv).not.toHaveBeenCalled();
  });

  it('writes/deletes through syncSiteRoute when only one subdomain is changed', async () => {
    const map = new Map<string, string>();
    const kv: SiteRouteKvWrite = {
      put: (key, value) => {
        map.set(key, value);
        return Promise.resolve();
      },
      delete: (key) => {
        map.delete(key);
        return Promise.resolve();
      },
    };

    await expect(
      syncSiteRoute(kv, {
        organizationId: ORG_ID,
        siteId: SITE_ID,
        hostname: 'shop.livocal.tech',
        siteStatus: 'published',
        subdomainStatus: 'active',
        updatedAt: '2026-12-19T10:00:00.000Z',
      }),
    ).resolves.toBe('written');
    await expect(
      syncSiteRoute(kv, {
        organizationId: ORG_ID,
        siteId: SITE_ID,
        hostname: 'shop.livocal.tech',
        siteStatus: 'published',
        subdomainStatus: 'disabled',
        updatedAt: '2026-12-19T10:05:00.000Z',
      }),
    ).resolves.toBe('deleted');
    expect(map.size).toBe(0);
  });
});
