// @vitest-environment node
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
  createSupabaseSiteRouteGateway,
  SiteRouteGatewayError,
} from '../../../supabase/functions/sync-site-route/gateway';

const BASE_URL = 'https://project.supabase.co';
const ANON_KEY = 'sb_publishable_test_key_not_a_secret';
const TOKEN = 'test-access-token-jwt-not-real';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const ORG_ID = '11111111-1111-4111-8111-111111111111';
const SITE_ID = '22222222-2222-4222-8222-222222222222';
const SUBDOMAIN_ID = '33333333-3333-4333-8333-333333333333';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fetchMock(): Mock<typeof fetch> {
  return vi.fn<typeof fetch>();
}

interface FetchCall {
  readonly url: string;
  readonly init: RequestInit;
}

function callAt(mock: Mock<typeof fetch>, index = 0): FetchCall {
  const raw = mock.mock.calls[index];
  if (raw === undefined) throw new Error(`fetch call ${index} was not made`);
  const input = raw[0];
  const url =
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return { url, init: raw[1] ?? {} };
}

function header(init: RequestInit, name: string): string | undefined {
  const headers = init.headers as Record<string, string> | undefined;
  return headers?.[name];
}

function gatewayWith(fetchImpl: typeof fetch, timeoutMs?: number) {
  return createSupabaseSiteRouteGateway({
    supabaseUrl: BASE_URL,
    anonKey: ANON_KEY,
    fetchImpl,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  });
}

const SITE_ROW = {
  id: SITE_ID,
  organization_id: ORG_ID,
  status: 'published',
};
const SUBDOMAIN_ROW = {
  id: SUBDOMAIN_ID,
  site_id: SITE_ID,
  organization_id: ORG_ID,
  hostname: 'shop.livocal.tech',
  status: 'active',
  updated_at: '2026-12-19T10:00:00.000Z',
};

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected promise to reject');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Supabase site-route gateway: construction', () => {
  it('rejects a missing or invalid Supabase URL and an empty anon key', () => {
    expect(() => createSupabaseSiteRouteGateway({ supabaseUrl: '', anonKey: ANON_KEY })).toThrow(
      TypeError,
    );
    expect(() =>
      createSupabaseSiteRouteGateway({ supabaseUrl: 'not-a-url', anonKey: ANON_KEY }),
    ).toThrow(/valid Supabase URL/);
    expect(() => createSupabaseSiteRouteGateway({ supabaseUrl: BASE_URL, anonKey: '   ' })).toThrow(
      /anon key/,
    );
  });
});

