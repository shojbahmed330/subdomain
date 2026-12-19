import { createCloudflareClient } from '../_shared/cloudflare/client.ts';
import { createCloudflareSiteRouteKv } from '../_shared/cloudflare/kv-store.ts';
import { loadServerEnv, SERVER_ENV_VARIABLES, ServerEnvValidationError } from '../_shared/env.ts';
import { createSupabaseSiteRouteGateway } from './gateway.ts';
import { handleSyncSiteRouteRequest, type SyncSiteRouteDeps } from './handler.ts';

// Supabase Edge Functions run on Deno. Only the two globals used here are
// declared so this file type-checks in the Node/TS toolchain as well.
declare const Deno: {
  readonly env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

function configErrorResponse(): Response {
  return new Response(JSON.stringify({ ok: false, error: 'Server configuration error.' }), {
    status: 500,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function allowedDashboardOrigin(): string | undefined {
  const raw = Deno.env.get('DASHBOARD_URL')?.trim();
  if (raw === undefined || raw.length === 0) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

function buildDeps(): SyncSiteRouteDeps {
  const envSource: Record<string, string | undefined> = {};
  for (const name of SERVER_ENV_VARIABLES) {
    envSource[name] = Deno.env.get(name);
  }
  const cloudflare = loadServerEnv(envSource);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey =
    Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '';

  const gateway = createSupabaseSiteRouteGateway({ supabaseUrl, anonKey });
  const client = createCloudflareClient({
    apiToken: cloudflare.apiToken,
    accountId: cloudflare.accountId,
    zoneId: cloudflare.zoneId,
  });

  return {
    verifyAccessToken: (accessToken) => gateway.verifyAccessToken(accessToken),
    loadSiteForRouteSync: (input) => gateway.loadSiteForRouteSync(input),
    siteRouteKv: createCloudflareSiteRouteKv(client, cloudflare.sitesKvNamespaceId),
    sitesRootDomain: cloudflare.sitesRootDomain,
    allowedOrigin: allowedDashboardOrigin(),
    reportError: ({ stage, errorName }) => {
      console.error(`sync-site-route: ${stage} failed (${errorName})`);
    },
  };
}

let cachedHandler: ((request: Request) => Promise<Response>) | null = null;

function resolveHandler(): ((request: Request) => Promise<Response>) | null {
  if (cachedHandler !== null) return cachedHandler;
  try {
    const deps = buildDeps();
    cachedHandler = (request) => handleSyncSiteRouteRequest(request, deps);
    return cachedHandler;
  } catch (error) {
    if (error instanceof ServerEnvValidationError) {
      // Names only — never values. The response stays static.
      console.error(
        `sync-site-route: invalid server configuration (${error.issues
          .map((issue) => issue.variable)
          .join(', ')})`,
      );
    } else {
      console.error('sync-site-route: server configuration error');
    }
    return null;
  }
}

Deno.serve((request) => {
  const handler = resolveHandler();
  if (handler === null) return configErrorResponse();
  return handler(request);
});
