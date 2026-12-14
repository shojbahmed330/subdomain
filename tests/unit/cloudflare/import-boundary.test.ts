import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Vitest runs from the repository root (pnpm test / pnpm check).
const SRC_DIR = resolve(process.cwd(), 'src');

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Client-side code (`src/`) must never import server-side Edge Function code
 * (`supabase/functions/_shared/**`), which holds Cloudflare credentials and the
 * server-only client. ESLint `no-restricted-imports` enforces this too; this
 * test is a fast, explicit filesystem guard that fails in CI if the boundary is
 * crossed.
 */
describe('server-side import boundary', () => {
  it('client source files never import from supabase/functions', () => {
    const files = collectSourceFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(0);

    const importPattern = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;
    const offenders: string[] = [];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      const relativePath = relative(SRC_DIR, file);

      for (const match of content.matchAll(importPattern)) {
        const specifier = match[1];
        if (specifier !== undefined && /supabase\/functions|functions\/_shared/.test(specifier)) {
          offenders.push(`${relativePath}: ${specifier}`);
        }
      }

      if (content.includes('supabase/functions/_shared')) {
        offenders.push(`${relativePath}: references supabase/functions/_shared`);
      }
    }

    expect(offenders).toEqual([]);
  });
});
