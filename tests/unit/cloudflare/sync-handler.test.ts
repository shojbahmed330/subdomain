// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import {
  parseSiteRoute,
  type SiteRouteKvWrite,
} from '../../../supabase/functions/_shared/cloudflare/site-route';
import {
  handleSyncSiteRouteRequest,
  type LoadSyncSiteRouteResult,
  type SyncSiteRouteDeps,
} from '../../../supabase/functions/sync-site-route/handler';

const TOKEN = 'test-access-token-not-a-real-jwt';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const ORG_ID = '11111111-1111-4111-8111-111111111111';
const SITE_ID = '22222222-2222-4222-8222-222222222222';
const ORIGIN = 'https://dashboard.livocal.tech';
const URL = 'https://example.supabase.co/functions/v1/sync-site-route';

const ACTIVE_SUBDOMAIN = {
  id: '33333333-3333-4333-8333-333333333333',
  siteId: SITE_ID,
  organizationId: ORG_ID,
  hostname: 'shop.livocal.tech',
  status: 'active',
  updatedAt: '2026-12-19T10:00:00.000Z',
} as const;
const RESERVED_SUBDOMAIN = {
  id: '55555555-5555-4555-8555-555555555555',
  siteId: SITE_ID,
  organizationId: ORG_ID,
  hostname: 'preview.livocal.tech',
  status: 'reserved',
  updatedAt: '2026-12-19T10:00:00.000Z',
} as const;
const DISABLED_SUBDOMAIN = {
  id: '66666666-6666-4666-8666-666666666666',
  siteId: SITE_ID,
  organizationId: ORG_ID,
  hostname: 'old.livocal.tech',
  status: 'disabled',
  updatedAt: '2026-12-19T10:00:00.000Z',
} as const;
const OTHER_TENANT_SUBDOMAIN = {
  id: '77777777-7777-4777-8777-777777777777',
  siteId: SITE_ID,
  organizationId: '99999999-9999-4999-8999-999999999999',
  hostname: 'other.livocal.tech',
  status: 'active',
  updatedAt: '2026-12-19T10:00:00.000Z',
} as const;

function publishedLoad(): LoadSyncSiteRouteResult {
  return {
    status: 'ok',
    site: { id: SITE_ID, organizationId: ORG_ID, status: 'published' },
    subdomains: [ACTIVE_SUBDOMAIN, RESERVED_SUBDOMAIN, DISABLED_SUBDOMAIN],
  };
}

function createHarness(loadResult: LoadSyncSiteRouteResult = publishedLoad()) {
  const map = new Map<string, string>();
  const putKv = vi.fn<SiteRouteKvWrite['put']>((key: string, value: string) => {
    map.set(key, value);
    return Promise.resolve();
  });
  const deleteKv = vi.fn<SiteRouteKvWrite['delete']>((key: string) => {
    map.delete(key);
    return Promise.resolve();
  });
  const siteRouteKv: SiteRouteKvWrite = { put: putKv, delete: deleteKv };
  const verifyAccessToken = vi.fn<SyncSiteRouteDeps['verifyAccessToken']>(() =>
    Promise.resolve({ id: USER_ID }),
  );
  const loadSiteForRouteSync = vi.fn<SyncSiteRouteDeps['loadSiteForRouteSync']>(() =>
    Promise.resolve(loadResult),
  );
  const reportError = vi.fn<NonNullable<SyncSiteRouteDeps['reportError']>>();
  const deps: SyncSiteRouteDeps = {
    verifyAccessToken,
    loadSiteForRouteSync,
    siteRouteKv,
    sitesRootDomain: 'livocal.tech',
    reportError,
  };
  return {
    deps,
    map,
    putKv,
    deleteKv,
    verifyAccessToken,
    loadSiteForRouteSync,
    reportError,
  };
}

function makePost(
  body: unknown = { siteId: SITE_ID },
  options: {
    readonly token?: string | null;
    readonly origin?: string;
    readonly allowedOrigin?: string | null;
    readonly contentType?: string | null;
    readonly rawBody?: string;
    readonly headers?: Record<string, string>;
  } = {},
): Request {
  const headers = new Headers();
  const contentType = options.contentType === undefined ? 'application/json' : options.contentType;
  if (contentType !== null) headers.set('content-type', contentType);
  if (options.token === undefined) {
    headers.set('authorization', `Bearer ${TOKEN}`);
  } else if (options.token !== null) {
    headers.set('authorization', options.token);
  }
  if (options.origin !== undefined) headers.set('origin', options.origin);
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    headers.set(key, value);
  }
  return new Request(URL, {
    method: 'POST',
    headers,
    body: options.rawBody ?? JSON.stringify(body),
  });
}

