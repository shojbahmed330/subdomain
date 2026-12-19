/**
 * Extracts the Worker Version ID from captured `wrangler deploy` / `wrangler
 * versions upload` output so release jobs can record the deployed version.
 *
 * Handles ANSI colour escapes and CRLF line endings. Only lines labelled
 * `Current Version ID:` or `Worker Version ID:` with a UUID value are
 * accepted.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Built dynamically so the source stays free of raw control characters and
// eslint-disable comments.
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g');
const VERSION_LINE = /(?:Current|Worker) Version ID:\s*(\S+)/g;

/**
 * Returns the last valid Worker version UUID printed in `output`, or null.
 */
export function parseWorkerVersionId(output: string): string | null {
  const cleaned = output.replace(ANSI_ESCAPE, '');
  let lastValid: string | null = null;
  for (const match of cleaned.matchAll(VERSION_LINE)) {
    const candidate = match[1];
    if (candidate !== undefined && UUID.test(candidate)) {
      lastValid = candidate.toLowerCase();
    }
  }
  return lastValid;
}