describe('Supabase site-route gateway: verifyAccessToken', () => {
  it('verifies a token via GET /auth/v1/user with apikey and Bearer headers', async () => {
    const mock = fetchMock();
    mock.mockResolvedValueOnce(jsonResponse({ id: USER_ID.toUpperCase() }));

    const user = await gatewayWith(mock).verifyAccessToken(TOKEN);

    expect(user).toEqual({ id: USER_ID });
    const { url, init } = callAt(mock);
    expect(url).toBe(`${BASE_URL}/auth/v1/user`);
    expect(init.method).toBe('GET');
    expect(header(init, 'apikey')).toBe(ANON_KEY);
    expect(header(init, 'Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(header(init, 'Accept')).toBe('application/json');
    expect(init.body).toBeUndefined();
  });

  it.each([401, 403])('returns null when Supabase Auth answers %i', async (status) => {
    const mock = fetchMock();
    mock.mockResolvedValueOnce(jsonResponse({ message: 'invalid JWT' }, status));

    await expect(gatewayWith(mock).verifyAccessToken(TOKEN)).resolves.toBeNull();
  });

  it('throws a sanitized error for 5xx, malformed JSON or a missing user id', async () => {
    const failing = fetchMock();
    failing.mockResolvedValueOnce(
      jsonResponse({ message: `sensitive detail ${TOKEN} ${ANON_KEY}` }, 500),
    );
    const error = await caught(gatewayWith(failing).verifyAccessToken(TOKEN));
    expect(error).toBeInstanceOf(SiteRouteGatewayError);
    expect((error as Error).message).toBe('Auth verification failed (HTTP 500).');
    expect((error as Error).message).not.toContain(TOKEN);
    expect((error as Error).message).not.toContain(ANON_KEY);

    const malformed = fetchMock();
    malformed.mockResolvedValueOnce(
      new Response('<html>oops</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    );
    await expect(gatewayWith(malformed).verifyAccessToken(TOKEN)).rejects.toMatchObject({
      name: 'SiteRouteGatewayError',
    });

    const noId = fetchMock();
    noId.mockResolvedValueOnce(jsonResponse({ user: { id: USER_ID } }));
    await expect(gatewayWith(noId).verifyAccessToken(TOKEN)).rejects.toThrow(/unexpected response/);
  });

  it('throws a typed network error without token or key', async () => {
    const mock = fetchMock();
    mock.mockRejectedValueOnce(new TypeError('fetch failed'));

    const error = await caught(gatewayWith(mock).verifyAccessToken(TOKEN));

    expect(error).toBeInstanceOf(SiteRouteGatewayError);
    expect((error as Error).message).toBe('Unable to reach Supabase.');
    expect((error as Error).message).not.toContain(TOKEN);
    expect((error as Error).message).not.toContain(ANON_KEY);
  });

  it('aborts and throws a timeout error', async () => {
    const mock = fetchMock();
    mock.mockImplementationOnce(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );

    const error = await caught(gatewayWith(mock, 25).verifyAccessToken(TOKEN));

    expect(error).toBeInstanceOf(SiteRouteGatewayError);
    expect((error as Error).message).toBe('Supabase request timed out.');
    const { init } = callAt(mock);
    expect(init.signal?.aborted).toBe(true);
  });
});

describe('Supabase site-route gateway: loadSiteForRouteSync', () => {
  function queueAuthorized(mock: Mock<typeof fetch>) {
    mock.mockResolvedValueOnce(jsonResponse([SITE_ROW]));
    mock.mockResolvedValueOnce(jsonResponse(true));
    mock.mockResolvedValueOnce(jsonResponse([SUBDOMAIN_ROW]));
  }

  it('loads the site under RLS, checks is_org_admin, then loads subdomains', async () => {
    const mock = fetchMock();
    queueAuthorized(mock);

    const result = await gatewayWith(mock).loadSiteForRouteSync({
      accessToken: TOKEN,
      siteId: SITE_ID.toUpperCase(),
    });

    expect(result).toEqual({
      status: 'ok',
      site: { id: SITE_ID, organizationId: ORG_ID, status: 'published' },
      subdomains: [
        {
          id: SUBDOMAIN_ID,
          siteId: SITE_ID,
          organizationId: ORG_ID,
          hostname: 'shop.livocal.tech',
          status: 'active',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
      ],
    });
    expect(mock).toHaveBeenCalledTimes(3);

    const siteCall = callAt(mock, 0);
    const siteUrl = new URL(siteCall.url);
    expect(`${siteUrl.origin}${siteUrl.pathname}`).toBe(`${BASE_URL}/rest/v1/sites`);
    expect(siteUrl.searchParams.get('select')).toBe('id,organization_id,status');
    expect(siteUrl.searchParams.get('id')).toBe(`eq.${SITE_ID}`);
    expect(siteUrl.searchParams.get('limit')).toBe('1');
    expect(siteCall.init.method).toBe('GET');
    expect(header(siteCall.init, 'apikey')).toBe(ANON_KEY);
    expect(header(siteCall.init, 'Authorization')).toBe(`Bearer ${TOKEN}`);

    const adminCall = callAt(mock, 1);
    expect(adminCall.url).toBe(`${BASE_URL}/rest/v1/rpc/is_org_admin`);
    expect(adminCall.init.method).toBe('POST');
    expect(header(adminCall.init, 'Content-Type')).toBe('application/json');
    expect(header(adminCall.init, 'Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(adminCall.init.body).toBe(JSON.stringify({ org_id: ORG_ID }));

    const subsCall = callAt(mock, 2);
    const subsUrl = new URL(subsCall.url);
    expect(`${subsUrl.origin}${subsUrl.pathname}`).toBe(`${BASE_URL}/rest/v1/subdomains`);
    expect(subsUrl.searchParams.get('select')).toBe(
      'id,site_id,organization_id,hostname,status,updated_at',
    );
    expect(subsUrl.searchParams.get('site_id')).toBe(`eq.${SITE_ID}`);
    expect(subsUrl.searchParams.get('order')).toBe('created_at.asc');
    expect(subsCall.init.method).toBe('GET');
  });

  it('returns not_found when RLS hides the site or it does not exist', async () => {
    const mock = fetchMock();
    mock.mockResolvedValueOnce(jsonResponse([]));

    await expect(
      gatewayWith(mock).loadSiteForRouteSync({ accessToken: TOKEN, siteId: SITE_ID }),
    ).resolves.toEqual({ status: 'not_found' });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('returns forbidden for a member before loading subdomains', async () => {
    const mock = fetchMock();
    mock.mockResolvedValueOnce(jsonResponse([SITE_ROW]));
    mock.mockResolvedValueOnce(jsonResponse(false));

    await expect(
      gatewayWith(mock).loadSiteForRouteSync({ accessToken: TOKEN, siteId: SITE_ID }),
    ).resolves.toEqual({ status: 'forbidden' });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('does not call Supabase for a syntactically invalid site id', async () => {
    const mock = fetchMock();
    await expect(
      gatewayWith(mock).loadSiteForRouteSync({ accessToken: TOKEN, siteId: 'not-a-uuid' }),
    ).resolves.toEqual({ status: 'not_found' });
    expect(mock).not.toHaveBeenCalled();
  });

  it.each([
    ['HTTP error', () => jsonResponse({ message: `db error ${TOKEN}` }, 500)],
    ['non-array sites', () => jsonResponse({})],
    ['malformed site row', () => jsonResponse([{ ...SITE_ROW, status: '' }])],
    ['mismatched returned id', () => jsonResponse([{ ...SITE_ROW, id: SUBDOMAIN_ID }])],
  ])('throws a sanitized error for %s', async (_label, respond) => {
    const mock = fetchMock();
    mock.mockResolvedValueOnce(respond());

    const error = await caught(
      gatewayWith(mock).loadSiteForRouteSync({ accessToken: TOKEN, siteId: SITE_ID }),
    );

    expect(error).toBeInstanceOf(SiteRouteGatewayError);
    expect((error as Error).message).not.toContain(TOKEN);
    expect((error as Error).message).not.toContain(ANON_KEY);
  });

  it.each([
    ['non-boolean RPC result', () => jsonResponse('yes')],
    ['RPC error status', () => jsonResponse({ message: 'boom' }, 500)],
  ])('fails closed when is_org_admin returns %s', async (_label, respond) => {
    const mock = fetchMock();
    mock.mockResolvedValueOnce(jsonResponse([SITE_ROW]));
    mock.mockResolvedValueOnce(respond());

    const error = await caught(
      gatewayWith(mock).loadSiteForRouteSync({ accessToken: TOKEN, siteId: SITE_ID }),
    );

    expect(error).toBeInstanceOf(SiteRouteGatewayError);
    expect((error as Error).message).toContain('Authorization check failed');
    expect((error as Error).message).not.toContain(TOKEN);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('rejects malformed subdomain rows instead of trusting partial data', async () => {
    const mock = fetchMock();
    mock.mockResolvedValueOnce(jsonResponse([SITE_ROW]));
    mock.mockResolvedValueOnce(jsonResponse(true));
    mock.mockResolvedValueOnce(
      jsonResponse([{ ...SUBDOMAIN_ROW, hostname: '', updated_at: null }]),
    );

    const error = await caught(
      gatewayWith(mock).loadSiteForRouteSync({ accessToken: TOKEN, siteId: SITE_ID }),
    );

    expect(error).toBeInstanceOf(SiteRouteGatewayError);
    expect((error as Error).message).not.toContain(TOKEN);
  });
});
