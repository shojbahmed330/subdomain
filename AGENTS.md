# AGENTS.md — Subdomain

Operating rules for any agent (human or AI) working in this repository.

## Project

**Subdomain** is a multi-tenant SaaS for publishing customer websites on subdomains
(planned customer-site root domain: `livocal.tech`). The dashboard lives at
`https://github.com/shojbahmed330/subdomain` (public) and is deployed later.

Current stack: React, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query,
React Hook Form, Zod, pnpm, Vitest, Playwright. Supabase runs locally and Cloudflare hosts
the deployed Router Worker; real resources are added only in approved steps.

Phase 1 status is tracked in [docs/PROGRESS.md](docs/PROGRESS.md); the plan for
control/build/serving planes is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Required workflow

1. Work on `main` in this repository root (or a dedicated worktree); never in another
   product's repository.
2. Every step ends with, in this order:
   1. `pnpm check`
   2. `pnpm test:e2e`
   3. `git commit`
   4. `git push origin main`
3. One step at a time. Do not start the next step on your own; report and wait.

## Hard rules

- **Never force push** (`--force`, `--force-with-lease`). No history rewrites on `main`.
- **Never commit secrets or `.env` files.** Only `.env.example` is tracked, containing
  placeholder values. Every `VITE_*` value is public: it is compiled into the browser
  bundle, so never put a token, key, service-role key or password in one.
- **If `pnpm check` or `pnpm test:e2e` fails, do not push to `main`.** Fix it, or report
  the failure with the raw output and stop.
- **CI must pass before merging to `main`.** The `ci` workflow (`.github/workflows/ci.yml`)
  is the required status check; do not merge a red or missing run.
- **Never ask a human to paste a token in chat**, and never write credentials into a file,
  a commit, or a remote URL. If authentication fails, stop and report the exact error.
- Run the verification commands yourself and quote real output. Never claim a command
  passed without having run it in the current step.

## Completion report

Every completion report must include:

- the **pushed commit SHA** and confirmation that `git ls-remote origin refs/heads/main`
  matches `git rev-parse HEAD`;
- raw output of the verification commands with exit codes;
- each acceptance criterion marked PASS / FAIL / NOT RUN with evidence;
- any deviation, known issue or open question.

## Repository conventions

- pnpm only; Node and pnpm versions come from `.nvmrc` and `package.json` (`engines`,
  `packageManager`). Do not change them without approval.
- TypeScript is strict; `@/` maps to `src/`. `src/config/env.ts` is the only module allowed
  to read `import.meta.env` (enforced by ESLint).
- Folders: `src/app` (composition), `src/features/<feature>` (screens),
  `src/components/ui` (primitives), `src/config`, `src/lib`, `src/routes`,
  `tests/unit`, `tests/e2e`.
- No fake data, charts, counts or success messages. Unbuilt navigation stays disabled and
  labelled "Coming soon".
- No `eslint-disable`, `@ts-ignore` or skipped tests without a written justification.
- `pnpm test:e2e` requires the local Supabase stack (`pnpm supabase:start`); local email
  confirmation is disabled, and password-reset emails are captured by Mailpit on
  `http://127.0.0.1:54424`.
- Auth rules: all Supabase Auth calls go through `src/features/auth/api.ts`; components
  never call `supabase.auth` directly. Auth redirect URLs are built from
  `VITE_DASHBOARD_URL` (never hardcoded), and `next` / `location.state.from` must be
  validated as in-app paths. Never log passwords, tokens or session objects, and never
  persist tokens manually.
- Roles, organizations and tenant-scoped permissions are Phase 2 work. Tenancy schema and
  RBAC are BUILT (Step 2.1); the tenancy UI is PLANNED.
- Tenancy rules: every tenant-scoped table from Phase 2 onward must carry
  `organization_id`, enable RLS, revoke from `anon`/`authenticated` and grant only the
  minimal privileges. Policies that read `organization_members` must use the
  `public.is_org_member(uuid)` / `public.is_org_admin(uuid)` security-definer helpers
  (never a self-referencing subquery, which recurses). `public.platform_admins` has no RLS
  policies and no privileges for client roles: never query it from the browser.
- Any new auth.users trigger that provisions tenant data must stay idempotent and must not
  fail signup (catch exceptions and log with `RAISE WARNING`).
- All organization/member/invitation operations go through
  `src/features/organizations/api.ts`; components never call `supabase.from()` or
  `supabase.rpc()` directly. Never log invitation tokens, invitee emails or organization
  data; invite tokens live in the path `/invitations/:token` (never in query strings) and
  analytics must exclude `/invitations/*`.
