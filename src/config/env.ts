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
] as const;

export type EnvVariable = (typeof ENV_VARIABLES)[number];

/** At least two labels, lower-case, no leading/trailing hyphen, no dot at either end. */
const BARE_HOSTNAME = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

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
  })
  .superRefine((value, ctx) => {
    if (value.VITE_APP_ENV === 'production' && !value.VITE_DASHBOARD_URL.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['VITE_DASHBOARD_URL'],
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
  });

  return { ok: true, config };
}

export const envResult: EnvResult = readEnv(import.meta.env);
