/**
 * Server-side Cloudflare API client for Supabase Edge Functions and Workers.
 *
 * - Framework-agnostic (no Supabase imports) so it can be reused from Workers.
 * - Never import from `src/` (browser bundle): the credentials are server-side
 *   only and ESLint blocks `src/**` from importing `supabase/functions/**`.
 * - The API token is only sent in the Authorization header. It is never logged
 *   and is redacted from any error message built from a Cloudflare error body.
 */

export const CLOUDFLARE_API_BASE_URL = 'https://api.cloudflare.com/client/v4';
export const DEFAULT_CLOUDFLARE_TIMEOUT_MS = 10_000;

export interface CloudflareErrorDetail {
  readonly code: number;
  readonly message: string;
}

export interface CloudflareResponse<T> {
  readonly success: boolean;
  readonly errors: readonly CloudflareErrorDetail[];
  readonly messages: readonly { readonly code?: number; readonly message?: string }[];
  readonly result: T;
}

export interface CloudflareApiErrorOptions {
  readonly status: number;
  readonly errors?: readonly CloudflareErrorDetail[];
}

/** Thrown when Cloudflare responds with success: false (or an unreadable/invalid envelope). */
export class CloudflareApiError extends Error {
  readonly status: number;
  readonly errors: readonly CloudflareErrorDetail[];
  readonly codes: readonly number[];

  constructor(message: string, options: CloudflareApiErrorOptions) {
    super(message);
    this.name = 'CloudflareApiError';
    this.status = options.status;
    this.errors = Object.freeze([...(options.errors ?? [])]);
    this.codes = Object.freeze(this.errors.map((error) => error.code));
  }
}

/** Thrown for transport failures: timeouts (AbortController) and network errors. */
export class CloudflareRequestError extends Error {
  readonly kind: 'timeout' | 'network';

  constructor(kind: 'timeout' | 'network', message: string) {
    super(message);
    this.name = 'CloudflareRequestError';
    this.kind = kind;
  }
}

export interface CloudflareClientConfig {
  readonly apiToken: string;
  /** Cloudflare account id (stored for account-scoped endpoints in later steps). */
  readonly accountId: string;
  readonly zoneId: string;
  readonly baseUrl?: string;
  /** Request timeout in milliseconds (default 10 seconds). */
  readonly timeoutMs?: number;
  /** Optional fetch implementation override for tests. */
  readonly fetchImpl?: typeof fetch;
}

export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX';

export interface CreateDnsRecordInput {
  readonly type: DnsRecordType;
  readonly name: string;
  readonly content: string;
  readonly ttl?: number;
  readonly proxied?: boolean;
  readonly priority?: number;
  readonly comment?: string;
}

export type UpdateDnsRecordInput = Partial<CreateDnsRecordInput>;

export interface DnsRecord {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly content: string;
  readonly ttl?: number;
  readonly proxied?: boolean;
  readonly priority?: number;
  readonly comment?: string | null;
  readonly zone_id?: string;
  readonly zone_name?: string;
  readonly created_on?: string;
  readonly modified_on?: string;
}

export interface ListDnsRecordsFilter {
  readonly type?: string;
  readonly name?: string;
  readonly content?: string;
  readonly proxied?: boolean;
  readonly page?: number;
  readonly perPage?: number;
  readonly order?: string;
  readonly direction?: 'asc' | 'desc';
}

export interface CloudflareTokenVerification {
  readonly id: string;
  readonly status: string;
  readonly not_before?: string;
  readonly expires_on?: string;
}

export interface CloudflareZone {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly name_servers?: readonly string[];
}

export interface CloudflareDeleteResult {
  readonly id: string;
}

interface RawCloudflareEnvelope {
  readonly success: boolean;
  readonly errors?: unknown;
  readonly result?: unknown;
}

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

interface RequestOptions {
  readonly query?: Readonly<Record<string, string | number | boolean | undefined>>;
  readonly body?: unknown;
}

function isRawCloudflareEnvelope(value: unknown): value is RawCloudflareEnvelope {
  return (
    typeof value === 'object' &&
    value !== null &&
    'success' in value &&
    typeof (value as { readonly success?: unknown }).success === 'boolean'
  );
}

function parseErrorDetails(rawErrors: unknown): CloudflareErrorDetail[] {
  if (!Array.isArray(rawErrors)) return [];
  const items: readonly unknown[] = rawErrors;
  const details: CloudflareErrorDetail[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    if (!('code' in item) || !('message' in item)) continue;
    const code = (item as { readonly code?: unknown }).code;
    const message = (item as { readonly message?: unknown }).message;
    if (typeof code === 'number' && typeof message === 'string') {
      details.push({ code, message });
    }
  }
  return details;
}

