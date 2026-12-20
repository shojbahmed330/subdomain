// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
  loadSiteRouteSnapshot,
  readSupabaseOperatorConfig,
  type SupabaseOperatorConfig,
} from '../../../supabase/functions/_shared/cloudflare/site-route-snapshot';

const SUPABASE_URL = 'https://project-ref.supabase.co';
const SERVICE_ROLE_KEY = 'sb_secret_test_service_role_key_never_log_me';

const ORG_ID_UPPER = 'A1A1A1A1-A1A1-4A1A-8A1A-A1A1A1A1A1A1';
const ORG_ID = ORG_ID_UPPER.toLowerCase();
const SITE_ID_UPPER = 'B2B2B2B2-B2B2-4B2B-8B2B-B2B2B2B2B2B2';
const SITE_ID = SITE_ID_UPPER.toLowerCase();
const SITE_2_ID_UPPER = 'C3C3C3C3-C3C3-4C3C-8C3C-C3C3C3C3C3C3';
const SITE_2_ID = SITE_2_ID_UPPER.toLowerCase();
const SUBDOMAIN_ID_UPPER = 'D4D4D4D4-D4D4-4D4D-8D4D-D4D4D4D4D4D4';
const SUBDOMAIN_ID = SUBDOMAIN_ID_UPPER.toLowerCase();
const SUBDOMAIN_2_ID_UPPER = 'E5E5E5E5-E5E5-4E5E-8E5E-E5E5E5E5E5E5';
const SUBDOMAIN_2_ID = SUBDOMAIN_2_ID_UPPER.toLowerCase();

const CONFIG: SupabaseOperatorConfig = {
  supabaseUrl: SUPABASE_URL,
  serviceRoleKey: SERVICE_ROLE_KEY,
};

const VALID_SITE_ROW = {
  id: SITE_ID_UPPER,
  organization_id: ORG_ID_UPPER,
  status: 'published',
};

const VALID_SITE_2_ROW = {
  id: SITE_2_ID_UPPER,
  organization_id: ORG_ID_UPPER,
  status: 'draft',
};

const VALID_SUBDOMAIN_ROW = {
  id: SUBDOMAIN_ID_UPPER,
  site_id: SITE_ID_UPPER,
  organization_id: ORG_ID_UPPER,
  hostname: 'shop.livocal.tech',
  status: 'active',
  updated_at: '2026-12-19T10:00:00.000Z',
};

const VALID_SUBDOMAIN_2_ROW = {
  id: SUBDOMAIN_2_ID_UPPER,
  site_id: SITE_2_ID_UPPER,
  organization_id: ORG_ID_UPPER,
  hostname: 'preview.livocal.tech',
  status: 'reserved',
  updated_at: '2026-12-20T10:00:00.000Z',
};

