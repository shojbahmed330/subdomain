#!/usr/bin/env node
/**
 * Read a captured `wrangler deploy` log and print the Worker Version ID.
 *
 * Usage: node scripts/worker-version-id.mjs <deploy-log-file>
 *
 * Prints only the lowercase version UUID to stdout. Exits non-zero with a
 * static message when the log cannot be read or contains no valid version id.
 * Never prints the log contents (which may include deployment metadata).
 */
import { readFileSync } from 'node:fs';

import { parseWorkerVersionId } from '../workers/router/src/release-log.ts';

function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1) {
    console.error('Usage: node scripts/worker-version-id.mjs <deploy-log-file>');
    process.exitCode = 1;
    return;
  }
  const logPath = args[0];
  if (typeof logPath !== 'string' || logPath.trim() === '') {
    console.error('Usage: node scripts/worker-version-id.mjs <deploy-log-file>');
    process.exitCode = 1;
    return;
  }

  let log;
  try {
    log = readFileSync(logPath, 'utf8');
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    console.error(`Could not read deploy log (${name}).`);
    process.exitCode = 1;
    return;
  }

  const versionId = parseWorkerVersionId(log);
  if (versionId === null) {
    console.error('Could not capture Worker version id from deploy output.');
    process.exitCode = 1;
    return;
  }
  console.log(versionId);
}

main();
