#!/usr/bin/env node
/**
 * Operator-only KV rebuild/repair for the `SITES` namespace.
 *
 * Postgres is the source of truth: this script loads every site and subdomain
 * (server-side, with the service-role key), lists existing `site:` keys in KV
 * and computes a deterministic plan:
 *   + write every route for a published site with an active subdomain
 *   - delete every other `site:` key (orphans, reserved/disabled, stale)
 *
 * Dry-run by default: it only reads. `--apply` writes the plan, which is
 * idempotent and safe to re-run after a partial failure. Keys outside the
 * `site:` prefix are never touched and no DNS API is called.
 *
 * Required server-side environment (never printed):
 *   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_ZONE_ID,
 *   CLOUDFLARE_SITES_ROOT_DOMAIN, CLOUDFLARE_SITES_KV_NAMESPACE_ID,
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * Local usage (loads .env.local automatically through the pnpm script):
 *   pnpm rebuild:kv            # dry-run
 *   pnpm rebuild:kv:apply      # explicit approval gate to write KV
 */
import { createCloudflareClient } from '../supabase/functions/_shared/cloudflare/client.ts';
import { createCloudflareSiteRouteKv } from '../supabase/functions/_shared/cloudflare/kv-store.ts';
import { SITE_ROUTE_KEY_PREFIX } from '../supabase/functions/_shared/cloudflare/site-route.ts';
import { runSiteRouteRebuild } from '../supabase/functions/_shared/cloudflare/site-route-rebuild.ts';
import { loadServerEnv } from '../supabase/functions/_shared/env.ts';

const PAGE_SIZE = 1000;
const MAX_PAGES = 1000;
const REQUEST_TIMEOUT_MS = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const USAGE = `Rebuild/repair site routes in the Cloudflare SITES KV namespace from Postgres.

Usage:
  pnpm rebuild:kv               Dry run (default): plan only, no KV writes.
  pnpm rebuild:kv:apply         Apply the plan to the configured KV namespace.
  node scripts/rebuild-site-routes.mjs [--apply]

Dry-run is always safe to run. --apply writes KV and requires explicit human
approval for the target Cloudflare account and namespace. The script loads
.env.local when present (pnpm scripts pass --env-file-if-exists) and never
prints secrets, KV values or tokens.`;

function parseArgs(argv) {
  let apply = false;
  let help = false;
  for (const arg of argv) {
    if (arg === '--apply') {
      apply = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { apply, help };
}

function requireEnv(record, name) {
  const value = record[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function readSupabaseConfig(env) {
  const rawUrl = requireEnv(env, 'SUPABASE_URL').trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    throw new Error('SUPABASE_URL must be a valid http(s) URL.', { cause: error });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('SUPABASE_URL must be a valid http(s) URL.');
  }

  const serviceRoleKey = requireEnv(env, 'SUPABASE_SERVICE_ROLE_KEY');
  if (/\s/.test(serviceRoleKey)) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY must not contain whitespace.');
  }
  if (serviceRoleKey.startsWith('sb_publishable_')) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY must not be a publishable key.');
  }
  return { supabaseUrl: rawUrl, serviceRoleKey };
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUuidString(value) {
  return typeof value === 'string' && UUID.test(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

async function fetchPage(url, serviceRoleKey) {
  let response;
  try {
    response = await fetch(url, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : 'UnknownError';
    throw new Error(`Supabase request failed (${name}).`, { cause: error });
  }
  if (!response.ok) {
    throw new Error(`Supabase request failed (HTTP ${response.status}).`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new Error('Supabase returned an unreadable response.', { cause: error });
  }
}

/** Keyset-paginates a table ordered by id; stops on the first empty page. */
async function fetchAllRows(config, table, select) {
  const rows = [];
  let lastId = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(`${config.supabaseUrl}/rest/v1/${table}`);
    url.searchParams.set('select', select);
    url.searchParams.set('order', 'id.asc');
    url.searchParams.set('limit', String(PAGE_SIZE));
    if (lastId !== null) {
      url.searchParams.set('id', `gt.${lastId}`);
    }

    const body = await fetchPage(url.toString(), config.serviceRoleKey);
    if (!Array.isArray(body)) {
      throw new Error(`Loading ${table} returned an unexpected response.`);
    }
    if (body.length === 0) return rows;

    rows.push(...body);
    const last = body[body.length - 1];
    if (!isRecord(last) || !isUuidString(last.id)) {
      throw new Error(`Loading ${table} returned an unexpected row shape.`);
    }
    lastId = last.id.toLowerCase();
  }
  throw new Error(`Loading ${table} exceeded the page limit.`);
}

function mapSnapshot(siteRows, subdomainRows) {
  const sites = siteRows.map((row) => {
    if (
      !isRecord(row) ||
      !isUuidString(row.id) ||
      !isUuidString(row.organization_id) ||
      !isNonEmptyString(row.status)
    ) {
      throw new Error('Unexpected sites row shape.');
    }
    return {
      id: row.id.toLowerCase(),
      organizationId: row.organization_id.toLowerCase(),
      status: row.status,
    };
  });

  const subdomains = subdomainRows.map((row) => {
    if (
      !isRecord(row) ||
      !isUuidString(row.id) ||
      !isUuidString(row.site_id) ||
      !isUuidString(row.organization_id) ||
      !isNonEmptyString(row.hostname) ||
      !isNonEmptyString(row.status) ||
      !isNonEmptyString(row.updated_at)
    ) {
      throw new Error('Unexpected subdomains row shape.');
    }
    return {
      id: row.id.toLowerCase(),
      siteId: row.site_id.toLowerCase(),
      organizationId: row.organization_id.toLowerCase(),
      hostname: row.hostname,
      status: row.status,
      updatedAt: row.updated_at,
    };
  });

  return { sites, subdomains };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }

  const cloudflare = loadServerEnv(process.env);
  const supabase = readSupabaseConfig(process.env);
  const client = createCloudflareClient({
    apiToken: cloudflare.apiToken,
    accountId: cloudflare.accountId,
    zoneId: cloudflare.zoneId,
  });

  const summary = await runSiteRouteRebuild({
    apply: args.apply,
    rootDomain: cloudflare.sitesRootDomain,
    prefix: SITE_ROUTE_KEY_PREFIX,
    loadSnapshot: async () => {
      const [siteRows, subdomainRows] = await Promise.all([
        fetchAllRows(supabase, 'sites', 'id,organization_id,status'),
        fetchAllRows(
          supabase,
          'subdomains',
          'id,site_id,organization_id,hostname,status,updated_at',
        ),
      ]);
      return mapSnapshot(siteRows, subdomainRows);
    },
    listExistingKeys: () =>
      client.listKvKeys(cloudflare.sitesKvNamespaceId, { prefix: SITE_ROUTE_KEY_PREFIX }),
    kv: createCloudflareSiteRouteKv(client, cloudflare.sitesKvNamespaceId),
  });

  console.log(`Mode: ${summary.mode}`);
  console.log(
    `Plan: ${summary.plannedPuts.length} put(s), ${summary.plannedDeletes.length} delete(s)`,
  );
  for (const key of summary.plannedPuts) console.log(`  + ${key}`);
  for (const key of summary.plannedDeletes) console.log(`  - ${key}`);
  if (summary.mode === 'apply') {
    console.log(`Applied: ${summary.written} written, ${summary.deleted} deleted.`);
  } else {
    console.log('Dry run only: no KV writes. Re-run with --apply after approval to apply.');
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : 'Unknown error';
  console.error(`rebuild-site-routes failed: ${message}`);
  process.exitCode = 1;
});
