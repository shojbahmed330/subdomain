#!/usr/bin/env node
/**
 * Read-only operator drift check for the `SITES` KV namespace.
 *
 * Postgres is the source of truth: this script loads every site and subdomain
 * (server-side, with the service-role key), lists existing `site:` keys in KV
 * and compares them with the desired routes without ever writing KV:
 *   missing   a published+active DB route has no KV entry (orphan DB row)
 *   mismatch  the KV route value differs from the value rebuilt from Postgres
 *   orphan    a KV `site:` key has no matching published+active DB route
 *
 * It only lists `site:` key names and reads active route values; it never
 * writes KV, calls DNS, or prints values, tokens, service-role keys or
 * response bodies.
 *
 * Required server-side environment (never printed):
 *   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_ZONE_ID,
 *   CLOUDFLARE_SITES_ROOT_DOMAIN, CLOUDFLARE_SITES_KV_NAMESPACE_ID,
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * Local usage (loads .env.local automatically through the pnpm script):
 *   pnpm check:kv
 *
 * Hosted targets: reading hosted Supabase or Cloudflare data requires explicit
 * human approval. Remediation after drift is the existing dry-run ->
 * approved `pnpm rebuild:kv:apply` flow.
 */
import { createCloudflareClient } from '../supabase/functions/_shared/cloudflare/client.ts';
import { SITE_ROUTE_KEY_PREFIX } from '../supabase/functions/_shared/cloudflare/site-route.ts';
import { checkSiteRoutes } from '../supabase/functions/_shared/cloudflare/site-route-reconcile.ts';
import {
  loadSiteRouteSnapshot,
  readSupabaseOperatorConfig,
} from '../supabase/functions/_shared/cloudflare/site-route-snapshot.ts';
import { loadServerEnv } from '../supabase/functions/_shared/env.ts';

const USAGE = `Read-only drift check for site routes in the Cloudflare SITES KV namespace.

Usage:
  pnpm check:kv
  node scripts/check-site-routes.mjs [--help]

Lists site: key names and reads active route values; no KV writes and no DNS
calls are performed. The script loads .env.local when present (pnpm scripts pass
--env-file-if-exists) and never prints secrets, KV values or response bodies.
Exit code 0 means no drift; exit code 1 means drift was detected or the check
failed. Hosted target reads require explicit human approval.`;

function parseArgs(argv) {
  let help = false;
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else {
      throw new Error('Unknown argument. Usage: pnpm check:kv [--help]');
    }
  }
  return { help };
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

  const snapshot = await loadSiteRouteSnapshot(supabase);
  const existingKeys = await client.listKvKeys(cloudflare.sitesKvNamespaceId, {
    prefix: SITE_ROUTE_KEY_PREFIX,
  });

  const report = await checkSiteRoutes({
    sites: snapshot.sites,
    subdomains: snapshot.subdomains,
    existingKeys,
    rootDomain: cloudflare.sitesRootDomain,
    readValue: (key) => client.getKvValue(cloudflare.sitesKvNamespaceId, key),
  });

  console.log('Mode: check');
  console.log(`Active routes: ${report.activeRoutes}`);
  console.log(`Missing KV routes (orphan DB rows): ${report.missingKeys.length}`);
  console.log(`Mismatched KV values: ${report.mismatchedKeys.length}`);
  console.log(`Orphan KV keys: ${report.orphanKeys.length}`);
  for (const key of report.missingKeys) console.log(`  missing ${key}`);
  for (const key of report.mismatchedKeys) console.log(`  mismatch ${key}`);
  for (const key of report.orphanKeys) console.log(`  orphan ${key}`);

  if (report.drift) {
    console.log(
      'Drift detected: run pnpm rebuild:kv for a dry-run plan, then an approved pnpm rebuild:kv:apply.',
    );
    process.exitCode = 1;
  } else {
    console.log('No route drift detected.');
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : 'Unknown error';
  console.error(`check-site-routes failed: ${message}`);
  process.exitCode = 1;
});
