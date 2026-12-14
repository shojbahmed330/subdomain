import { execFileSync } from 'node:child_process';

export interface LocalSupabase {
  readonly url: string;
  readonly anonKey: string;
}

let cached: LocalSupabase | null = null;

/**
 * Reads the local Supabase API URL and public anon key from
 * `supabase status -o env`. Values are kept in memory and never printed.
 * Shared by playwright.config.ts and the e2e auth helpers.
 */
export function getLocalSupabase(): LocalSupabase {
  if (cached !== null) return cached;

  let output: string;
  try {
    output = execFileSync('pnpm exec supabase status -o env', {
      encoding: 'utf8',
      shell: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new Error(
      'Local Supabase is not running. Run `pnpm supabase:start` before `pnpm test:e2e`.',
    );
  }

  const values = new Map<string, string>();
  for (const rawLine of output.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(rawLine.trim());
    if (match === null) continue;
    const key = match[1];
    const rawValue = match[2];
    if (key === undefined || rawValue === undefined) continue;
    values.set(key, rawValue.replace(/^"(.*)"$/, '$1'));
  }

  const url = values.get('API_URL');
  const anonKey = values.get('ANON_KEY');
  if (url === undefined || anonKey === undefined) {
    throw new Error('Could not read API_URL/ANON_KEY from `supabase status -o env`.');
  }

  cached = { url, anonKey };
  return cached;
}
