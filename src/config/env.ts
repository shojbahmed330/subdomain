import { z } from 'zod';

/**
 * The single validated boundary between `import.meta.env` and the application.
 *
 * Security note: every `VITE_*` value is compiled into the public browser
 * bundle. Never put a secret here. Invalid configuration is never thrown at
 * module load: the entry point renders a readable error screen instead of
 * crashing to a blank page.
 */

export const APP_ENVIRONMENTS = ['development', 'staging', 'production'] as const;

export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

export const ENV_VARIABLES = [
  'VITE_APP_ENV',
  'VITE_SITES_ROOT_DOMAIN',
  'VITE_DASHBOARD_URL',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
] as const;

export type EnvVariable = (typeof ENV_VARIABLES)[number];

/** At least two labels, lower-case, no leading/trailing hyphen, no dot at either end. */
const BARE_HOSTNAME = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/**
 * Reads the `role` claim from a JWT without verifying it. We only need this to
 * refuse a service_role key that was pasted into a public variable by mistake;
 * it is not an authorization check (RLS is).
 */
function readJwtRole(token: string): string | null {
  const parts = token.split('.');
  const payload = parts[1];
  if (parts.length !== 3 || payload === undefined || !BASE64URL.test(payload)) {
    return null;
  }

  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');

  try {
    const decoded: unknown = JSON.parse(globalThis.atob(padded));
    if (typeof decoded === 'object' && decoded !== null && 'role' in decoded) {
      const role = (decoded as { role?: unknown }).role;
      return typeof role === 'string' ? role : null;
    }
  } catch {
    return null;
  }

  return null;
}

export const SUPABASE_KEY_ERROR =
  'must be the public anon/publishable key, never a secret or service_role key';

export const envSchema = z
  .object({
    VITE_APP_ENV: z.enum(APP_ENVIRONMENTS, {
      error: `must be one of: ${APP_ENVIRONMENTS.join(', ')}`,
    }),
    VITE_SITES_ROOT_DOMAIN: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        BARE_HOSTNAME,
        'must be a bare hostname such as "sites.example.com" (no protocol, port, path or trailing dot)',
      ),
    VITE_DASHBOARD_URL: z.url({
      protocol: /^https?$/,
      error: 'must be an absolute http(s) URL',
    }),
    VITE_SUPABASE_URL: z.url({
      protocol: /^https?$/,
      error: 'must be an absolute http(s) URL',
    }),
    VITE_SUPABASE_ANON_KEY: z
      .string()
      .trim()
      .min(1, 'is required')
      // New-format secret keys are recognisable by prefix.
      .refine((key) => !key.startsWith('sb_secret_'), { message: SUPABASE_KEY_ERROR })
      // Legacy JWTs carry their role in the payload.
      .refine((key) => readJwtRole(key) !== 'service_role', { message: SUPABASE_KEY_ERROR }),
  })
  .superRefine((value, ctx) => {
    if (value.VITE_APP_ENV !== 'production') return;

    if (!value.VITE_DASHBOARD_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['VITE_DASHBOARD_URL'],
        message: 'must use https because VITE_APP_ENV is "production"',
      });
    }

    if (!value.VITE_SUPABASE_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['VITE_SUPABASE_URL'],
        message: 'must use https because VITE_APP_ENV is "production"',
      });
    }
  });

export interface AppConfig {
  readonly environment: AppEnvironment;
  /** Bare root hostname that customer sites are published under. */
  readonly sitesRootDomain: string;
  /** Canonical origin of this dashboard (may differ from the customer-site domain). */
  readonly dashboardUrl: string;
  /** Control-plane Supabase project URL (public). */
  readonly supabaseUrl: string;
  /** Public anon/publishable key. RLS, not this key, protects the data. */
  readonly supabaseAnonKey: string;
}

export interface EnvIssue {
  readonly variable: string;
  readonly message: string;
}

export type EnvResult =
  | { readonly ok: true; readonly config: AppConfig }
  | { readonly ok: false; readonly issues: readonly EnvIssue[] };

/** Messages never echo the offending value: an error screen must not leak input. */
function toIssues(error: z.ZodError): EnvIssue[] {
  const issues: EnvIssue[] = [];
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

/**
 * Validates a raw environment record. Only known `VITE_*` keys are read, so an
 * unrelated variable can never end up inside the frozen config object.
 */
export function readEnv(source: Readonly<Record<string, unknown>>): EnvResult {
  const candidate: Record<string, unknown> = {};
  for (const name of ENV_VARIABLES) {
    candidate[name] = source[name];
  }

  const parsed = envSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, issues: toIssues(parsed.error) };
  }

  const config: AppConfig = Object.freeze({
    environment: parsed.data.VITE_APP_ENV,
    sitesRootDomain: parsed.data.VITE_SITES_ROOT_DOMAIN,
    dashboardUrl: parsed.data.VITE_DASHBOARD_URL,
    supabaseUrl: parsed.data.VITE_SUPABASE_URL,
    supabaseAnonKey: parsed.data.VITE_SUPABASE_ANON_KEY,
  });

  return { ok: true, config };
}

export const envResult: EnvResult = readEnv(import.meta.env);