async function jsonBody(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

describe('sync-site-route handler: CORS and protocol', () => {
  it('answers CORS preflight for the configured dashboard origin', async () => {
    const harness = createHarness();
    const response = await handleSyncSiteRouteRequest(
      new Request(URL, {
        method: 'OPTIONS',
        headers: { origin: ORIGIN, 'access-control-request-method': 'POST' },
      }),
      { ...harness.deps, allowedOrigin: ORIGIN },
    );

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(response.headers.get('access-control-allow-methods')).toContain('POST');
    expect(response.headers.get('access-control-allow-headers')).toContain('authorization');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(harness.verifyAccessToken).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong origin with configured origin', 'https://evil.example', ORIGIN],
    ['any origin when no origin is configured', ORIGIN, null],
    ['trailing-slash mismatch', `${ORIGIN}/`, ORIGIN],
  ])('rejects cross-origin requests: %s', async (_label, origin, allowedOrigin) => {
    const harness = createHarness();
    const response = await handleSyncSiteRouteRequest(
      makePost(undefined, { origin }),
      allowedOrigin === null ? harness.deps : { ...harness.deps, allowedOrigin },
    );

    expect(response.status).toBe(403);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect((await jsonBody(response))['error']).toBe('Origin not allowed.');
    expect(harness.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('rejects non-POST methods with Allow and never calls dependencies', async () => {
    const harness = createHarness();
    const response = await handleSyncSiteRouteRequest(
      new Request(URL, { method: 'GET' }),
      harness.deps,
    );

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST, OPTIONS');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(harness.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('requires application/json content type', async () => {
    const harness = createHarness();
    const response = await handleSyncSiteRouteRequest(
      makePost(undefined, { contentType: 'text/plain' }),
      harness.deps,
    );

    expect(response.status).toBe(415);
    expect(harness.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('rejects oversized bodies both by Content-Length and by actual bytes', async () => {
    const harness = createHarness();
    const byHeader = await handleSyncSiteRouteRequest(
      makePost(undefined, { headers: { 'content-length': '5000' } }),
      harness.deps,
    );
    expect(byHeader.status).toBe(413);

    const rawBody = JSON.stringify({ siteId: SITE_ID, pad: 'x'.repeat(5000) });
    const byBytes = await handleSyncSiteRouteRequest(
      makePost(undefined, { rawBody }),
      harness.deps,
    );
    expect(byBytes.status).toBe(413);
    expect(harness.verifyAccessToken).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid JSON', '{'],
    ['an array', '[]'],
    ['missing siteId', '{}'],
    ['unexpected extra field', JSON.stringify({ siteId: SITE_ID, hostname: 'evil.example' })],
    ['invalid siteId', JSON.stringify({ siteId: 'not-a-uuid' })],
    ['non-string siteId', JSON.stringify({ siteId: 42 })],
  ])('rejects %s with 400 before auth or DB work', async (_label, rawBody) => {
    const harness = createHarness();
    const response = await handleSyncSiteRouteRequest(
      makePost(undefined, { rawBody }),
      harness.deps,
    );

    expect(response.status).toBe(400);
    expect((await jsonBody(response))['error']).toBe('Send a JSON body with a valid siteId.');
    expect(harness.verifyAccessToken).not.toHaveBeenCalled();
    expect(harness.loadSiteForRouteSync).not.toHaveBeenCalled();
  });
});

describe('sync-site-route handler: authentication and authorization', () => {
  it('returns 401 when Authorization is missing, non-Bearer or empty', async () => {
    const missing = createHarness();
    const missingResponse = await handleSyncSiteRouteRequest(
      makePost(undefined, { token: null }),
      missing.deps,
    );
    expect(missingResponse.status).toBe(401);

    for (const authorization of [`Basic ${TOKEN}`, 'Bearer ', `Bearer ${TOKEN} extra`]) {
      const harness = createHarness();
      const response = await handleSyncSiteRouteRequest(
        makePost(undefined, { token: null, headers: { authorization } }),
        harness.deps,
      );

      expect(response.status).toBe(401);
      expect(response.headers.get('www-authenticate')).toBe('Bearer');
      expect(harness.verifyAccessToken).not.toHaveBeenCalled();
    }
  });

  it('returns 401 when the verifier rejects the token', async () => {
    const harness = createHarness();
    harness.verifyAccessToken.mockResolvedValueOnce(null);

    const response = await handleSyncSiteRouteRequest(makePost(), harness.deps);

    expect(response.status).toBe(401);
    expect(harness.verifyAccessToken).toHaveBeenCalledWith(TOKEN);
    expect(harness.loadSiteForRouteSync).not.toHaveBeenCalled();
  });

  it('returns 503 with a static message when auth verification throws', async () => {
    const harness = createHarness();
    harness.verifyAccessToken.mockRejectedValueOnce(new Error(`database error ${TOKEN}`));

    const response = await handleSyncSiteRouteRequest(makePost(), harness.deps);
    const body = await jsonBody(response);

    expect(response.status).toBe(503);
    expect(body).toEqual({ ok: false, error: 'Service temporarily unavailable. Retry is safe.' });
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    expect(harness.reportError).toHaveBeenCalledWith({
      stage: 'verify_access_token',
      errorName: 'Error',
    });
    expect(harness.loadSiteForRouteSync).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown or hidden site and 403 for a non-admin member', async () => {
    const missing = createHarness({ status: 'not_found' });
    const missingResponse = await handleSyncSiteRouteRequest(makePost(), missing.deps);
    expect(missingResponse.status).toBe(404);
    expect(await jsonBody(missingResponse)).toEqual({ ok: false, error: 'Site not found.' });
    expect(missing.putKv).not.toHaveBeenCalled();

    const member = createHarness({ status: 'forbidden' });
    const memberResponse = await handleSyncSiteRouteRequest(makePost(), member.deps);
    expect(memberResponse.status).toBe(403);
    expect((await jsonBody(memberResponse))['error']).toBe(
      'Only organization owners and admins can sync site routes.',
    );
    expect(member.putKv).not.toHaveBeenCalled();
  });

  it('returns 503 when loading the site throws', async () => {
    const harness = createHarness();
    harness.loadSiteForRouteSync.mockRejectedValueOnce(new Error(`boom ${TOKEN}`));

    const response = await handleSyncSiteRouteRequest(makePost(), harness.deps);
    const body = await jsonBody(response);

    expect(response.status).toBe(503);
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    expect(harness.reportError).toHaveBeenCalledWith({ stage: 'load_site', errorName: 'Error' });
  });
});

describe('sync-site-route handler: syncing', () => {
  it('writes only the published+active route and deletes the other keys', async () => {
    const harness = createHarness();
    harness.map.set('site:shop.livocal.tech', 'stale');
    harness.map.set('site:preview.livocal.tech', 'stale');
    harness.map.set('site:old.livocal.tech', 'stale');
    harness.map.set('site:unrelated.livocal.tech', 'keep');

    const response = await handleSyncSiteRouteRequest(
      makePost({ siteId: SITE_ID.toUpperCase() }, { origin: ORIGIN }),
      { ...harness.deps, allowedOrigin: ORIGIN },
    );
    const body = await jsonBody(response);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(response.headers.get('vary')).toBe('Origin');
    expect(body).toEqual({
      ok: true,
      synced: [
        { hostname: 'shop.livocal.tech', action: 'written' },
        { hostname: 'preview.livocal.tech', action: 'deleted' },
        { hostname: 'old.livocal.tech', action: 'deleted' },
      ],
    });
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    expect(JSON.stringify(body)).not.toContain(ORG_ID);

    expect(harness.verifyAccessToken).toHaveBeenCalledWith(TOKEN);
    expect(harness.loadSiteForRouteSync).toHaveBeenCalledWith({
      accessToken: TOKEN,
      siteId: SITE_ID,
    });
    expect([...harness.map.keys()]).toEqual([
      'site:shop.livocal.tech',
      'site:unrelated.livocal.tech',
    ]);
    const record = parseSiteRoute(harness.map.get('site:shop.livocal.tech') ?? null);
    expect(record).toEqual({
      organizationId: ORG_ID,
      siteId: SITE_ID,
      hostname: 'shop.livocal.tech',
      status: 'active',
      artifactPrefix: null,
      updatedAt: ACTIVE_SUBDOMAIN.updatedAt,
    });
    expect(harness.reportError).not.toHaveBeenCalled();
  });

  it('removes every route for an unpublished (draft) site', async () => {
    const harness = createHarness({
      status: 'ok',
      site: { id: SITE_ID, organizationId: ORG_ID, status: 'draft' },
      subdomains: [ACTIVE_SUBDOMAIN],
    });
    harness.map.set('site:shop.livocal.tech', 'stale');

    const response = await handleSyncSiteRouteRequest(makePost(), harness.deps);

    expect(response.status).toBe(200);
    expect(await jsonBody(response)).toEqual({
      ok: true,
      synced: [{ hostname: 'shop.livocal.tech', action: 'deleted' }],
    });
    expect(harness.map.size).toBe(0);
    expect(harness.putKv).not.toHaveBeenCalled();
    expect(harness.deleteKv).toHaveBeenCalledWith('site:shop.livocal.tech');
  });

  it('is idempotent across repeated requests', async () => {
    const harness = createHarness();

    const first = await handleSyncSiteRouteRequest(makePost(), harness.deps);
    const firstBody = await jsonBody(first);
    const firstState = new Map(harness.map);
    const second = await handleSyncSiteRouteRequest(makePost(), harness.deps);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await jsonBody(second)).toEqual(firstBody);
    expect(harness.map).toEqual(firstState);
    expect([...harness.map.keys()]).toEqual(['site:shop.livocal.tech']);
  });

  it('returns 502 without leaking upstream errors when KV writes fail, and retry works', async () => {
    const harness = createHarness();
    harness.putKv
      .mockRejectedValueOnce(new Error(`Cloudflare failed with ${TOKEN}`))
      .mockImplementationOnce((key, value) => {
        harness.map.set(key, value);
        return Promise.resolve();
      });

    const failed = await handleSyncSiteRouteRequest(makePost(), harness.deps);
    const failedBody = await jsonBody(failed);

    expect(failed.status).toBe(502);
    expect(failedBody).toEqual({ ok: false, error: 'Route sync failed. Retry is safe.' });
    expect(JSON.stringify(failedBody)).not.toContain(TOKEN);
    expect(JSON.stringify(failedBody)).not.toContain('Cloudflare failed');
    expect(harness.reportError).toHaveBeenCalledWith({
      stage: 'sync_routes',
      errorName: 'Error',
    });

    const retried = await handleSyncSiteRouteRequest(makePost(), harness.deps);
    expect(retried.status).toBe(200);
    expect(harness.map.has('site:shop.livocal.tech')).toBe(true);
  });

  it('returns 500 without touching KV when loaded rows violate site integrity', async () => {
    const harness = createHarness({
      status: 'ok',
      site: { id: SITE_ID, organizationId: ORG_ID, status: 'published' },
      subdomains: [ACTIVE_SUBDOMAIN, OTHER_TENANT_SUBDOMAIN],
    });

    const response = await handleSyncSiteRouteRequest(makePost(), harness.deps);
    const body = await jsonBody(response);

    expect(response.status).toBe(500);
    expect(body).toEqual({ ok: false, error: 'Route sync failed.' });
    expect(harness.putKv).not.toHaveBeenCalled();
    expect(harness.reportError).toHaveBeenCalledWith({
      stage: 'integrity',
      errorName: 'SiteRouteIntegrityError',
    });
  });

  it.each([
    ['another root domain', 'shop.example.com'],
    ['a nested hostname under the root', 'a.b.livocal.tech'],
  ])('refuses to write a route for %s and touches no KV keys', async (_label, hostname) => {
    const harness = createHarness({
      status: 'ok',
      site: { id: SITE_ID, organizationId: ORG_ID, status: 'published' },
      subdomains: [
        {
          ...ACTIVE_SUBDOMAIN,
          hostname,
        },
      ],
    });

    const response = await handleSyncSiteRouteRequest(makePost(), harness.deps);

    expect(response.status).toBe(500);
    expect(await jsonBody(response)).toEqual({ ok: false, error: 'Route sync failed.' });
    expect(harness.putKv).not.toHaveBeenCalled();
    expect(harness.deleteKv).not.toHaveBeenCalled();
    expect(harness.reportError).toHaveBeenCalledWith({
      stage: 'integrity',
      errorName: 'SiteRouteIntegrityError',
    });
  });

  it('succeeds with an empty synced list when the site has no subdomains', async () => {
    const harness = createHarness({
      status: 'ok',
      site: { id: SITE_ID, organizationId: ORG_ID, status: 'published' },
      subdomains: [],
    });

    const response = await handleSyncSiteRouteRequest(makePost(), harness.deps);
    expect(response.status).toBe(200);
    expect(await jsonBody(response)).toEqual({ ok: true, synced: [] });
  });
});
