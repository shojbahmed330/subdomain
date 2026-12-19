// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PRODUCTION_KV_NAMESPACE_ID = '26478f2dbf904bc0ab15cd358b68e206';

function readRepoFile(relativePath: string): string {
  return readFileSync(new URL(`../../../${relativePath}`, import.meta.url), 'utf8');
}

function assignmentMap(lines: readonly string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of lines) {
    const withoutComment = line.replace(/#.*$/, '').trim();
    const match = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(withoutComment);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      values[match[1]] = match[2].trim();
    }
  }
  return values;
}

function sectionLines(lines: readonly string[], header: string, fromIndex = 0): string[] {
  const start = lines.findIndex((line, index) => index >= fromIndex && line.trim() === header);
  if (start === -1) return [];
  const collected: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim().startsWith('[')) break;
    collected.push(line);
  }
  return collected;
}

function topLevelLines(lines: readonly string[]): string[] {
  const firstSection = lines.findIndex((line) => line.trim().startsWith('['));
  return firstSection === -1 ? [...lines] : lines.slice(0, firstSection);
}

describe('Worker release configuration', () => {
  const wranglerLines = readRepoFile('wrangler.toml')
    .split(/\r?\n/)
    .map((line) => line.trim());

  it('keeps the top-level config as the approved livocal.tech production Worker', () => {
    const top = assignmentMap(topLevelLines(wranglerLines));

    expect(top.name).toBe('"subdomain-workers"');
    expect(top.main).toBe('"workers/router/src/index.ts"');
    expect(top.workers_dev).toBe('false');
    expect(top.compatibility_date).toBeTruthy();

    const vars = assignmentMap(sectionLines(wranglerLines, '[vars]'));
    expect(vars.SITES_ROOT_DOMAIN).toBe('"livocal.tech"');

    const routesStart = wranglerLines.findIndex((line) => line === '[[routes]]');
    expect(routesStart).toBeGreaterThan(-1);
    const routes = assignmentMap(
      wranglerLines.slice(
        routesStart + 1,
        wranglerLines.findIndex((line, index) => index > routesStart && line.startsWith('[')),
      ),
    );
    expect(routes.pattern).toBe('"*.livocal.tech/*"');
    expect(routes.zone_name).toBe('"livocal.tech"');

    const kvStart = wranglerLines.findIndex((line) => line === '[[kv_namespaces]]');
    expect(kvStart).toBeGreaterThan(-1);
    const kv = assignmentMap(
      wranglerLines.slice(
        kvStart + 1,
        wranglerLines.findIndex((line, index) => index > kvStart && line.startsWith('[')),
      ),
    );
    expect(kv.binding).toBe('"SITES"');
    expect(kv.id).toBe(`"${PRODUCTION_KV_NAMESPACE_ID}"`);
  });

  it('keeps account/zone ids and API tokens out of wrangler.toml', () => {
    const active = wranglerLines.filter((line) => !line.startsWith('#')).join('\n');

    expect(active).not.toMatch(/\baccount_id\b/);
    expect(active).not.toMatch(/\bzone_id\b/);
    expect(active).not.toMatch(/CLOUDFLARE_API_TOKEN|api_token|Bearer\s+\S/i);
  });

  it('defines an isolated staging Worker that does not inherit the production route or KV', () => {
    const stagingIndex = wranglerLines.findIndex((line) => line === '[env.staging]');
    expect(stagingIndex).toBeGreaterThan(-1);

    const staging = assignmentMap(sectionLines(wranglerLines, '[env.staging]', stagingIndex));
    expect(staging.name).toBe('"subdomain-workers-staging"');
    expect(staging.name).not.toBe('"subdomain-workers"');
    expect(staging.workers_dev).toBe('true');
    // routes are inherited by Wrangler environments; an explicit empty array keeps
    // staging off *.livocal.tech/*.
    expect(staging.routes).toBe('[]');

    const stagingVars = assignmentMap(
      sectionLines(wranglerLines, '[env.staging.vars]', stagingIndex),
    );
    expect(stagingVars.SITES_ROOT_DOMAIN).toBe('"staging.livocal.tech"');

    const stagingSlice = wranglerLines.slice(stagingIndex).join('\n');
    expect(stagingSlice).not.toContain(PRODUCTION_KV_NAMESPACE_ID);
  });

  it('exposes local dry-run scripts for production and staging and never a real deploy script', () => {
    const manifest = JSON.parse(readRepoFile('package.json')) as {
      scripts: Record<string, string>;
    };

    expect(manifest.scripts['worker:dry-run']).toContain('wrangler deploy');
    expect(manifest.scripts['worker:dry-run']).toContain('--dry-run');
    expect(manifest.scripts['worker:dry-run']).toContain('--env=""');
    expect(manifest.scripts['worker:dry-run']).not.toContain('--force');
    expect(manifest.scripts['worker:dry-run:staging']).toContain('--dry-run');
    expect(manifest.scripts['worker:dry-run:staging']).toContain('--env staging');
  });

  it('runs the Worker dry-run in PR CI without any Cloudflare secrets or deploy', () => {
    const ci = readRepoFile('.github/workflows/ci.yml');

    expect(ci).toMatch(/run:\s*pnpm worker:dry-run\s*(\r?\n|$)/);
    expect(ci).not.toContain('CLOUDFLARE_API_TOKEN');
    expect(ci).not.toContain('secrets.');
    expect(ci).not.toMatch(/wrangler\s+deploy(?!\s+--dry-run)/);
    expect(ci).not.toContain('worker-release.yml');
  });

  it('ships a manual/tag-only release workflow gated by protected environments', () => {
    const workflow = readRepoFile('.github/workflows/worker-release.yml');

    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('worker-v*');
    expect(workflow).not.toContain('pull_request');
    expect(workflow).toContain('environment:');
    expect(workflow).toContain('worker-staging');
    expect(workflow).toContain('worker-production');
    expect(workflow).toMatch(/permissions:\s*\r?\n\s*contents:\s*read/);
    expect(workflow).toContain('pnpm worker:dry-run');
    expect(workflow).toContain('--env=""');
    expect(workflow).toContain('--env staging');
    expect(workflow).toContain('rollback_version_id');
    expect(workflow).toContain('wrangler rollback');
    expect(workflow).toContain('scripts/worker-smoke.mjs');
    expect(workflow).toContain('scripts/worker-version-id.mjs');
    expect(workflow).not.toContain('--force');
    expect(workflow).not.toContain('printenv');
    expect(workflow).not.toContain('set -x');
  });
});
