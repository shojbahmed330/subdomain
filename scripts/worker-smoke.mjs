#!/usr/bin/env node
/**
 * Smoke test a deployed Router Worker: health path and fail-closed host parsing.
 *
 * Usage:
 *   node scripts/worker-smoke.mjs --url <origin> --root-domain <root> [--timeout-ms <ms>]
 *   WORKER_SMOKE_URL=https://... WORKER_SMOKE_ROOT_DOMAIN=livocal.tech \
 *     node scripts/worker-smoke.mjs
 *
 * The script performs only GET requests, reads no secrets and prints no
 * response bodies or request headers. Exit code 0 means every check passed.
 */
import { runWorkerSmoke } from '../workers/router/src/smoke-check.ts';

const USAGE = `Smoke test a deployed Router Worker.

Usage:
  node scripts/worker-smoke.mjs --url <origin> --root-domain <root> [--timeout-ms <ms>]
  node scripts/worker-smoke.mjs <origin> --root-domain <root>

Environment fallbacks:
  WORKER_SMOKE_URL          Base origin of the deployed Worker
  WORKER_SMOKE_ROOT_DOMAIN  Configured SITES_ROOT_DOMAIN for that deployment

Checks:
  - GET /__router/health returns 200 with the health JSON, no-store and nosniff.
  - Host parsing fails closed: reserved www.<root> or an outside-root worker
    host returns 404 for non-health paths.

Only GET requests are sent to the given origin. No secrets are read or printed.`;

const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 60_000;

function requireValue(argv, index, flag) {
  const value = argv[index];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing value for ${flag}.`);
  }
  return value;
}

function parseArgs(argv, env) {
  let url = typeof env.WORKER_SMOKE_URL === 'string' ? env.WORKER_SMOKE_URL : '';
  let rootDomain =
    typeof env.WORKER_SMOKE_ROOT_DOMAIN === 'string' ? env.WORKER_SMOKE_ROOT_DOMAIN : '';
  let timeoutMs;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--url') {
      url = requireValue(argv, ++index, arg);
    } else if (arg === '--root-domain') {
      rootDomain = requireValue(argv, ++index, arg);
    } else if (arg === '--timeout-ms') {
      const raw = requireValue(argv, ++index, arg);
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < MIN_TIMEOUT_MS || parsed > MAX_TIMEOUT_MS) {
        throw new Error(
          `--timeout-ms must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}.`,
        );
      }
      timeoutMs = parsed;
    } else if (arg !== undefined && arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (arg !== undefined && url.trim() === '') {
      url = arg;
    } else {
      throw new Error('Unexpected positional argument.');
    }
  }

  if (!help && url.trim() === '') {
    throw new Error('Missing Worker URL (--url or WORKER_SMOKE_URL).');
  }
  if (!help && rootDomain.trim() === '') {
    throw new Error('Missing root domain (--root-domain or WORKER_SMOKE_ROOT_DOMAIN).');
  }

  return { url, rootDomain, timeoutMs, help };
}

async function main() {
  const args = parseArgs(process.argv.slice(2), process.env);
  if (args.help) {
    console.log(USAGE);
    return;
  }

  const report = await runWorkerSmoke({
    baseUrl: args.url,
    rootDomain: args.rootDomain,
    ...(args.timeoutMs === undefined ? {} : { timeoutMs: args.timeoutMs }),
  });

  for (const check of report.checks) {
    console.log(`PASS ${check.name}: ${check.detail}`);
  }
  console.log(`Worker smoke passed for ${report.baseUrl} (root ${report.rootDomain}).`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : 'Unknown error';
  console.error(`worker-smoke failed: ${message}`);
  process.exitCode = 1;
});
