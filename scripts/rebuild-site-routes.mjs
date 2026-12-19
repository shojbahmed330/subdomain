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
import {
  loadSiteRouteSnapshot,
  readSupabaseOperatorConfig,
} from '../supabase/functions/_shared/cloudflare/site-route-snapshot.ts';
import { loadServerEnv } from '../supabase/functions/_shared/env.ts';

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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }

  const cloudflare = loadServerEnv(process.env);
  const supabase = readSupabaseOperatorConfig(process.env);
  const client = createCloudflareClient({
    apiToken: cloudflare.apiToken,
    accountId: cloudflare.accountId,
    zoneId: cloudflare.zoneId,
  });

  const summary = await runSiteRouteRebuild({
    apply: args.apply,
    rootDomain: cloudflare.sitesRootDomain,
    prefix: SITE_ROUTE_KEY_PREFIX,
    loadSnapshot: () => loadSiteRouteSnapshot(supabase),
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
