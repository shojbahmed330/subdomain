import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSite,
  createSubdomain,
  getSite,
  listSites,
  listSiteSubdomains,
  mapSitesError,
  releaseSubdomain,
  sitesQueryKeys,
  updateSite,
} from '@/features/sites/api';

const mocks = vi.hoisted((): { client: unknown } => ({ client: null }));

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => mocks.client,
}));

interface QueryResult {
  readonly data?: unknown;
  readonly error?: unknown;
}

function query(result: QueryResult = {}): Record<string, unknown> {
  const resolved = { data: null, error: null, ...result };
  const builder: Record<string, unknown> = {};
  const self = (): Record<string, unknown> => builder;
  for (const method of ['select', 'eq', 'neq', 'order', 'insert', 'update', 'delete']) {
    builder[method] = vi.fn(self);
  }
  builder.maybeSingle = vi.fn(() => Promise.resolve(resolved));
  builder.single = vi.fn(() => Promise.resolve(resolved));
  builder.then = (
    onFulfilled?: (value: typeof resolved) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(resolved).then(onFulfilled, onRejected);
  return builder;
}

function clientWith(builders: Record<string, unknown>): Record<string, unknown> {
  return {
    from: vi.fn((table: string) => builders[table] ?? query()),
  };
}

const SITE = {
  id: 'site-1',
  organization_id: 'org-1',
  name: 'My Site',
  slug: 'my-site-1234abcd',
  status: 'draft',
  created_by: 'user-1',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const SUBDOMAIN = {
  id: 'sub-1',
  site_id: 'site-1',
  organization_id: 'org-1',
  label: 'myshop',
  root_domain: 'sites.example.com',
  hostname: 'myshop.sites.example.com',
  is_primary: true,
  status: 'reserved',
  created_by: 'user-1',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client = undefined;
});

describe('mapSitesError', () => {
  it.each([
    [
      'Plan limit reached for websites',
      { code: 'limit_reached', message: "Your plan's website limit has been reached." },
    ],
    [
      'Plan limit reached for subdomains',
      { code: 'limit_reached', message: "Your plan's subdomain limit has been reached." },
    ],
    [
      'duplicate key value violates unique constraint "subdomains_hostname_key"',
      { code: 'conflict', message: 'This subdomain is already taken.' },
    ],
    [
      'duplicate key value violates unique constraint "sites_organization_slug_key"',
      { code: 'conflict', message: 'A site with this slug already exists.' },
    ],
    [
      'new row violates check constraint "subdomains_label_check"',
      { code: 'invalid', message: 'Choose a valid one-level subdomain.' },
    ],
    [
      'new row violates row-level security policy for table "sites"',
      { code: 'not_allowed', message: 'You do not have permission to perform this action.' },
    ],
    [
      'Failed to fetch',
      { code: 'network', message: 'Unable to reach the server. Please try again.' },
    ],
    [
      'something unexpected',
      { code: 'unknown', message: 'Something went wrong. Please try again.' },
    ],
  ])('maps %s', (message, expected) => {
    expect(mapSitesError({ message })).toEqual(expected);
  });

  it('maps a 23505 code without a known constraint to a generic conflict', () => {
    expect(mapSitesError({ code: '23505', message: 'duplicate key value' })).toEqual({
      code: 'conflict',
      message: 'This item already exists.',
    });
  });

  it('maps 42501 and permission errors to not_allowed', () => {
    expect(mapSitesError({ code: '42501', message: 'denied' }).code).toBe('not_allowed');
    expect(mapSitesError({ message: 'permission denied for table sites' }).code).toBe(
      'not_allowed',
    );
  });
});

describe('sites API', () => {
  it('lists sites for the active organization, newest first, excluding deleted', async () => {
    const builder = query({ data: [SITE] });
    mocks.client = clientWith({ sites: builder });

    const result = await listSites('org-1');

    expect(result).toEqual({ ok: true, data: [SITE] });
    expect(builder.select).toHaveBeenCalledWith('*');
    expect(builder.eq).toHaveBeenCalledWith('organization_id', 'org-1');
    expect(builder.neq).toHaveBeenCalledWith('status', 'deleted');
    expect(builder.order).toHaveBeenCalledWith('created_at', { ascending: false });
  });

  it('returns a mapped error when listing fails', async () => {
    mocks.client = clientWith({
      sites: query({ error: { message: 'Failed to fetch' } }),
    });

    const result = await listSites('org-1');
    expect(result).toEqual({
      ok: false,
      error: { code: 'network', message: 'Unable to reach the server. Please try again.' },
    });
  });

  it('creates a site with the given name and generated slug', async () => {
    const builder = query({ data: SITE });
    mocks.client = clientWith({ sites: builder });

    const result = await createSite('org-1', { name: 'My Site', slug: 'my-site-1234abcd' });

    expect(result).toEqual({ ok: true, data: SITE });
    expect(builder.insert).toHaveBeenCalledWith({
      organization_id: 'org-1',
      name: 'My Site',
      slug: 'my-site-1234abcd',
    });
    expect(builder.select).toHaveBeenCalledWith('*');
    expect(builder.single).toHaveBeenCalled();
  });

  it('maps the website plan limit on create', async () => {
    mocks.client = clientWith({
      sites: query({ error: { code: 'P0001', message: 'Plan limit reached for websites' } }),
    });

    const result = await createSite('org-1', { name: 'My Site', slug: 'my-site-1234abcd' });
    expect(result).toEqual({
      ok: false,
      error: { code: 'limit_reached', message: "Your plan's website limit has been reached." },
    });
  });

  it('gets a site by id', async () => {
    const builder = query({ data: SITE });
    mocks.client = clientWith({ sites: builder });

    expect(await getSite('site-1')).toEqual({ ok: true, data: SITE });
    expect(builder.eq).toHaveBeenCalledWith('id', 'site-1');
    expect(builder.maybeSingle).toHaveBeenCalled();
  });

  it('updates a site', async () => {
    const builder = query({ data: { ...SITE, status: 'published' } });
    mocks.client = clientWith({ sites: builder });

    const result = await updateSite('site-1', { status: 'published' });
    expect(result).toEqual({ ok: true, data: { ...SITE, status: 'published' } });
    expect(builder.update).toHaveBeenCalledWith({ status: 'published' });
    expect(builder.eq).toHaveBeenCalledWith('id', 'site-1');
  });

  it('lists subdomains for a site', async () => {
    const builder = query({ data: [SUBDOMAIN] });
    mocks.client = clientWith({ subdomains: builder });

    expect(await listSiteSubdomains('site-1')).toEqual({ ok: true, data: [SUBDOMAIN] });
    expect(builder.eq).toHaveBeenCalledWith('site_id', 'site-1');
    expect(builder.order).toHaveBeenCalledWith('created_at', { ascending: true });
  });

  it('creates a subdomain with the configured root domain', async () => {
    const builder = query({ data: SUBDOMAIN });
    mocks.client = clientWith({ subdomains: builder });

    const result = await createSubdomain({
      organizationId: 'org-1',
      siteId: 'site-1',
      label: 'myshop',
      rootDomain: 'sites.example.com',
    });

    expect(result).toEqual({ ok: true, data: SUBDOMAIN });
    expect(builder.insert).toHaveBeenCalledWith({
      organization_id: 'org-1',
      site_id: 'site-1',
      label: 'myshop',
      root_domain: 'sites.example.com',
      is_primary: false,
    });
  });

  it('maps a duplicate subdomain to a conflict', async () => {
    mocks.client = clientWith({
      subdomains: query({
        error: {
          code: '23505',
          message: 'duplicate key value violates unique constraint "subdomains_hostname_key"',
        },
      }),
    });

    const result = await createSubdomain({
      organizationId: 'org-1',
      siteId: 'site-1',
      label: 'myshop',
      rootDomain: 'sites.example.com',
    });
    expect(result).toEqual({
      ok: false,
      error: { code: 'conflict', message: 'This subdomain is already taken.' },
    });
  });

  it('releases a subdomain by setting its status to disabled', async () => {
    const builder = query({ data: { ...SUBDOMAIN, status: 'disabled' } });
    mocks.client = clientWith({ subdomains: builder });

    const result = await releaseSubdomain('sub-1');
    expect(result).toEqual({ ok: true, data: { ...SUBDOMAIN, status: 'disabled' } });
    expect(builder.update).toHaveBeenCalledWith({ status: 'disabled' });
    expect(builder.eq).toHaveBeenCalledWith('id', 'sub-1');
  });

  it('builds organization-scoped query keys', () => {
    expect(sitesQueryKeys.list('org-1')).toEqual(['organizations', 'org-1', 'sites']);
    expect(sitesQueryKeys.site('org-1', 'site-1')).toEqual([
      'organizations',
      'org-1',
      'sites',
      'site-1',
    ]);
    expect(sitesQueryKeys.subdomains('org-1', 'site-1')).toEqual([
      'organizations',
      'org-1',
      'sites',
      'site-1',
      'subdomains',
    ]);
  });
});