- The OrganizationSwitcher/TeamPage RBAC rules are cosmetic; RLS and the Step 2.1
  triggers/RPCs are the enforcement. Do not add client-side checks that assume they can
  bypass database rules.
- No fake data in the dashboard: the shell and overview show only real API/config data
  (active organization name/role, environment) and clearly marked static placeholders;
  never add invented counts, metrics or success states. Components read the active
  organization from `OrganizationProvider`/`useOrganization()` — do not re-fetch the
  organization list elsewhere, and keep organization-scoped TanStack Query keys prefixed
  with `['organizations', orgId, ...]` so switching clears stale data. Active organization
  selection is persisted per user (`livocal:active-org-id:<userId>`), never unscoped.
- Sites/subdomain rules (Phase 4+): every site/subdomain carries `organization_id`; members
  read, owners/admins create/update, and clients never get DELETE (soft delete via
  `sites.status = 'deleted'`; release via `subdomains.status = 'disabled'`). Never bypass
  the database plan-limit triggers; site inserts use the `websites` limit key and subdomain
  inserts use `subdomains`, under the per-organization advisory lock. Subdomains are
  one-level only (`<label>.<root_domain>`): reject nested labels, `--`, punycode and
  reserved infrastructure labels, never create a DNS record per subdomain, and never trust a
  client-supplied hostname/root domain. `created_by`, `organization_id`, `site_id` and the
  hostname/root domain are immutable after insert. Site/subdomain errors must be mapped to
  static messages (never raw Postgres text), and no site content/serving path exists yet.
  KV routes use only the shared `site-route.ts` contract/key (`site:<hostname>`) and must be
  written/deleted server-side (never from the browser); only a published site with an active
  subdomain is routable. Every hostname written to KV must be one level under the configured
  server-side root domain; mismatch fails closed before any write. New Cloudflare KV
  namespaces/bindings require explicit approval.
- Plans, limits and audit rules: all plan limit checks must go through
  `public.check_plan_limit(org_id, limit_key, current_count)` (and `get_plan_limit` for
  display); never hardcode limit numbers in application code — read the `plans` /
  `plan_limits` tables. Future tenant tables (subdomains, websites, deployments, custom
  domains) must call `check_plan_limit` before inserting. The existing site/subdomain
  triggers take a per-organization advisory lock, and `pnpm verify:tenancy` proves
  concurrent inserts cannot exceed plan limits. Limit keys follow lowercase
  snake_case (`subdomains`, `websites`, `storage_mb`, `deployments_per_month`,
  `custom_domains`; `-1` = unlimited). `plans` and `plan_limits` are read-only reference
  data for clients; `audit_logs` is written only through `public.record_audit_log(...)`
  from security-definer triggers/RPCs — never write audit rows directly, never store
  tokens/emails/secrets in audit metadata, and never update/delete audit rows from client
  code. Organization plan columns (`plan_id`, `plan_started_at`, `plan_expires_at`) may
  only be changed by service_role, trusted SQL, or a future billing RPC. Payment code
  (Stripe/bKash/Nagad) is out of scope until Phase 11.
- Cloudflare rules (Phase 3+): Cloudflare credentials (`CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_SITES_ROOT_DOMAIN`,
  `CLOUDFLARE_SITES_KV_NAMESPACE_ID`) are server-side only — never prefix them with `VITE_`,
  never read them in `src/`, never commit them (`.env.example` is a template with empty
  placeholders only; local values go in git-ignored `.env.local`, Wrangler dev secrets in
  git-ignored `.dev.vars*`, and `supabase secrets set` for deployed Edge Functions). Never
  paste a token into chat or a commit; if a secret lands in a tracked file, remove it before
  pushing and rotate the credential. Server-side Edge Function code lives in
  `supabase/functions/_shared/` (and `supabase/functions/<name>/`) and must never be imported
  from `src/` (ESLint `no-restricted-imports` + `tests/unit/cloudflare/import-boundary.test.ts`).
  Never log the Cloudflare API token or include it in error messages/stack traces; the
  client redacts it. Unit tests must mock `fetch` — no real Cloudflare API calls in tests,
  scripts or CI. Approved Step 3.2b resources in `wrangler.toml`: `name =
"subdomain-workers"`, `workers_dev = false`, public var `SITES_ROOT_DOMAIN =
"livocal.tech"`, route `*.livocal.tech/*` on `zone_name = "livocal.tech"`, and KV binding
  `SITES = 26478f2dbf904bc0ab15cd358b68e206` (an identifier, not a secret). Account/zone
  ids and the API token must never be committed; new DNS/Worker/R2/KV resources still
  require explicit approval.
