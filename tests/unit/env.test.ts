import { describe, expect, it } from 'vitest';

import { ENV_VARIABLES, envResult, readEnv } from '@/config/env';

/** Header {"alg":"HS256"}, payload {"role":"anon"} — a throwaway, unsigned fixture. */
const ANON_KEY = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.test-signature';
/** Header {"alg":"HS256"}, payload {"role":"service_role"} — must be refused. */
const SERVICE_ROLE_KEY = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.test-signature';

const validEnv = {
  VITE_APP_ENV: 'development',
  VITE_SITES_ROOT_DOMAIN: 'sites.example.com',
  VITE_DASHBOARD_URL: 'http://localhost:5173',
  VITE_SUPABASE_URL: 'http://127.0.0.1:54421',
  VITE_SUPABASE_ANON_KEY: ANON_KEY,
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
      supabaseUrl: 'http://127.0.0.1:54421',
      supabaseAnonKey: ANON_KEY,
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
      'supabaseAnonKey',
      'supabaseUrl',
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
      VITE_SUPABASE_URL: 'https://control.example.com',
    });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_DASHBOARD_URL')).toMatch(/https/);
  });

  it('accepts https URLs in production', () => {
    const result = readEnv({
      ...validEnv,
      VITE_APP_ENV: 'production',
      VITE_DASHBOARD_URL: 'https://dashboard.example.com',
      VITE_SUPABASE_URL: 'https://control.example.com',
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
    expect(envResult.config.supabaseUrl).toBe('http://127.0.0.1:54421');
  });
});

describe('supabase environment variables', () => {
  it('names the anon key when it is missing', () => {
    const result = readEnv({ ...validEnv, VITE_SUPABASE_ANON_KEY: undefined });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_SUPABASE_ANON_KEY')).toMatch(/required|non-empty/);
  });

  it('rejects a blank anon key', () => {
    const result = readEnv({ ...validEnv, VITE_SUPABASE_ANON_KEY: '   ' });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_SUPABASE_ANON_KEY')).toMatch(/required/);
  });

  it('rejects a malformed supabase URL', () => {
    const result = readEnv({ ...validEnv, VITE_SUPABASE_URL: 'not-a-url' });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_SUPABASE_URL')).toMatch(/absolute http\(s\) URL/);
  });

  it('rejects a plain hostname without a protocol', () => {
    const result = readEnv({ ...validEnv, VITE_SUPABASE_URL: 'control.example.com' });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_SUPABASE_URL')).toMatch(/absolute http\(s\) URL/);
  });

  it('rejects an http supabase URL in production', () => {
    const result = readEnv({
      ...validEnv,
      VITE_APP_ENV: 'production',
      VITE_DASHBOARD_URL: 'https://dashboard.example.com',
      VITE_SUPABASE_URL: 'http://control.example.com',
    });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_SUPABASE_URL')).toMatch(/https/);
  });

  it('rejects a legacy service_role JWT', () => {
    const result = readEnv({ ...validEnv, VITE_SUPABASE_ANON_KEY: SERVICE_ROLE_KEY });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_SUPABASE_ANON_KEY')).toMatch(/anon\/publishable key/);
  });

  it('rejects a new-format secret key', () => {
    const result = readEnv({
      ...validEnv,
      VITE_SUPABASE_ANON_KEY: 'sb_secret_abc123_not_a_real_key',
    });

    expect(result.ok).toBe(false);
    expect(issueFor(result, 'VITE_SUPABASE_ANON_KEY')).toMatch(/anon\/publishable key/);
  });

  it('accepts a new-format publishable key', () => {
    const result = readEnv({
      ...validEnv,
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_abc123_not_a_real_key',
    });

    expect(result.ok).toBe(true);
  });

  it('never echoes the rejected key in the error message', () => {
    const result = readEnv({ ...validEnv, VITE_SUPABASE_ANON_KEY: SERVICE_ROLE_KEY });

    expect(result.ok).toBe(false);
    if (result.ok) return;

    const messages = result.issues.map((issue) => issue.message).join(' ');
    expect(messages).not.toContain(SERVICE_ROLE_KEY);
    expect(messages).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });
});