beforeEach(() => {
  // fetchImpl injection is required: any accidental real network call fails loudly.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('Real network access is forbidden in unit tests'))),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Expected function to throw');
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected promise to reject');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function parseFetchInput(input: string | URL | Request): URL {
  return new URL(
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
  );
}

type TableHandler = (url: URL) => Response | Promise<Response>;

function mockFetchByTable(handlers: {
  readonly sites?: TableHandler;
  readonly subdomains?: TableHandler;
}): Mock<typeof fetch> {
  return vi.fn<typeof fetch>((input) => {
    const url = parseFetchInput(input);
    const table = url.pathname.endsWith('/rest/v1/sites')
      ? 'sites'
      : url.pathname.endsWith('/rest/v1/subdomains')
        ? 'subdomains'
        : null;
    if (table === null) {
      return Promise.reject(new Error('Unexpected fetch URL'));
    }
    const handler = handlers[table];
    if (handler === undefined) return Promise.resolve(jsonResponse([]));
    return Promise.resolve().then(() => handler(url));
  });
}

function callsForTable(mock: Mock<typeof fetch>, table: 'sites' | 'subdomains'): URL[] {
  return mock.mock.calls
    .map((raw) => parseFetchInput(raw[0]))
    .filter((url) => url.pathname.endsWith(`/rest/v1/${table}`));
}

function header(init: RequestInit, name: string): string | undefined {
  const headers = init.headers as Record<string, string> | undefined;
  return headers?.[name];
}

describe('readSupabaseOperatorConfig', () => {
  it('accepts a valid config and trims the trailing slash from the URL', () => {
    const config = readSupabaseOperatorConfig({
      SUPABASE_URL: '  https://project-ref.supabase.co///  ',
      SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
      UNRELATED: 'ignored',
    });

    expect(config).toEqual({
      supabaseUrl: 'https://project-ref.supabase.co',
      serviceRoleKey: SERVICE_ROLE_KEY,
    });
  });

  it('accepts a plain http URL', () => {
    expect(
      readSupabaseOperatorConfig({
        SUPABASE_URL: 'http://127.0.0.1:54321/',
        SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
      }).supabaseUrl,
    ).toBe('http://127.0.0.1:54321');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['whitespace-only', '   '],
  ])('rejects a %s SUPABASE_URL naming the variable only', (_label, value) => {
    const error = thrownBy(() =>
      readSupabaseOperatorConfig({
        SUPABASE_URL: value,
        SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
      }),
    );

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('Missing required environment variable: SUPABASE_URL');
    expect(message).toContain('SUPABASE_URL');
    expect(message).not.toContain(SERVICE_ROLE_KEY);
  });

  it.each(['not-a-url-secret-value', 'ftp://secret-project.example', 'javascript:alert(1)'])(
    'rejects invalid SUPABASE_URL %s without echoing the value',
    (value) => {
      const error = thrownBy(() =>
        readSupabaseOperatorConfig({
          SUPABASE_URL: value,
          SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
        }),
      );

      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toBe('SUPABASE_URL must be a valid http(s) URL.');
      expect(message).toContain('SUPABASE_URL');
      expect(message).not.toContain(value);
      expect(message).not.toContain('secret');
      expect(message).not.toContain(SERVICE_ROLE_KEY);
    },
  );

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['whitespace-only', '   '],
  ])('rejects a %s SUPABASE_SERVICE_ROLE_KEY naming the variable only', (_label, value) => {
    const error = thrownBy(() =>
      readSupabaseOperatorConfig({
        SUPABASE_URL: SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY: value,
      }),
    );

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('Missing required environment variable: SUPABASE_SERVICE_ROLE_KEY');
    expect(message).toContain('SUPABASE_SERVICE_ROLE_KEY');
  });

  it('rejects a SUPABASE_SERVICE_ROLE_KEY containing whitespace without echoing it', () => {
    const key = 'very-secret-service-role-key with space';
    const error = thrownBy(() =>
      readSupabaseOperatorConfig({
        SUPABASE_URL: SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY: key,
      }),
    );

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('SUPABASE_SERVICE_ROLE_KEY must not contain whitespace.');
    expect(message).not.toContain('very-secret-service-role-key');
    expect(message).not.toContain('with space');
  });

  it('rejects a publishable key (sb_publishable_*) without echoing it', () => {
    const key = 'sb_publishable_abc123secret';
    const error = thrownBy(() =>
      readSupabaseOperatorConfig({
        SUPABASE_URL: SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY: key,
      }),
    );

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('SUPABASE_SERVICE_ROLE_KEY must not be a publishable key.');
    expect(message).not.toContain('sb_publishable_');
    expect(message).not.toContain('abc123secret');
  });
});