- KV sync/rebuild rules (Step 4.3+): `sync-site-route` is the server-side write path; it
  uses the anon key plus the caller's Supabase access token and RLS/`is_org_admin` only —
  never `service_role`, never a Cloudflare secret in the response or logs, and it must
  reject cross-site/organization rows or hostnames outside the configured root domain
  before any KV write. The operator-only rebuild/check CLIs
  (`scripts/rebuild-site-routes.mjs`, `scripts/check-site-routes.mjs`) are the only
  scripts allowed to read `SUPABASE_SERVICE_ROLE_KEY` (from the server-side, git-ignored
  env; never printed, logged, committed or used in browser/Edge Function/CI/tests).
  `pnpm rebuild:kv` is the default read-only dry run; `pnpm rebuild:kv:apply` requires
  explicit human approval of the exact target (Supabase project, Cloudflare account and
  KV namespace). The rebuild prints only mode, counts and `site:` key names; keys
  outside the `site:` prefix are never modified; no per-subdomain DNS calls.
  `pnpm check:kv` (`scripts/check-site-routes.mjs`, using the shared
  `site-route-snapshot.ts` loader and `site-route-reconcile.ts`) is **read-only**: it
  lists `site:` key names and reads active route values only, never writes KV or calls
  DNS, exits `0` clean / `1` drift or error, and prints only mode, counts and key names —
  never KV values, tokens, service-role keys or response bodies. Hosted reads for
  `check:kv` or `rebuild:kv` follow the same approval gate as `--apply`: production
  databases are never accessed or modified. Reads (dry run/check) and writes (apply)
  against hosted targets — including non-production Supabase projects and Cloudflare
  accounts/KV namespaces — require explicit human approval of the exact target;
  production Cloudflare resources require explicit human approval. See
  `docs/RUNBOOKS.md`.
- Router Worker rules (Step 3.2+): the Worker accepts only one-level `<label>.<root>`
  hosts, rejects apex/nested/invalid/reserved/punycode labels, fails closed when
  `SITES_ROOT_DOMAIN` is missing/invalid, never echoes request hosts or secrets, and never
  executes customer code. Site lookup must not introduce per-subdomain DNS calls; new
  subdomains change database metadata plus KV only. `pnpm worker:dry-run` and
  `pnpm worker:dry-run:staging` must pass for Worker changes; deploys require explicit
  approval.
- Worker release rules (Step 3.3+): deploys run only from `.github/workflows/worker-release.yml`
  (manual dispatch or a `worker-v*` tag) inside the protected GitHub Environment
  `worker-staging` or `worker-production` after reviewer approval — never from pull-request
  CI or a local script. The top-level `wrangler.toml` config is the production
  `livocal.tech` Worker; `[env.staging]` is a separate Worker (`subdomain-workers-staging`,
  `workers_dev = true`, explicit `routes = []`, root `staging.livocal.tech`) and must never
  inherit the production route, reuse the production KV namespace id
  (`26478f2dbf904bc0ab15cd358b68e206`), or receive production traffic. Creating a staging
  KV namespace, staging DNS/route, or any new GitHub Environment secret is an approval
  gate. Never put account/zone ids, tokens or
  other secrets in `wrangler.toml`, workflow files, command-line arguments or logs; the
  release workflow reads `CLOUDFLARE_API_TOKEN` (secret) and `CLOUDFLARE_ACCOUNT_ID`,
  `WORKER_SMOKE_URL`, `WORKER_SMOKE_ROOT_DOMAIN` (variables) from the protected GitHub
  Environment only. `scripts/worker-smoke.mjs` is read-only (GET requests, no secrets,
  static error messages); `scripts/worker-version-id.mjs` prints only the version UUID from
  captured deploy output. Record the captured Worker Version ID after every approved
  release; rollbacks use `wrangler rollback` to a recorded version and never revert KV or
  bindings. `tests/unit/worker/release-config.test.ts` guards these invariants. See
  `docs/RUNBOOKS.md` §3.
- Database changes require a new migration + `pnpm supabase:types`; never edit an existing
  migration. Run `pnpm verify:rls` and `pnpm verify:tenancy` against the local stack before
  committing schema or policy changes.
