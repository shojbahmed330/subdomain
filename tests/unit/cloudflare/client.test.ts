import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
  CLOUDFLARE_API_BASE_URL,
  CloudflareApiError,
  CloudflareRequestError,
  createCloudflareClient,
  type CloudflareResponse,
  type CreateDnsRecordInput,
  type DnsRecord,
} from '../../../supabase/functions/_shared/cloudflare/client';

const API_TOKEN = 'cf-test-token-never-log-me-123';
const ACCOUNT_ID = 'a'.repeat(32);
const ZONE_ID = 'b'.repeat(32);

function createClient(overrides: { readonly timeoutMs?: number } = {}) {
  return createCloudflareClient({
    apiToken: API_TOKEN,
    accountId: ACCOUNT_ID,
    zoneId: ZONE_ID,
    ...(overrides.timeoutMs !== undefined ? { timeoutMs: overrides.timeoutMs } : {}),
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

function textResponse(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(body),
    json: () => Promise.reject(new SyntaxError('Unexpected token')),
  } as unknown as Response;
}

function successEnvelope<T>(result: T, status = 200): Response {
  const envelope: CloudflareResponse<T> = {
    success: true,
    errors: [],
    messages: [],
    result,
  };
  return jsonResponse(envelope, status);
}

function fetchMock(): Mock<typeof fetch> {
  const mock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', mock);
  return mock;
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

function bodyText(init: RequestInit): string | undefined {
  return typeof init.body === 'string' ? init.body : undefined;
}

const DNS_RECORD: DnsRecord = {
  id: 'rec-1',
  type: 'AAAA',
  name: '*',
  content: '100::',
  proxied: true,
  ttl: 1,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CloudflareClient', () => {
  it('verifyToken sends GET /user/tokens/verify with the Authorization header and parses the envelope', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(successEnvelope({ id: 'token-1', status: 'active' }));

    const result = await createClient().verifyToken();

    expect(result).toEqual({ id: 'token-1', status: 'active' });
    const { url, init } = callAt(mock);
    expect(url).toBe(`${CLOUDFLARE_API_BASE_URL}/user/tokens/verify`);
    expect(init.method).toBe('GET');
    expect(header(init, 'Authorization')).toBe(`Bearer ${API_TOKEN}`);
    expect(header(init, 'Content-Type')).toBe('application/json');
    expect(init.body).toBeUndefined();
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('getZone requests /zones/{zone_id}', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(
      successEnvelope({ id: ZONE_ID, name: 'livocal.tech', status: 'active' }),
    );

    const zone = await createClient().getZone();

    expect(zone).toEqual({ id: ZONE_ID, name: 'livocal.tech', status: 'active' });
    const { url, init } = callAt(mock);
    expect(url).toBe(`${CLOUDFLARE_API_BASE_URL}/zones/${ZONE_ID}`);
    expect(init.method).toBe('GET');
    expect(header(init, 'Authorization')).toBe(`Bearer ${API_TOKEN}`);
  });

  it('listDnsRecords sends filter parameters as query string', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(successEnvelope([DNS_RECORD]));

    const records = await createClient().listDnsRecords({
      type: 'AAAA',
      name: 'app.livocal.tech',
      perPage: 50,
      proxied: true,
    });

    expect(records).toEqual([DNS_RECORD]);
    const { url, init } = callAt(mock);
    const parsed = new URL(url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(
      `${CLOUDFLARE_API_BASE_URL}/zones/${ZONE_ID}/dns_records`,
    );
    expect(parsed.searchParams.get('type')).toBe('AAAA');
    expect(parsed.searchParams.get('name')).toBe('app.livocal.tech');
    expect(parsed.searchParams.get('per_page')).toBe('50');
    expect(parsed.searchParams.get('proxied')).toBe('true');
    expect(init.method).toBe('GET');
  });

  it('createDnsRecord sends POST with JSON body and headers', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(successEnvelope(DNS_RECORD));

    const input: CreateDnsRecordInput = {
      type: 'AAAA',
      name: '*',
      content: '100::',
      proxied: true,
      ttl: 1,
    };
    const record = await createClient().createDnsRecord(input);

    expect(record).toEqual(DNS_RECORD);
    const { url, init } = callAt(mock);
    expect(url).toBe(`${CLOUDFLARE_API_BASE_URL}/zones/${ZONE_ID}/dns_records`);
    expect(init.method).toBe('POST');
    expect(header(init, 'Authorization')).toBe(`Bearer ${API_TOKEN}`);
    expect(header(init, 'Content-Type')).toBe('application/json');
    expect(JSON.parse(bodyText(init) ?? '')).toEqual(input);
    expect(bodyText(init) ?? '').not.toContain(API_TOKEN);
  });

  it('updateDnsRecord sends PATCH to the record id and deleteDnsRecord sends DELETE', async () => {
    const mock = fetchMock();
    mock.mockResolvedValueOnce(
      successEnvelope({ ...DNS_RECORD, content: '192.0.2.10', proxied: false }),
    );
    const updated = await createClient().updateDnsRecord('rec-1', {
      content: '192.0.2.10',
      proxied: false,
    });
    expect(updated.content).toBe('192.0.2.10');

    const patch = callAt(mock, 0);
    expect(patch.url).toBe(`${CLOUDFLARE_API_BASE_URL}/zones/${ZONE_ID}/dns_records/rec-1`);
    expect(patch.init.method).toBe('PATCH');
    expect(JSON.parse(bodyText(patch.init) ?? '')).toEqual({
      content: '192.0.2.10',
      proxied: false,
    });

    mock.mockResolvedValueOnce(successEnvelope({ id: 'rec-1' }));
    const deleted = await createClient().deleteDnsRecord('rec-1');
    expect(deleted).toEqual({ id: 'rec-1' });
    const del = callAt(mock, 1);
    expect(del.url).toBe(`${CLOUDFLARE_API_BASE_URL}/zones/${ZONE_ID}/dns_records/rec-1`);
    expect(del.init.method).toBe('DELETE');
    expect(del.init.body).toBeUndefined();
  });

  it('throws CloudflareApiError with codes and messages for an error envelope, without the token', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(
      jsonResponse(
        {
          success: false,
          errors: [
            { code: 1000, message: 'Invalid API Token' },
            { code: 9109, message: 'Unauthorized to access requested resource' },
          ],
          messages: [],
          result: null,
        },
        403,
      ),
    );

    let caught: unknown;
    try {
      await createClient().verifyToken();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CloudflareApiError);
    const apiError = caught as CloudflareApiError;
    expect(apiError.name).toBe('CloudflareApiError');
    expect(apiError.status).toBe(403);
    expect(apiError.codes).toEqual([1000, 9109]);
    expect(apiError.errors).toEqual([
      { code: 1000, message: 'Invalid API Token' },
      { code: 9109, message: 'Unauthorized to access requested resource' },
    ]);
    expect(apiError.message).toContain('1000: Invalid API Token');
    expect(apiError.message).toContain('9109: Unauthorized to access requested resource');
    expect(apiError.message).not.toContain(API_TOKEN);
    expect(apiError.stack ?? '').not.toContain(API_TOKEN);
  });

  it('redacts the API token even if a Cloudflare error message echoes it', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(
      jsonResponse(
        {
          success: false,
          errors: [{ code: 1000, message: `Rejected token ${API_TOKEN}` }],
          messages: [],
          result: null,
        },
        401,
      ),
    );

    let caught: unknown;
    try {
      await createClient().verifyToken();
    } catch (error) {
      caught = error;
    }

    const apiError = caught as CloudflareApiError;
    expect(apiError.message).toContain('[redacted]');
    expect(apiError.message).not.toContain(API_TOKEN);
    expect(apiError.errors[0]?.message).not.toContain(API_TOKEN);
    expect(apiError.stack ?? '').not.toContain(API_TOKEN);
  });

  it('throws a typed timeout error and aborts the request via AbortController', async () => {
    const mock = fetchMock();
    mock.mockImplementation(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );

    let caught: unknown;
    try {
      await createClient({ timeoutMs: 25 }).verifyToken();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CloudflareRequestError);
    const requestError = caught as CloudflareRequestError;
    expect(requestError.name).toBe('CloudflareRequestError');
    expect(requestError.kind).toBe('timeout');
    expect(requestError.message).toContain('timed out after 25ms');
    expect(requestError.message).not.toContain(API_TOKEN);
    expect(requestError.stack ?? '').not.toContain(API_TOKEN);

    const { init } = callAt(mock);
    expect(init.signal?.aborted).toBe(true);
  });

  it('throws a typed network error when fetch fails', async () => {
    const mock = fetchMock();
    mock.mockRejectedValue(new TypeError('fetch failed'));

    let caught: unknown;
    try {
      await createClient().verifyToken();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CloudflareRequestError);
    const requestError = caught as CloudflareRequestError;
    expect(requestError.kind).toBe('network');
    expect(requestError.message).toBe('Unable to reach the Cloudflare API. Please try again.');
    expect(requestError.message).not.toContain(API_TOKEN);
    expect(requestError.stack ?? '').not.toContain(API_TOKEN);
  });

  it('throws CloudflareApiError for an unreadable or non-envelope response', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue({
      ok: false,
      status: 502,
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    } as unknown as Response);

    await expect(createClient().verifyToken()).rejects.toMatchObject({
      name: 'CloudflareApiError',
      status: 502,
      codes: [],
    });
  });

  it('putKvValue writes a raw text value to the account-scoped KV values endpoint', async () => {
    const namespaceId = 'c'.repeat(32);
    const key = 'site:myshop.livocal.tech';
    const value = JSON.stringify({ status: 'active', hostname: 'myshop.livocal.tech' });
    const mock = fetchMock();
    mock.mockResolvedValue(successEnvelope({ id: 'kv-value-1' }));

    await createClient().putKvValue(namespaceId, key, value);

    const { url, init } = callAt(mock);
    expect(url).toBe(
      `${CLOUDFLARE_API_BASE_URL}/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`,
    );
    expect(init.method).toBe('PUT');
    expect(header(init, 'Authorization')).toBe(`Bearer ${API_TOKEN}`);
    expect(header(init, 'Content-Type')).toBe('text/plain; charset=utf-8');
    expect(init.body).toBe(value);
    expect(value).not.toContain(API_TOKEN);
  });

  it('deleteKvValue sends DELETE to the KV value endpoint and accepts a null result', async () => {
    const namespaceId = 'c'.repeat(32);
    const key = 'site:myshop.livocal.tech';
    const mock = fetchMock();
    mock.mockResolvedValue(successEnvelope(null));

    await createClient().deleteKvValue(namespaceId, key);

    const { url, init } = callAt(mock);
    expect(url).toBe(
      `${CLOUDFLARE_API_BASE_URL}/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`,
    );
    expect(init.method).toBe('DELETE');
    expect(header(init, 'Authorization')).toBe(`Bearer ${API_TOKEN}`);
    expect(init.body).toBeUndefined();
  });

  it('rejects empty KV namespace ids or keys before making a request', async () => {
    const mock = fetchMock();
    const client = createClient();

    await expect(client.putKvValue('   ', 'key', 'value')).rejects.toThrow(TypeError);
    await expect(client.putKvValue('ns-id', '', 'value')).rejects.toThrow(TypeError);
    await expect(client.deleteKvValue('ns id', 'key')).rejects.toThrow(TypeError);
    await expect(client.deleteKvValue('ns-id', '')).rejects.toThrow(TypeError);
    expect(mock).not.toHaveBeenCalled();
  });

  it('maps a Cloudflare error on a KV write and still redacts the token', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(
      jsonResponse(
        {
          success: false,
          errors: [{ code: 10000, message: `Authentication error for ${API_TOKEN}` }],
          messages: [],
          result: null,
        },
        403,
      ),
    );

    let caught: unknown;
    try {
      await createClient().putKvValue('c'.repeat(32), 'site:myshop.livocal.tech', '{}');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CloudflareApiError);
    const apiError = caught as CloudflareApiError;
    expect(apiError.status).toBe(403);
    expect(apiError.codes).toEqual([10000]);
    expect(apiError.message).toContain('[redacted]');
    expect(apiError.message).not.toContain(API_TOKEN);
  });

  it('listKvKeys follows result_info.cursor pages and returns names only', async () => {
    const namespaceId = 'c'.repeat(32);
    const mock = fetchMock();
    mock.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        errors: [],
        messages: [],
        result: [{ name: 'site:a.livocal.tech' }, { name: 'site:b.livocal.tech' }],
        result_info: { count: 2, cursor: 'next-page' },
      }),
    );
    mock.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        errors: [],
        messages: [],
        result: [{ name: 'site:c.livocal.tech' }],
        result_info: { count: 1 },
      }),
    );

    await expect(
      createClient().listKvKeys(namespaceId, { prefix: 'site:', limit: 100 }),
    ).resolves.toEqual(['site:a.livocal.tech', 'site:b.livocal.tech', 'site:c.livocal.tech']);
    expect(mock).toHaveBeenCalledTimes(2);

    const first = new URL(callAt(mock, 0).url);
    expect(`${first.origin}${first.pathname}`).toBe(
      `${CLOUDFLARE_API_BASE_URL}/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${namespaceId}/keys`,
    );
    expect(first.searchParams.get('prefix')).toBe('site:');
    expect(first.searchParams.get('limit')).toBe('100');
    expect(first.searchParams.get('cursor')).toBeNull();
    expect(header(callAt(mock, 0).init, 'Authorization')).toBe(`Bearer ${API_TOKEN}`);
    expect(header(callAt(mock, 0).init, 'Accept')).toBe('application/json');
    expect(callAt(mock, 0).init.method).toBe('GET');

    const second = new URL(callAt(mock, 1).url);
    expect(second.searchParams.get('cursor')).toBe('next-page');
  });

  it('rejects invalid KV list limits before making a request', async () => {
    const mock = fetchMock();
    const client = createClient();

    await expect(client.listKvKeys('ns-id', { limit: 0 })).rejects.toThrow(TypeError);
    await expect(client.listKvKeys('ns-id', { limit: 9 })).rejects.toThrow(TypeError);
    await expect(client.listKvKeys('ns-id', { limit: 1001 })).rejects.toThrow(TypeError);
    await expect(client.listKvKeys('ns-id', { limit: 10.5 })).rejects.toThrow(TypeError);
    await expect(client.listKvKeys('  ', {})).rejects.toThrow(TypeError);
    expect(mock).not.toHaveBeenCalled();
  });

  it('rejects malformed KV key listings and repeated cursors, and redacts errors', async () => {
    const namespaceId = 'c'.repeat(32);
    const mock = fetchMock();
    mock.mockResolvedValueOnce(
      jsonResponse({ success: true, errors: [], messages: [], result: { name: 'not-an-array' } }),
    );
    await expect(createClient().listKvKeys(namespaceId)).rejects.toMatchObject({
      name: 'CloudflareApiError',
      status: 200,
    });

    mock.mockResolvedValueOnce(
      jsonResponse({ success: true, errors: [], messages: [], result: [{ name: '' }] }),
    );
    await expect(createClient().listKvKeys(namespaceId)).rejects.toMatchObject({
      name: 'CloudflareApiError',
    });

    mock.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        errors: [],
        messages: [],
        result: [{ name: 'site:a.livocal.tech' }],
        result_info: { cursor: 'same-cursor' },
      }),
    );
    mock.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        errors: [],
        messages: [],
        result: [{ name: 'site:b.livocal.tech' }],
        result_info: { cursor: 'same-cursor' },
      }),
    );
    await expect(createClient().listKvKeys(namespaceId)).rejects.toThrow(/repeated KV cursor/);

    mock.mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errors: [{ code: 10000, message: `list failed for ${API_TOKEN}` }],
          messages: [],
          result: null,
        },
        403,
      ),
    );
    await expect(createClient().listKvKeys(namespaceId)).rejects.toThrow(/\[redacted\]/);
  });

  it('getKvValue returns raw value text for an existing key', async () => {
    const namespaceId = 'c'.repeat(32);
    const key = 'site:myshop.livocal.tech';
    const value = JSON.stringify({ status: 'active', hostname: 'myshop.livocal.tech' });
    const mock = fetchMock();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    mock.mockResolvedValue(textResponse(value));

    const result = await createClient().getKvValue(namespaceId, key);

    expect(result).toBe(value);
    const { url, init } = callAt(mock);
    expect(url).toBe(
      `${CLOUDFLARE_API_BASE_URL}/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`,
    );
    expect(init.method).toBe('GET');
    expect(header(init, 'Authorization')).toBe(`Bearer ${API_TOKEN}`);
    expect(header(init, 'Accept')).toBe('text/plain');
    expect(url).not.toContain(API_TOKEN);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('getKvValue returns an empty string for an existing empty value', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(textResponse(''));

    await expect(
      createClient().getKvValue('c'.repeat(32), 'site:empty.livocal.tech'),
    ).resolves.toBe('');
  });

  it('getKvValue returns null for a missing key (HTTP 404)', async () => {
    const namespaceId = 'c'.repeat(32);
    const key = 'site:missing.livocal.tech';
    const mock = fetchMock();
    mock.mockResolvedValue(textResponse('', 404));

    await expect(createClient().getKvValue(namespaceId, key)).resolves.toBeNull();
    const { url, init } = callAt(mock);
    expect(url).toBe(
      `${CLOUDFLARE_API_BASE_URL}/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`,
    );
    expect(init.method).toBe('GET');
    expect(header(init, 'Authorization')).toBe(`Bearer ${API_TOKEN}`);
  });

  it('getKvValue throws CloudflareApiError with the token redacted on API error', async () => {
    const mock = fetchMock();
    mock.mockResolvedValue(
      jsonResponse(
        {
          success: false,
          errors: [{ code: 10009, message: `Missing key for ${API_TOKEN}` }],
          messages: [],
          result: null,
        },
        403,
      ),
    );

    let caught: unknown;
    try {
      await createClient().getKvValue('c'.repeat(32), 'site:myshop.livocal.tech');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CloudflareApiError);
    const apiError = caught as CloudflareApiError;
    expect(apiError.status).toBe(403);
    expect(apiError.codes).toEqual([10009]);
    expect(apiError.message).toContain('[redacted]');
    expect(apiError.message).not.toContain(API_TOKEN);
    expect(apiError.errors[0]?.message).not.toContain(API_TOKEN);
    expect(apiError.stack ?? '').not.toContain(API_TOKEN);
  });

  it('getKvValue throws CloudflareApiError for an unreadable non-2xx response', async () => {
    const mock = fetchMock();
    const bodyMarker = 'unreadable-error-body-marker';
    mock.mockResolvedValue({
      ok: false,
      status: 502,
      text: () => Promise.resolve(''),
      json: () => Promise.reject(new SyntaxError(bodyMarker)),
    } as unknown as Response);

    let caught: unknown;
    try {
      await createClient().getKvValue('c'.repeat(32), 'site:myshop.livocal.tech');
    } catch (error) {
      caught = error;
    }

    expect(caught).toMatchObject({
      name: 'CloudflareApiError',
      status: 502,
      codes: [],
      message: 'Cloudflare API returned an unexpected response (HTTP 502)',
    });
    expect((caught as Error).message).not.toContain(bodyMarker);
    expect((caught as Error).message).not.toContain(API_TOKEN);
  });

  it('getKvValue aborts a stalled body read as a timeout error', async () => {
    const mock = fetchMock();
    mock.mockImplementationOnce((_input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          new Promise<string>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('aborted while reading', 'AbortError'));
            });
          }),
      } as unknown as Response),
    );

    let caught: unknown;
    try {
      await createClient({ timeoutMs: 25 }).getKvValue('c'.repeat(32), 'site:myshop.livocal.tech');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CloudflareRequestError);
    const timeoutError = caught as CloudflareRequestError;
    expect(timeoutError.kind).toBe('timeout');
    expect(timeoutError.message).toContain('timed out after 25ms');
    expect(timeoutError.message).not.toContain(API_TOKEN);
    expect(callAt(mock, 0).init.signal?.aborted).toBe(true);
  });

  it('getKvValue rejects an empty key and a whitespace namespace id', async () => {
    const mock = fetchMock();
    const client = createClient();

    await expect(client.getKvValue('   ', 'site:myshop.livocal.tech')).rejects.toThrow(TypeError);
    await expect(client.getKvValue('ns-id', '')).rejects.toThrow(TypeError);
    expect(mock).not.toHaveBeenCalled();
  });

  it('getKvValue maps timeout and network failures to CloudflareRequestError', async () => {
    const mock = fetchMock();
    mock.mockImplementationOnce(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );

    let caughtTimeout: unknown;
    try {
      await createClient({ timeoutMs: 25 }).getKvValue('c'.repeat(32), 'site:myshop.livocal.tech');
    } catch (error) {
      caughtTimeout = error;
    }

    expect(caughtTimeout).toBeInstanceOf(CloudflareRequestError);
    const timeoutError = caughtTimeout as CloudflareRequestError;
    expect(timeoutError.kind).toBe('timeout');
    expect(timeoutError.message).toContain('timed out after 25ms');
    expect(timeoutError.message).not.toContain(API_TOKEN);
    expect(timeoutError.stack ?? '').not.toContain(API_TOKEN);
    expect(callAt(mock, 0).init.signal?.aborted).toBe(true);

    mock.mockRejectedValueOnce(new TypeError('fetch failed'));
    let caughtNetwork: unknown;
    try {
      await createClient().getKvValue('c'.repeat(32), 'site:myshop.livocal.tech');
    } catch (error) {
      caughtNetwork = error;
    }

    expect(caughtNetwork).toBeInstanceOf(CloudflareRequestError);
    const networkError = caughtNetwork as CloudflareRequestError;
    expect(networkError.kind).toBe('network');
    expect(networkError.message).toBe('Unable to reach the Cloudflare API. Please try again.');
    expect(networkError.message).not.toContain(API_TOKEN);
    expect(networkError.stack ?? '').not.toContain(API_TOKEN);
  });
});