describe('loadSiteRouteSnapshot', () => {
  it('uses the global fetch and a 10s timeout when fetchImpl is omitted', async () => {
    const mock = mockFetchByTable({});
    vi.stubGlobal('fetch', mock);
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');

    const snapshot = await loadSiteRouteSnapshot(CONFIG);

    expect(snapshot).toEqual({ sites: [], subdomains: [] });
    expect(mock).toHaveBeenCalledTimes(2);
    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
  });

  it('fails closed when one table exceeds the page limit', async () => {
    const mock = mockFetchByTable({
      sites: () => jsonResponse([VALID_SITE_ROW]),
    });

    const error = await rejectionOf(loadSiteRouteSnapshot(CONFIG, mock));

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('Loading sites exceeded the page limit.');
    expect(message).not.toContain(SERVICE_ROLE_KEY);
    expect((error as Error).cause).toBeUndefined();
    expect(callsForTable(mock, 'sites')).toHaveLength(1000);
  });

  it('keyset-paginates sites and subdomains, sends auth headers and maps rows', async () => {
    const mock = mockFetchByTable({
      sites: (url) => {
        const after = url.searchParams.get('id');
        if (after === null) return jsonResponse([VALID_SITE_ROW]);
        if (after === `gt.${SITE_ID}`) return jsonResponse([VALID_SITE_2_ROW]);
        if (after === `gt.${SITE_2_ID}`) return jsonResponse([]);
        return Promise.reject(new Error('Unexpected sites keyset cursor'));
      },
      subdomains: (url) => {
        const after = url.searchParams.get('id');
        if (after === null) return jsonResponse([VALID_SUBDOMAIN_ROW]);
        if (after === `gt.${SUBDOMAIN_ID}`) return jsonResponse([VALID_SUBDOMAIN_2_ROW]);
        if (after === `gt.${SUBDOMAIN_2_ID}`) return jsonResponse([]);
        return Promise.reject(new Error('Unexpected subdomains keyset cursor'));
      },
    });

    const snapshot = await loadSiteRouteSnapshot(CONFIG, mock);

    expect(snapshot).toEqual({
      sites: [
        { id: SITE_ID, organizationId: ORG_ID, status: 'published' },
        { id: SITE_2_ID, organizationId: ORG_ID, status: 'draft' },
      ],
      subdomains: [
        {
          id: SUBDOMAIN_ID,
          siteId: SITE_ID,
          organizationId: ORG_ID,
          hostname: 'shop.livocal.tech',
          status: 'active',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
        {
          id: SUBDOMAIN_2_ID,
          siteId: SITE_2_ID,
          organizationId: ORG_ID,
          hostname: 'preview.livocal.tech',
          status: 'reserved',
          updatedAt: '2026-12-20T10:00:00.000Z',
        },
      ],
    });

    const siteCalls = callsForTable(mock, 'sites');
    const subdomainCalls = callsForTable(mock, 'subdomains');
    expect(siteCalls).toHaveLength(3);
    expect(subdomainCalls).toHaveLength(3);

    for (const url of [...siteCalls, ...subdomainCalls]) {
      expect(`${url.origin}${url.pathname}`).toMatch(
        /^https:\/\/project-ref\.supabase\.co\/rest\/v1\/(?:sites|subdomains)$/,
      );
      expect(url.searchParams.get('order')).toBe('id.asc');
      expect(url.searchParams.get('limit')).toBe('1000');
      expect(url.toString()).not.toContain(SERVICE_ROLE_KEY);
    }

    for (const url of siteCalls) {
      expect(url.searchParams.get('select')).toBe('id,organization_id,status');
    }
    for (const url of subdomainCalls) {
      expect(url.searchParams.get('select')).toBe(
        'id,site_id,organization_id,hostname,status,updated_at',
      );
    }

    const siteCursors = siteCalls.map((url) => url.searchParams.get('id'));
    expect(siteCursors).toEqual([null, `gt.${SITE_ID}`, `gt.${SITE_2_ID}`]);
    const subdomainCursors = subdomainCalls.map((url) => url.searchParams.get('id'));
    expect(subdomainCursors).toEqual([null, `gt.${SUBDOMAIN_ID}`, `gt.${SUBDOMAIN_2_ID}`]);

    for (const call of mock.mock.calls) {
      const init = call[1] ?? {};
      expect(header(init, 'apikey')).toBe(SERVICE_ROLE_KEY);
      expect(header(init, 'Authorization')).toBe(`Bearer ${SERVICE_ROLE_KEY}`);
      expect(header(init, 'Accept')).toBe('application/json');
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('rejects a non-array response with a static error that echoes no key or body', async () => {
    for (const table of ['sites', 'subdomains'] as const) {
      const bodyMarker = `sensitive-${table}-response-body-marker`;
      const badHandler: TableHandler = () =>
        jsonResponse({ error: bodyMarker, leaked: SERVICE_ROLE_KEY });
      const mock = mockFetchByTable(
        table === 'sites' ? { sites: badHandler } : { subdomains: badHandler },
      );

      const error = await rejectionOf(loadSiteRouteSnapshot(CONFIG, mock));

      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toBe(`Loading ${table} returned an unexpected response.`);
      expect(message).not.toContain(SERVICE_ROLE_KEY);
      expect(message).not.toContain(bodyMarker);
      expect((error as Error).cause).toBeUndefined();
    }
  });

  it('rejects malformed row ids while paginating with a static error', async () => {
    const bodyMarker = 'sensitive-malformed-id-marker';
    const mock = mockFetchByTable({
      sites: () => jsonResponse([{ ...VALID_SITE_ROW, id: bodyMarker }]),
    });

    const error = await rejectionOf(loadSiteRouteSnapshot(CONFIG, mock));

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('Loading sites returned an unexpected row shape.');
    expect(message).not.toContain(SERVICE_ROLE_KEY);
    expect(message).not.toContain(bodyMarker);
  });

  it('validates every sites and subdomains row shape with static errors', async () => {
    const bodyMarker = 'sensitive-row-marker';

    const badSites = mockFetchByTable({
      sites: (url) => {
        if (url.searchParams.has('id')) return jsonResponse([]);
        return jsonResponse([
          VALID_SITE_ROW,
          {
            ...VALID_SITE_2_ROW,
            organization_id: `${bodyMarker}-not-a-uuid`,
          },
        ]);
      },
    });
    const sitesError = await rejectionOf(loadSiteRouteSnapshot(CONFIG, badSites));
    expect(sitesError).toBeInstanceOf(Error);
    expect((sitesError as Error).message).toBe('Unexpected sites row shape.');
    expect((sitesError as Error).message).not.toContain(SERVICE_ROLE_KEY);
    expect((sitesError as Error).message).not.toContain(bodyMarker);

    const badSubdomains = mockFetchByTable({
      subdomains: (url) => {
        if (url.searchParams.has('id')) return jsonResponse([]);
        return jsonResponse([
          VALID_SUBDOMAIN_ROW,
          {
            ...VALID_SUBDOMAIN_2_ROW,
            hostname: bodyMarker,
            updated_at: '',
          },
        ]);
      },
    });
    const subdomainError = await rejectionOf(loadSiteRouteSnapshot(CONFIG, badSubdomains));
    expect(subdomainError).toBeInstanceOf(Error);
    expect((subdomainError as Error).message).toBe('Unexpected subdomains row shape.');
    expect((subdomainError as Error).message).not.toContain(SERVICE_ROLE_KEY);
    expect((subdomainError as Error).message).not.toContain(bodyMarker);
  });

  it('rejects an HTTP error status with a static error that echoes no key or body', async () => {
    const bodyMarker = 'sensitive-http-error-body-marker';
    const mock = mockFetchByTable({
      sites: () =>
        new Response(JSON.stringify({ message: bodyMarker, leaked: SERVICE_ROLE_KEY }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const error = await rejectionOf(loadSiteRouteSnapshot(CONFIG, mock));

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('Supabase request failed (HTTP 503).');
    expect(message).not.toContain(SERVICE_ROLE_KEY);
    expect(message).not.toContain(bodyMarker);
    expect((error as Error).cause).toBeUndefined();
  });

  it('rejects an unreadable JSON body with a static error that echoes no key or body', async () => {
    const bodyMarker = 'sensitive-unreadable-body-marker';
    const mock = mockFetchByTable({
      sites: () => new Response(bodyMarker, { status: 200 }),
    });

    const error = await rejectionOf(loadSiteRouteSnapshot(CONFIG, mock));

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('Supabase returned an unreadable response.');
    expect(message).not.toContain(SERVICE_ROLE_KEY);
    expect(message).not.toContain(bodyMarker);
    expect((error as Error).cause).toBeUndefined();
  });

  it('maps a fetch network failure to an error containing only the error name', async () => {
    const networkError = new TypeError('fetch failed with secret-marker and account details');
    const mock = mockFetchByTable({
      sites: () => Promise.reject(networkError),
    });

    const error = await rejectionOf(loadSiteRouteSnapshot(CONFIG, mock));

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toBe('Supabase request failed (TypeError).');
    expect(message).not.toContain('secret-marker');
    expect(message).not.toContain(SERVICE_ROLE_KEY);
    expect((error as Error).cause).toBeUndefined();
  });

  it('maps a named timeout error and a non-Error rejection to error names only', async () => {
    const timeoutError = new Error('The operation was aborted due to timeout: secret-marker');
    timeoutError.name = 'TimeoutError';
    const timeoutMock = mockFetchByTable({
      sites: () => Promise.reject(timeoutError),
    });
    const timeoutFailure = await rejectionOf(loadSiteRouteSnapshot(CONFIG, timeoutMock));
    expect(timeoutFailure).toBeInstanceOf(Error);
    expect((timeoutFailure as Error).message).toBe('Supabase request failed (TimeoutError).');
    expect((timeoutFailure as Error).message).not.toContain('secret-marker');

    const nonErrorMock = mockFetchByTable({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- intentional non-Error rejection
      sites: () => Promise.reject('secret-string-rejection'),
    });
    const nonErrorFailure = await rejectionOf(loadSiteRouteSnapshot(CONFIG, nonErrorMock));
    expect(nonErrorFailure).toBeInstanceOf(Error);
    expect((nonErrorFailure as Error).message).toBe('Supabase request failed (UnknownError).');
    expect((nonErrorFailure as Error).message).not.toContain('secret-string-rejection');
  });
});
