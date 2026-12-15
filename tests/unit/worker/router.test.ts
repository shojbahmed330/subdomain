// @vitest-environment node
import { describe, expect, it } from 'vitest';

import router from '../../../workers/router/src/index';
import {
  DEFAULT_RESERVED_LABELS,
  handleRouterRequest,
  parseSiteHost,
  ROUTER_HEALTH_PATH,
} from '../../../workers/router/src/router';

const ROOT = 'livocal.app';
const ACTIVE_ROUTE = JSON.stringify({
  organizationId: '11111111-1111-4111-8111-111111111111',
  siteId: '22222222-2222-4222-8222-222222222222',
  hostname: 'myshop.livocal.app',
  status: 'active',
  artifactPrefix: null,
  updatedAt: '2026-12-15T00:00:00.000Z',
});

function fakeKv(entries: Record<string, string | null>): {
  get(key: string): Promise<string | null>;
} {
  return {
    get: (key: string) => Promise.resolve(entries[key] ?? null),
  };
}

function request(path: string, host: string, method = 'GET'): Request {
  return new Request(`https://${host}${path}`, {
    method,
    headers: { Host: host },
  });
}

describe('parseSiteHost', () => {
  it('accepts a single label under the configured root', () => {
    expect(parseSiteHost('myshop.livocal.app', ROOT)).toEqual({
      ok: true,
      label: 'myshop',
      hostname: 'myshop.livocal.app',
    });
  });

  it('normalises case, surrounding whitespace, a port and a trailing dot', () => {
    expect(parseSiteHost('  MyShop.LIVOCAL.app.:443 ', ROOT)).toEqual({
      ok: true,
      label: 'myshop',
      hostname: 'myshop.livocal.app',
    });
  });

  it('rejects the apex, missing, empty and malformed hosts', () => {
    expect(parseSiteHost('livocal.app', ROOT)).toEqual({ ok: false, reason: 'apex' });
    expect(parseSiteHost(null, ROOT)).toEqual({ ok: false, reason: 'missing-host' });
    expect(parseSiteHost('   ', ROOT)).toEqual({ ok: false, reason: 'missing-host' });
    expect(parseSiteHost('bad host.livocal.app', ROOT)).toEqual({
      ok: false,
      reason: 'invalid-host',
    });
    expect(parseSiteHost('http://myshop.livocal.app', ROOT)).toEqual({
      ok: false,
      reason: 'invalid-host',
    });
    expect(parseSiteHost('[::1]:8787', ROOT)).toEqual({
      ok: false,
      reason: 'invalid-host',
    });
  });

  it('rejects hosts outside the configured root', () => {
    expect(parseSiteHost('myshop.other.example', ROOT)).toEqual({
      ok: false,
      reason: 'outside-root',
    });
    expect(parseSiteHost('notlivocal.app', ROOT)).toEqual({
      ok: false,
      reason: 'outside-root',
    });
    expect(parseSiteHost('myshop.livocal.app.evil.example', ROOT)).toEqual({
      ok: false,
      reason: 'outside-root',
    });
  });

  it('rejects nested subdomains', () => {
    expect(parseSiteHost('a.b.livocal.app', ROOT)).toEqual({
      ok: false,
      reason: 'nested-subdomain',
    });
  });

  it('rejects invalid DNS labels', () => {
    for (const host of [
      '-shop.livocal.app',
      'shop-.livocal.app',
      'xn--shop.livocal.app',
      `${'a'.repeat(64)}.livocal.app`,
    ]) {
      expect(parseSiteHost(host, ROOT), host).toEqual({ ok: false, reason: 'invalid-label' });
    }
    expect(parseSiteHost('my_shop.livocal.app', ROOT)).toEqual({
      ok: false,
      reason: 'invalid-host',
    });
  });

  it('rejects reserved infrastructure labels and custom reserved labels', () => {
    for (const label of DEFAULT_RESERVED_LABELS) {
      expect(parseSiteHost(`${label}.livocal.app`, ROOT)).toEqual({
        ok: false,
        reason: 'reserved-label',
      });
    }
    expect(parseSiteHost('myshop.livocal.app', ROOT, ['myshop'])).toEqual({
      ok: false,
      reason: 'reserved-label',
    });
  });

  it('rejects an invalid configured root rather than guessing', () => {
    expect(parseSiteHost('myshop.livocal.app', '')).toEqual({
      ok: false,
      reason: 'invalid-root',
    });
    expect(parseSiteHost('myshop.livocal.app', 'https://livocal.app')).toEqual({
      ok: false,
      reason: 'invalid-root',
    });
  });
});

