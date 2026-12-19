import { z } from 'zod';

/**
 * Server-side environment validation for Supabase Edge Functions and Workers.
 *
 * SECURITY
 * - Reads `process.env` (Edge Function runtime), never `import.meta.env`.
 * - Cloudflare credentials are server-side only: they must never use a `VITE_`
 *   prefix, never reach the browser bundle, and must never be committed.
 * - This module lives under `supabase/functions/_shared/`, which client code in
 *   `src/` is forbidden to import (ESLint `no-restricted-imports` boundary).
 * - Error messages name the failing variables and rules but never echo values.
 */

export const SERVER_ENV_VARIABLES = [
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_ZONE_ID',
  'CLOUDFLARE_SITES_ROOT_DOMAIN',
  'CLOUDFLARE_SITES_KV_NAMESPACE_ID',
] as const;

export type ServerEnvVariable = (typeof SERVER_ENV_VARIABLES)[number];

/** At least two labels, lower-case, no leading/trailing hyphen, no dot at either end. */
const BARE_HOSTNAME = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

const apiTokenSchema = z
  .string({ error: 'is required' })
  .min(1, 'is required')
  .refine((value) => !/\s/.test(value), 'must not contain whitespace')
  .refine((value) => !/^Bearer\s/i.test(value), "must not start with 'Bearer '");

const cloudflareIdSchema = z
  .string({ error: 'is required' })
  .trim()
  .min(1, 'is required')
  .refine((value) => !/\s/.test(value), 'must not contain whitespace');

const sitesRootDomainSchema = z
  .string({ error: 'is required' })
  .trim()
  .toLowerCase()
  .regex(
    BARE_HOSTNAME,
    'must be a bare hostname such as "livocal.tech" (no protocol, port, path or trailing dot)',
  );

export const serverEnvSchema = z.object({
  CLOUDFLARE_API_TOKEN: apiTokenSchema,
  CLOUDFLARE_ACCOUNT_ID: cloudflareIdSchema,
  CLOUDFLARE_ZONE_ID: cloudflareIdSchema,
  CLOUDFLARE_SITES_ROOT_DOMAIN: sitesRootDomainSchema,
  CLOUDFLARE_SITES_KV_NAMESPACE_ID: cloudflareIdSchema,
});

export interface ServerEnvIssue {
  readonly variable: string;
  readonly message: string;
}

/** Frozen, typed server-side configuration consumed by the Cloudflare client. */
export interface CloudflareServerConfig {
  readonly apiToken: string;
  /** Cloudflare account id (normally a 32-character hex string). */
  readonly accountId: string;
  /** Cloudflare zone id for the customer-sites root domain (normally 32-character hex). */
  readonly zoneId: string;
  readonly sitesRootDomain: string;
  /** KV namespace bound to the Router Worker as `SITES` (identifier, not a secret). */
  readonly sitesKvNamespaceId: string;
}

export type ServerEnvResult =
  | { readonly ok: true; readonly config: CloudflareServerConfig }
  | { readonly ok: false; readonly issues: readonly ServerEnvIssue[] };

export class ServerEnvValidationError extends Error {
  readonly issues: readonly ServerEnvIssue[];

  constructor(issues: readonly ServerEnvIssue[]) {
    const summary = issues.map((issue) => `${issue.variable} (${issue.message})`).join('; ');
    super(`Invalid server environment configuration: ${summary}. Values are never included.`);
    this.name = 'ServerEnvValidationError';
    this.issues = Object.freeze([...issues]);
  }
}

function toIssues(error: z.ZodError): ServerEnvIssue[] {
  const issues: ServerEnvIssue[] = [];
  const seen = new Set<string>();

  for (const issue of error.issues) {
    const variable = typeof issue.path[0] === 'string' ? issue.path[0] : 'environment';
    if (seen.has(variable)) continue;
    seen.add(variable);

    issues.push({
      variable,
      message:
        issue.code === 'invalid_type'
          ? 'is required and must be a non-empty string'
          : issue.message,
    });
  }

  return issues;
}

/** Validates a raw env record; returns a frozen config or a list of named issues. */
export function readServerEnv(
  source: Readonly<Record<string, string | undefined>>,
): ServerEnvResult {
  const candidate: Record<string, string | undefined> = {};
  for (const name of SERVER_ENV_VARIABLES) {
    candidate[name] = source[name];
  }

  const parsed = serverEnvSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, issues: toIssues(parsed.error) };
  }

  const config: CloudflareServerConfig = Object.freeze({
    apiToken: parsed.data.CLOUDFLARE_API_TOKEN,
    accountId: parsed.data.CLOUDFLARE_ACCOUNT_ID,
    zoneId: parsed.data.CLOUDFLARE_ZONE_ID,
    sitesRootDomain: parsed.data.CLOUDFLARE_SITES_ROOT_DOMAIN,
    sitesKvNamespaceId: parsed.data.CLOUDFLARE_SITES_KV_NAMESPACE_ID,
  });

  return { ok: true, config };
}

/**
 * Loads and validates the server-side environment (defaults to `process.env`).
 * Throws `ServerEnvValidationError` naming each failing variable (never values).
 */
export function loadServerEnv(
  source: Readonly<Record<string, string | undefined>> = process.env,
): CloudflareServerConfig {
  const result = readServerEnv(source);
  if (!result.ok) {
    throw new ServerEnvValidationError(result.issues);
  }
  return result.config;
}
