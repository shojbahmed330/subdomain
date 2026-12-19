import { afterEach, describe, expect, it } from 'vitest';

import {
  loadServerEnv,
  readServerEnv,
  SERVER_ENV_VARIABLES,
  ServerEnvValidationError,
} from '../../../supabase/functions/_shared/env';

const VALID_SOURCE = {
  CLOUDFLARE_API_TOKEN: 'cf-test-token-abc123',
  CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  CLOUDFLARE_ZONE_ID: 'b'.repeat(32),
  CLOUDFLARE_SITES_ROOT_DOMAIN: 'livocal.tech',
  CLOUDFLARE_SITES_KV_NAMESPACE_ID: 'c'.repeat(32),
} as const;

function issueFor(result: ReturnType<typeof readServerEnv>, variable: string): string | undefined {
  if (result.ok) return undefined;
  return result.issues.find((issue) => issue.variable === variable)?.message;
}

function thrownBy(source: Record<string, string | undefined>): ServerEnvValidationError {
  try {
    loadServerEnv(source);
  } catch (error) {
    if (error instanceof ServerEnvValidationError) return error;
    throw error;
  }
  throw new Error('loadServerEnv did not throw');
}

const ORIGINAL_PROCESS_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_PROCESS_ENV };
});

describe('server-side Cloudflare env validation', () => {
  it('accepts a valid config and returns a frozen typed object', () => {
    const result = readServerEnv(VALID_SOURCE);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config).toEqual({
      apiToken: VALID_SOURCE.CLOUDFLARE_API_TOKEN,
      accountId: VALID_SOURCE.CLOUDFLARE_ACCOUNT_ID,
      zoneId: VALID_SOURCE.CLOUDFLARE_ZONE_ID,
      sitesRootDomain: 'livocal.tech',
      sitesKvNamespaceId: VALID_SOURCE.CLOUDFLARE_SITES_KV_NAMESPACE_ID,
    });
    expect(Object.isFrozen(result.config)).toBe(true);
    expect(Object.keys(result.config).sort()).toEqual([
      'accountId',
      'apiToken',
      'sitesKvNamespaceId',
      'sitesRootDomain',
      'zoneId',
    ]);
  });

  it('normalises case and surrounding whitespace in the sites root domain', () => {
    const result = readServerEnv({
      ...VALID_SOURCE,
      CLOUDFLARE_SITES_ROOT_DOMAIN: '  SiteS.Example.COM ',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.sitesRootDomain).toBe('sites.example.com');
  });

  it('reads process.env by default via loadServerEnv()', () => {
    process.env = { ...ORIGINAL_PROCESS_ENV, ...VALID_SOURCE };
    const config = loadServerEnv();
    expect(config).toEqual({
      apiToken: VALID_SOURCE.CLOUDFLARE_API_TOKEN,
      accountId: VALID_SOURCE.CLOUDFLARE_ACCOUNT_ID,
      zoneId: VALID_SOURCE.CLOUDFLARE_ZONE_ID,
      sitesRootDomain: 'livocal.tech',
      sitesKvNamespaceId: VALID_SOURCE.CLOUDFLARE_SITES_KV_NAMESPACE_ID,
    });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('reports every missing variable by name', () => {
    const result = readServerEnv({});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((issue) => issue.variable).sort()).toEqual(
      [...SERVER_ENV_VARIABLES].sort(),
    );
  });

  it('rejects a missing token and names the variable without echoing values', () => {
    const result = readServerEnv({ ...VALID_SOURCE, CLOUDFLARE_API_TOKEN: undefined });
    expect(result.ok).toBe(false);
    expect(issueFor(result, 'CLOUDFLARE_API_TOKEN')).toMatch(/required/);

    const error = thrownBy({ ...VALID_SOURCE, CLOUDFLARE_API_TOKEN: undefined });
    expect(error.name).toBe('ServerEnvValidationError');
    expect(error.message).toContain('CLOUDFLARE_API_TOKEN');
    expect(error.issues.map((issue) => issue.variable)).toContain('CLOUDFLARE_API_TOKEN');
  });

  it('rejects a token containing whitespace without echoing the token', () => {
    const token = 'cf-secret-token-with space';
    const result = readServerEnv({ ...VALID_SOURCE, CLOUDFLARE_API_TOKEN: token });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const issue = result.issues.find((entry) => entry.variable === 'CLOUDFLARE_API_TOKEN');
    expect(issue?.message).toMatch(/whitespace/);
    expect(issue?.message).not.toContain(token);
    expect(issue?.message).not.toContain('cf-secret-token');

    const error = thrownBy({ ...VALID_SOURCE, CLOUDFLARE_API_TOKEN: token });
    expect(error.message).not.toContain('cf-secret-token');
    expect(error.message).not.toContain('with space');
  });

  it('rejects a token that starts with "Bearer " (with or without case)', () => {
    for (const token of ['Bearer cf-secret-token', 'bearer cf-secret-token']) {
      const result = readServerEnv({ ...VALID_SOURCE, CLOUDFLARE_API_TOKEN: token });
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      const issue = result.issues.find((entry) => entry.variable === 'CLOUDFLARE_API_TOKEN');
      // "Bearer ..." contains whitespace, which is rejected before the prefix check.
      expect(issue?.message).toMatch(/whitespace|Bearer/);
      expect(issue?.message).not.toContain('cf-secret-token');
    }

    const prefixOnly = readServerEnv({
      ...VALID_SOURCE,
      CLOUDFLARE_API_TOKEN: 'Bearer\u00a0cf-secret-token',
    });
    // Non-breaking space is whitespace too, so the token is still rejected without echoing it.
    expect(prefixOnly.ok).toBe(false);
  });

  it('rejects an empty token', () => {
    const result = readServerEnv({ ...VALID_SOURCE, CLOUDFLARE_API_TOKEN: '' });
    expect(result.ok).toBe(false);
    expect(issueFor(result, 'CLOUDFLARE_API_TOKEN')).toMatch(/required/);
  });

  it.each([
    ['a protocol', 'https://secret-domain.test'],
    ['a path', 'secret-domain.test/sites'],
    ['a port', 'secret-domain.test:443'],
    ['a single label', 'secretdomain'],
    ['a trailing dot', 'secret-domain.test.'],
    ['an underscore', 'secret_domain.test'],
  ])('rejects a sites root domain with %s', (_label, domain) => {
    const result = readServerEnv({ ...VALID_SOURCE, CLOUDFLARE_SITES_ROOT_DOMAIN: domain });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const issue = result.issues.find((entry) => entry.variable === 'CLOUDFLARE_SITES_ROOT_DOMAIN');
    expect(issue?.message).toMatch(/bare hostname/);
    expect(issue?.message).not.toContain('secret');
  });

  it('rejects missing or whitespace-containing account and zone ids', () => {
    const missingIds = readServerEnv({
      ...VALID_SOURCE,
      CLOUDFLARE_ACCOUNT_ID: undefined,
      CLOUDFLARE_ZONE_ID: undefined,
    });
    expect(missingIds.ok).toBe(false);
    if (missingIds.ok) return;
    expect(missingIds.issues.map((issue) => issue.variable).sort()).toEqual([
      'CLOUDFLARE_ACCOUNT_ID',
      'CLOUDFLARE_ZONE_ID',
    ]);

    const spaced = readServerEnv({
      ...VALID_SOURCE,
      CLOUDFLARE_ACCOUNT_ID: 'abcd 1234',
      CLOUDFLARE_ZONE_ID: 'zone id',
    });
    expect(spaced.ok).toBe(false);
    if (spaced.ok) return;
    expect(issueFor(spaced, 'CLOUDFLARE_ACCOUNT_ID')).toMatch(/whitespace/);
    expect(issueFor(spaced, 'CLOUDFLARE_ZONE_ID')).toMatch(/whitespace/);
  });

  it('requires a non-empty sites KV namespace id without whitespace', () => {
    const missing = readServerEnv({
      ...VALID_SOURCE,
      CLOUDFLARE_SITES_KV_NAMESPACE_ID: undefined,
    });
    expect(missing.ok).toBe(false);
    expect(issueFor(missing, 'CLOUDFLARE_SITES_KV_NAMESPACE_ID')).toMatch(/required/);

    const spaced = readServerEnv({
      ...VALID_SOURCE,
      CLOUDFLARE_SITES_KV_NAMESPACE_ID: 'namespace id',
    });
    expect(spaced.ok).toBe(false);
    expect(issueFor(spaced, 'CLOUDFLARE_SITES_KV_NAMESPACE_ID')).toMatch(/whitespace/);
  });

  it('does not copy unrelated environment variables into the config', () => {
    const result = readServerEnv({ ...VALID_SOURCE, VITE_SUPABASE_ANON_KEY: 'public', OTHER: 'x' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.config).sort()).toEqual([
      'accountId',
      'apiToken',
      'sitesKvNamespaceId',
      'sitesRootDomain',
      'zoneId',
    ]);
  });
});