describe('handleRouterRequest', () => {
  it('serves a health response on the internal health path', async () => {
    const response = await handleRouterRequest(request(ROUTER_HEALTH_PATH, 'app.livocal.app'), {
      rootDomain: ROOT,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: 'router',
      status: 'scaffold',
    });
  });

  it('returns a clearly marked placeholder for a valid subdomain', async () => {
    const response = await handleRouterRequest(request('/', 'myshop.livocal.app'), {
      rootDomain: ROOT,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/plain');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    await expect(response.text()).resolves.toContain('not configured yet');
  });

  it('returns 404 for unknown hosts without echoing the hostname', async () => {
    for (const host of ['other.example', 'a.b.livocal.app', 'api.livocal.app', 'livocal.app']) {
      const response = await handleRouterRequest(request('/', host), { rootDomain: ROOT });
      expect(response.status, host).toBe(404);
      const body = await response.text();
      expect(body).not.toContain(host);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('fails closed with a configuration error when the root domain is missing or invalid', async () => {
    for (const rootDomain of [undefined, '', 'https://livocal.app']) {
      const response = await handleRouterRequest(request('/', 'myshop.livocal.app'), {
        rootDomain,
      });
      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      const body = await response.text();
      expect(body).toContain('SITES_ROOT_DOMAIN');
      expect(body).not.toContain('myshop');
    }
  });

  it('only allows GET and HEAD', async () => {
    const post = await handleRouterRequest(request('/', 'myshop.livocal.app', 'POST'), {
      rootDomain: ROOT,
    });
    expect(post.status).toBe(405);
    expect(post.headers.get('Allow')).toBe('GET, HEAD');

    const head = await handleRouterRequest(request('/', 'myshop.livocal.app', 'HEAD'), {
      rootDomain: ROOT,
    });
    expect(head.status).toBe(200);
    await expect(head.text()).resolves.toBe('');
  });
});

describe('Router Worker KV routes', () => {
  it('serves an active route from KV', async () => {
    const response = await handleRouterRequest(request('/', 'myshop.livocal.app'), {
      rootDomain: ROOT,
      siteRoutes: fakeKv({ 'site:myshop.livocal.app': ACTIVE_ROUTE }),
    });
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toContain('route is active');
  });

  it('returns 404 when KV has no route for a valid hostname', async () => {
    const response = await handleRouterRequest(request('/', 'myshop.livocal.app'), {
      rootDomain: ROOT,
      siteRoutes: fakeKv({}),
    });
    expect(response.status).toBe(404);
    await expect(response.text()).resolves.toBe('Not found.\n');
  });

  it('returns 404 for malformed or non-active KV records', async () => {
    for (const raw of [
      '{',
      JSON.stringify({ ...JSON.parse(ACTIVE_ROUTE), status: 'disabled' }),
      JSON.stringify({ ...JSON.parse(ACTIVE_ROUTE), siteId: 'not-a-uuid' }),
    ]) {
      const response = await handleRouterRequest(request('/', 'myshop.livocal.app'), {
        rootDomain: ROOT,
        siteRoutes: fakeKv({ 'site:myshop.livocal.app': raw }),
      });
      expect(response.status).toBe(404);
    }
  });

  it('reads the SITES binding through the Worker default export', async () => {
    const response = await router.fetch(request('/', 'myshop.livocal.app'), {
      SITES_ROOT_DOMAIN: ROOT,
      SITES: fakeKv({ 'site:myshop.livocal.app': ACTIVE_ROUTE }),
    });
    expect(response.status).toBe(200);
  });
});

describe('Router Worker default export', () => {
  it('delegates to the router using SITES_ROOT_DOMAIN', async () => {
    const response = await router.fetch(request('/__router/health', 'app.livocal.app'), {
      SITES_ROOT_DOMAIN: ROOT,
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, service: 'router' });
  });

  it('does not serve a site when SITES_ROOT_DOMAIN is not configured', async () => {
    const response = await router.fetch(request('/', 'myshop.livocal.app'), {});
    expect(response.status).toBe(503);
  });
});
