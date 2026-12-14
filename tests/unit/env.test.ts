import { describe, expect, it } from 'vitest';

import { ENV_VARIABLES, envResult, readEnv } from '@/config/env';

const validEnv = {
  VITE_APP_ENV: 'development',
  VITE_SITES_ROOT_DOMAIN: 'sites.example.com',
  VITE_DASHBOARD_URL: 'http://localhost:5173',
};

function issueVariables(result: ReturnType<typeof readEnv>): string[] {
  return result.ok ? [] : result.issues.map((issue) => issue.variable);
}

function issueFor(result: ReturnType<typeof readEnv>, variable: string): string | undefined {
  if (result.ok) return undefined;
  return result.issues.find((issue) => issue.variable === variable)?.message;
}

describe('environment schema', () => {
  it('accepts a valid environment and returns a frozen typed config', () => {
    const result = readEnv(validEnv);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.config).toEqual({
      environment: 'development',
      sitesRootDomain: 'sites.example.com',
      dashboardUrl: 'http://localhost:5173',
    });
    expect(Object.isFrozen(result.config)).toBe(true);
  });

  it('normalises case and whitespace in the sites root domain', () => {
    const result = readEnv({ ...validEnv, VITE_SITES_ROOT_DOMAIN: '  Sites.Example.COM ' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.sitesRootDomain).toBe('sites.example.com');
  });

  it('reports every missing variable by name', () => {
    const result = readEnv({});

    expect(result.ok).toBe(false);
    expect(issueVariables(result).sort()).toEqual([...ENV_VARIABLES].sort());
  });

  it('ignores unrelated variables and never copies them into config', () => {
    const result = readEnv({
      ...validEnv,
      VITE_UNRELATED_SETTING: 'ignored-value',
      OTHER: 'nope',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.config).sort()).toEqual([
      'dashboardUrl',
      'environment',
      'sitesRootDomain',
    ]);
  });

  it.each([
    ['a protocol', 'https://sites.example.com'],
    ['a path', 'sites.example.com/dashboard'],
    ['a port', 'sites.example.com:8443'],
    ['a single label', 'localhost'],
    ['a trailing dot', 'sites.example.com.'],
    ['an underscore', 'sites_example.com'],
  ])('rejects a sites root domain containing %s', (_case, value) => {
    const result = readEnv({ ...validEnv, VITE_SITES_ROOT_DOMAIN: value });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_SITES_ROOT_DOMAIN')).toMatch(/bare hostname/);
  });

  it('rejects a malformed dashboard URL', () => {
    const result = readEnv({ ...validEnv, VITE_DASHBOARD_URL: 'not-a-url' });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_DASHBOARD_URL')).toMatch(/absolute http\(s\) URL/);
  });

  it('rejects an http dashboard URL in production', () => {
    const result = readEnv({
      ...validEnv,
      VITE_APP_ENV: 'production',
      VITE_DASHBOARD_URL: 'http://dashboard.example.com',
    });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_DASHBOARD_URL')).toMatch(/https/);
  });

  it('accepts an https dashboard URL in production', () => {
    const result = readEnv({
      ...validEnv,
      VITE_APP_ENV: 'production',
      VITE_DASHBOARD_URL: 'https://dashboard.example.com',
    });

    expect(result.ok).toBe(true);
  });

  it('rejects an unknown app environment', () => {
    const result = readEnv({ ...validEnv, VITE_APP_ENV: 'staging-eu' });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_APP_ENV')).toMatch(/development, staging, production/);
  });

  it('never echoes supplied values in error messages', () => {
    const result = readEnv({
      ...validEnv,
      VITE_APP_ENV: 'production',
      VITE_DASHBOARD_URL: 'http://internal-host.company.internal',
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;

    const messages = result.issues.map((issue) => issue.message).join(' ');
    expect(messages).not.toContain('internal-host');
  });

  it('exposes a valid config to the application at import time', () => {
    // Provided by the `test.env` block in vite.config.ts.
    expect(envResult.ok).toBe(true);
    if (!envResult.ok) return;
    expect(envResult.config.sitesRootDomain).toBe('sites.example.com');
  });
});
