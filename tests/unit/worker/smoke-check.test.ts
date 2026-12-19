// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { ROUTER_HEALTH_PATH } from '../../../workers/router/src/router';
import {
  runWorkerSmoke,
  WORKER_HEALTH_PATH,
  WorkerSmokeError,
} from '../../../workers/router/src/smoke-check';

const HEALTH_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function healthResponse(
  overrides: {
    status?: number;
    body?: string;
    headers?: Record<string, string>;
  } = {},
): Response {
  return new Response(
    overrides.body ?? JSON.stringify({ ok: true, service: 'router', status: 'ok' }),
    {
      status: overrides.status ?? 200,
      headers: overrides.headers ?? HEALTH_HEADERS,
    },
  );
}

function withHeaders(
  overrides: Record<string, string>,
  base: Record<string, string> = HEALTH_HEADERS,
): Record<string, string> {
  const headers = { ...base };
  for (const [name, value] of Object.entries(overrides)) {
    const existing = Object.keys(headers).find((key) => key.toLowerCase() === name.toLowerCase());
    if (existing !== undefined) delete headers[existing];
    headers[name] = value;
  }
  return headers;
}

function notFoundResponse(): Response {
  return new Response('Not found.\n', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function mockFetch(
  handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>,
): { fetchImpl: typeof fetch; calls: Array<{ url: string; init: RequestInit | undefined }> } {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const spy = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return Promise.resolve(handler(url, init));
  });
  return { fetchImpl: spy, calls };
}

async function captureSmokeError(promise: Promise<unknown>): Promise<WorkerSmokeError> {
  const outcome = await promise.then(
    () => null,
    (error: unknown) => error,
  );
  expect(outcome).toBeInstanceOf(WorkerSmokeError);
  return outcome as WorkerSmokeError;
}

describe('runWorkerSmoke', () => {
  it('uses the same health path as the Router Worker', () => {
    expect(WORKER_HEALTH_PATH).toBe(ROUTER_HEALTH_PATH);
  });

  it('passes health and outside-root host rejection for a workers.dev staging URL', async () => {
    const mock = mockFetch((url) =>
      url.endsWith('/__router/health') ? healthResponse() : notFoundResponse(),
    );

    const report = await runWorkerSmoke({
      baseUrl: 'https://subdomain-workers-staging.example.workers.dev/',
      rootDomain: 'staging.livocal.tech',
      fetchImpl: mock.fetchImpl,
    });

    expect(mock.calls.map((call) => call.url)).toEqual([
      'https://subdomain-workers-staging.example.workers.dev/__router/health',
      'https://subdomain-workers-staging.example.workers.dev/',
    ]);
    expect(mock.calls[0]?.init?.method).toBe('GET');
    expect(mock.calls[0]?.init?.redirect).toBe('manual');
    expect(mock.calls[0]?.init?.signal).toBeDefined();
    expect(report.checks.map((check) => check.name)).toEqual(['health', 'host-parsing']);
    expect(report.checks[0]?.detail).toContain('200');
    expect(report.checks[1]?.detail).toContain('outside-root');
  });

  it('passes health and reserved-host rejection when the base host is under the root', async () => {
    const mock = mockFetch((url) =>
      url.endsWith('/__router/health') ? healthResponse() : notFoundResponse(),
    );

    const report = await runWorkerSmoke({
      baseUrl: 'https://smoke.livocal.tech',
      rootDomain: 'livocal.tech',
      fetchImpl: mock.fetchImpl,
    });

    expect(mock.calls.map((call) => call.url)).toEqual([
      'https://smoke.livocal.tech/__router/health',
      'https://www.livocal.tech/',
    ]);
    expect(report.checks.map((check) => check.name)).toEqual(['health', 'host-parsing']);
    expect(report.checks[1]?.detail).toContain('reserved');
  });

  it('fails when the health check returns a non-200 status without echoing the body', async () => {
    const mock = mockFetch(() => healthResponse({ status: 503, body: 'upstream secret token' }));

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('health');
    expect(error.message).toContain('HTTP 503');
    expect(error.message).not.toContain('upstream secret token');
  });

  it('fails when the health payload is not valid JSON', async () => {
    const mock = mockFetch(() => healthResponse({ body: '<html>not json</html>' }));

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('health');
    expect(error.message).toContain('invalid JSON');
  });

  it('fails when the health payload has an unexpected shape', async () => {
    const mock = mockFetch(() =>
      healthResponse({ body: JSON.stringify({ ok: false, service: 'router', status: 'down' }) }),
    );

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('health');
    expect(error.message).toContain('unexpected payload');
  });

  it('fails when the health response is missing no-store cache control', async () => {
    const mock = mockFetch(() =>
      healthResponse({ headers: withHeaders({ 'Cache-Control': 'public, max-age=60' }) }),
    );

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('health');
    expect(error.message).toContain('Cache-Control');
  });

  it('fails when the health response is missing nosniff', async () => {
    const headers = withHeaders({ 'X-Content-Type-Options': 'sniff' });
    const mock = mockFetch(() => healthResponse({ headers }));

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('health');
    expect(error.message).toContain('X-Content-Type-Options');
  });

  it('fails when the health request throws, reporting only the error name', async () => {
    const mock = mockFetch(() => {
      throw new TypeError('connect failed for secret-host');
    });

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('health');
    expect(error.message).toContain('request failed (TypeError)');
    expect(error.message).not.toContain('secret-host');
  });

  it('fails when an outside-root host is not rejected with 404', async () => {
    const mock = mockFetch((url) =>
      url.endsWith('/__router/health') ? healthResponse() : healthResponse(),
    );

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://subdomain-workers-staging.example.workers.dev',
        rootDomain: 'staging.livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('host-parsing');
    expect(error.message).toContain('outside-root');
    expect(error.message).toContain('HTTP 200');
  });

  it('fails when a reserved host is not rejected with 404', async () => {
    const mock = mockFetch((url) =>
      url.endsWith('/__router/health') ? healthResponse() : healthResponse(),
    );

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('host-parsing');
    expect(error.message).toContain('reserved');
  });

  it('fails when the host-parsing request throws', async () => {
    const mock = mockFetch((url) => {
      if (url.endsWith('/__router/health')) return healthResponse();
      throw new Error('socket hang up');
    });

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('host-parsing');
    expect(error.message).toContain('request failed (Error)');
  });

  it('rejects an invalid base URL before any request', async () => {
    const mock = mockFetch(() => healthResponse());

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'ftp://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('config');
    expect(error.message).toContain('base URL');
    expect(mock.calls).toHaveLength(0);
  });

  it('rejects a base URL containing credentials before any request', async () => {
    const mock = mockFetch(() => healthResponse());

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://user:pass@smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('config');
    expect(error.message).toContain('credentials');
    expect(error.message).not.toContain('pass');
    expect(mock.calls).toHaveLength(0);
  });

  it('rejects an invalid root domain before any request', async () => {
    const mock = mockFetch(() => healthResponse());

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'https://livocal.tech/path',
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('config');
    expect(error.message).toContain('root domain');
    expect(mock.calls).toHaveLength(0);
  });

  it('rejects an invalid timeout before any request', async () => {
    const mock = mockFetch(() => healthResponse());

    const error = await captureSmokeError(
      runWorkerSmoke({
        baseUrl: 'https://smoke.livocal.tech',
        rootDomain: 'livocal.tech',
        timeoutMs: 0,
        fetchImpl: mock.fetchImpl,
      }),
    );

    expect(error.check).toBe('config');
    expect(error.message).toContain('timeout');
    expect(mock.calls).toHaveLength(0);
  });
});