export class CloudflareClient {
  readonly accountId: string;
  private readonly apiToken: string;
  private readonly zoneId: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(config: CloudflareClientConfig) {
    this.apiToken = config.apiToken;
    this.accountId = config.accountId;
    this.zoneId = config.zoneId;
    this.baseUrl = (config.baseUrl ?? CLOUDFLARE_API_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? DEFAULT_CLOUDFLARE_TIMEOUT_MS;
    this.fetchImpl = config.fetchImpl;
  }

  private redactToken(text: string): string {
    if (this.apiToken.length === 0) return text;
    return text.split(this.apiToken).join('[redacted]');
  }

  private async request<T>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (options.query !== undefined) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);
    const fetchImplementation: typeof fetch =
      this.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

    let response: Response;
    try {
      const init: RequestInit = {
        method,
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        signal: controller.signal,
      };
      if (options.body !== undefined) {
        init.body = JSON.stringify(options.body);
      }
      response = await fetchImplementation(url.toString(), init);
    } catch (error) {
      if (controller.signal.aborted) {
        throw new CloudflareRequestError(
          'timeout',
          `Cloudflare API request timed out after ${this.timeoutMs}ms`,
        );
      }
      const name = error instanceof Error ? error.name : '';
      if (name === 'AbortError' || name === 'TimeoutError') {
        throw new CloudflareRequestError(
          'timeout',
          `Cloudflare API request timed out after ${this.timeoutMs}ms`,
        );
      }
      throw new CloudflareRequestError(
        'network',
        'Unable to reach the Cloudflare API. Please try again.',
      );
    } finally {
      clearTimeout(timeoutId);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }

    if (!isRawCloudflareEnvelope(payload)) {
      throw new CloudflareApiError(
        `Cloudflare API returned an unexpected response (HTTP ${response.status})`,
        { status: response.status },
      );
    }

    if (!payload.success || !response.ok) {
      const errors = parseErrorDetails(payload.errors).map((error) => ({
        code: error.code,
        message: this.redactToken(error.message),
      }));
      const detail =
        errors.length > 0
          ? errors.map((error) => `${error.code}: ${error.message}`).join('; ')
          : `HTTP ${response.status}`;
      throw new CloudflareApiError(`Cloudflare API error (${response.status}): ${detail}`, {
        status: response.status,
        errors,
      });
    }

    return payload.result as T;
  }

  /** GET /user/tokens/verify — returns the API token status. */
  async verifyToken(): Promise<CloudflareTokenVerification> {
    return this.request<CloudflareTokenVerification>('GET', '/user/tokens/verify');
  }

  /** GET /zones/{zone_id} — returns zone information. */
  async getZone(): Promise<CloudflareZone> {
    return this.request<CloudflareZone>('GET', `/zones/${encodeURIComponent(this.zoneId)}`);
  }

  /** GET /zones/{zone_id}/dns_records */
  async listDnsRecords(filter: ListDnsRecordsFilter = {}): Promise<DnsRecord[]> {
    return this.request<DnsRecord[]>(
      'GET',
      `/zones/${encodeURIComponent(this.zoneId)}/dns_records`,
      {
        query: {
          type: filter.type,
          name: filter.name,
          content: filter.content,
          proxied: filter.proxied,
          page: filter.page,
          per_page: filter.perPage,
          order: filter.order,
          direction: filter.direction,
        },
      },
    );
  }

  /** POST /zones/{zone_id}/dns_records */
  async createDnsRecord(record: CreateDnsRecordInput): Promise<DnsRecord> {
    return this.request<DnsRecord>(
      'POST',
      `/zones/${encodeURIComponent(this.zoneId)}/dns_records`,
      { body: record },
    );
  }

  /** PATCH /zones/{zone_id}/dns_records/{record_id} */
  async updateDnsRecord(recordId: string, record: UpdateDnsRecordInput): Promise<DnsRecord> {
    return this.request<DnsRecord>(
      'PATCH',
      `/zones/${encodeURIComponent(this.zoneId)}/dns_records/${encodeURIComponent(recordId)}`,
      { body: record },
    );
  }

  /** DELETE /zones/{zone_id}/dns_records/{record_id} */
  async deleteDnsRecord(recordId: string): Promise<CloudflareDeleteResult> {
    return this.request<CloudflareDeleteResult>(
      'DELETE',
      `/zones/${encodeURIComponent(this.zoneId)}/dns_records/${encodeURIComponent(recordId)}`,
    );
  }
}

/** Factory for the server-side Cloudflare client. */
export function createCloudflareClient(config: CloudflareClientConfig): CloudflareClient {
  return new CloudflareClient(config);
}
