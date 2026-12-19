/**
 * Post-deploy smoke checks for a deployed Router Worker.
 *
 * The checks only make GET requests and never read secrets:
 * 1. `GET /__router/health` returns HTTP 200, exact health JSON, `Cache-Control:
 *    no-store` and `X-Content-Type-Options: nosniff`.
 * 2. Host parsing fails closed:
 *    - when the smoke URL host is a one-level site host under the root, the
 *      reserved `www.<root>` host must return 404;
 *    - otherwise (for example a workers.dev staging URL) the base URL host is
 *      outside the configured root and must return 404 for non-health paths.
 *
 * Failure messages are static and never echo response bodies, tokens or
 * arbitrary request data.
 */

import { isSiteHostUnderRoot } from '../../../supabase/functions/_shared/cloudflare/site-route.ts';

export const WORKER_HEALTH_PATH = '/__router/health';

export const WORKER_SMOKE_DEFAULT_TIMEOUT_MS = 10_000;
export const WORKER_SMOKE_MIN_TIMEOUT_MS = 100;
export const WORKER_SMOKE_MAX_TIMEOUT_MS = 60_000;

const RESERVED_SMOKE_LABEL = 'www';
const BARE_ROOT_DOMAIN =
  /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export type WorkerSmokeCheckName = 'config' | 'health' | 'host-parsing';

export interface WorkerSmokeCheck {
  readonly name: 'health' | 'host-parsing';
  readonly detail: string;
}

export interface WorkerSmokeReport {
  readonly baseUrl: string;
  readonly rootDomain: string;
  readonly checks: readonly WorkerSmokeCheck[];
}

export class WorkerSmokeError extends Error {
  readonly check: WorkerSmokeCheckName;

  constructor(check: WorkerSmokeCheckName, message: string) {
    super(message);
    this.name = 'WorkerSmokeError';
    this.check = check;
  }
}

export interface RunWorkerSmokeOptions {
  readonly baseUrl: string;
  readonly rootDomain: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

interface SmokeTarget {
  readonly origin: string;
  readonly protocol: 'http:' | 'https:';
  readonly hostname: string;
  readonly rootDomain: string;
  readonly timeoutMs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHealthPayload(value: unknown): boolean {
  return (
    isRecord(value) && value.ok === true && value.service === 'router' && value.status === 'ok'
  );
}

function readTarget(options: RunWorkerSmokeOptions): SmokeTarget {
  let parsed: URL;
  try {
    parsed = new URL(options.baseUrl.trim());
  } catch {
    throw new WorkerSmokeError('config', 'base URL must be a valid http(s) URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new WorkerSmokeError('config', 'base URL must use http or https.');
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new WorkerSmokeError('config', 'base URL must not include credentials.');
  }

  const rootDomain = options.rootDomain.trim().toLowerCase().replace(/\.$/, '');
  if (!BARE_ROOT_DOMAIN.test(rootDomain)) {
    throw new WorkerSmokeError('config', 'root domain must be a bare lowercase hostname.');
  }

  const timeoutMs = options.timeoutMs ?? WORKER_SMOKE_DEFAULT_TIMEOUT_MS;
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < WORKER_SMOKE_MIN_TIMEOUT_MS ||
    timeoutMs > WORKER_SMOKE_MAX_TIMEOUT_MS
  ) {
    throw new WorkerSmokeError(
      'config',
      `timeout must be an integer between ${WORKER_SMOKE_MIN_TIMEOUT_MS} and ${WORKER_SMOKE_MAX_TIMEOUT_MS} ms.`,
    );
  }

  return {
    origin: parsed.origin,
    protocol: parsed.protocol,
    hostname: parsed.hostname.toLowerCase().replace(/\.$/, ''),
    rootDomain,
    timeoutMs,
  };
}

function errorName(error: unknown): string {
  if (error instanceof Error && error.name.length > 0) return error.name;
  return 'Error';
}

async function getOrThrow(
  fetchImpl: typeof fetch,
  url: string,
  target: SmokeTarget,
  check: 'health' | 'host-parsing',
  label: string,
): Promise<Response> {
  try {
    return await fetchImpl(url, {
      method: 'GET',
      redirect: 'manual',
      headers: { Accept: 'application/json, text/plain;q=0.9' },
      signal: AbortSignal.timeout(target.timeoutMs),
    });
  } catch (error) {
    throw new WorkerSmokeError(check, `${label} request failed (${errorName(error)})`);
  }
}

function hasNoStore(cacheControl: string | null): boolean {
  if (cacheControl === null) return false;
  return cacheControl
    .toLowerCase()
    .split(',')
    .map((part) => part.trim())
    .includes('no-store');
}

async function runHealthCheck(
  fetchImpl: typeof fetch,
  target: SmokeTarget,
): Promise<WorkerSmokeCheck> {
  const response = await getOrThrow(
    fetchImpl,
    `${target.origin}${WORKER_HEALTH_PATH}`,
    target,
    'health',
    'health',
  );
  if (response.status !== 200) {
    throw new WorkerSmokeError('health', `health check returned HTTP ${response.status}.`);
  }
  if (!hasNoStore(response.headers.get('cache-control'))) {
    throw new WorkerSmokeError(
      'health',
      'health check returned an unexpected Cache-Control header.',
    );
  }
  const nosniff = response.headers.get('x-content-type-options');
  if (nosniff === null || nosniff.trim().toLowerCase() !== 'nosniff') {
    throw new WorkerSmokeError(
      'health',
      'health check returned an unexpected X-Content-Type-Options header.',
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new WorkerSmokeError('health', 'health check returned invalid JSON.');
  }
  if (!isHealthPayload(payload)) {
    throw new WorkerSmokeError('health', 'health check returned an unexpected payload.');
  }

  return { name: 'health', detail: '200 JSON ok; Cache-Control no-store; nosniff' };
}

async function runHostParsingCheck(
  fetchImpl: typeof fetch,
  target: SmokeTarget,
): Promise<WorkerSmokeCheck> {
  if (isSiteHostUnderRoot(target.hostname, target.rootDomain)) {
    const reservedUrl = `${target.protocol}//${RESERVED_SMOKE_LABEL}.${target.rootDomain}/`;
    const response = await getOrThrow(
      fetchImpl,
      reservedUrl,
      target,
      'host-parsing',
      'reserved host',
    );
    if (response.status !== 404) {
      throw new WorkerSmokeError(
        'host-parsing',
        `reserved host check returned HTTP ${response.status} instead of 404.`,
      );
    }
    return { name: 'host-parsing', detail: 'reserved host rejected with 404' };
  }

  const response = await getOrThrow(
    fetchImpl,
    `${target.origin}/`,
    target,
    'host-parsing',
    'outside-root host',
  );
  if (response.status !== 404) {
    throw new WorkerSmokeError(
      'host-parsing',
      `outside-root host check returned HTTP ${response.status} instead of 404.`,
    );
  }
  return { name: 'host-parsing', detail: 'outside-root host rejected with 404' };
}

/**
 * Runs the health and host-parsing checks against a deployed Worker origin.
 * Throws `WorkerSmokeError` on the first failed check.
 */
export async function runWorkerSmoke(options: RunWorkerSmokeOptions): Promise<WorkerSmokeReport> {
  const target = readTarget(options);
  const fetchImpl = options.fetchImpl ?? fetch;

  const health = await runHealthCheck(fetchImpl, target);
  const hostParsing = await runHostParsingCheck(fetchImpl, target);

  return {
    baseUrl: target.origin,
    rootDomain: target.rootDomain,
    checks: [health, hostParsing],
  };
}
