# Project Report — Subdomain (livocal.tech)

**Date:** 2026-12-15 (updated 2026-12-20)
**Repository:** `https://github.com/shojbahmed330/subdomain` (branch `main`)
**Latest feature commit:** `45cdeb9` — _fix(kv): resolve step 4.4a deferred minors and harden checks_ (see git log)
**CI status on that commit:** verified green — CI run `50614058298`

This document is the consolidated record of everything built so far: Phase 1
(Foundation, Steps 1.1–1.4), Phase 2 (Tenancy, Steps 2.1–2.4) and Phase 3/4
(Cloudflare Router Worker deployed on `livocal.tech` with the `SITES` KV binding and the
protected release/rollback pipeline, sites/subdomains, the KV route contract, and the
Step 4.4A local concurrency proof + read-only KV/DB reconciliation check, Steps 3.1–3.3,
4.1–4.3 and 4.4A — the full Step 4.4 staging serving e2e is still pending). For
forward-looking plans see [ARCHITECTURE.md](ARCHITECTURE.md); for per-step notes see
[PROGRESS.md](PROGRESS.md); for working rules see [AGENTS.md](../AGENTS.md).

---

## 1. Current status at a glance

| Area                                                                                                          | Status                                                               |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Phase 1 — Step 1.1 app foundation                                                                             | **Done**                                                             |
| Phase 1 — Step 1.1b publish/safety audit                                                                      | **Done**                                                             |
| Phase 1 — Step 1.2 Supabase control plane (`profiles` + RLS + typed client)                                   | **Done**                                                             |
| Phase 1 — Step 1.3 Authentication (sign-up/in/out, reset, protected dashboard)                                | **Done**                                                             |
| Phase 1 — Step 1.4 GitHub Actions CI                                                                          | **Done**                                                             |
| Phase 2 — Step 2.1 Tenancy schema, RLS, RBAC triggers                                                         | **Done**                                                             |
| Phase 2 — Step 2.2 Organization switcher, team UI, invitations, `accept_invitation` RPC                       | **Done**                                                             |
| Phase 2 — Step 2.3 Dashboard shell org context, organization-scoped overview, permission-aware nav            | **Done**                                                             |
| Phase 2 — Step 2.4 Plan limits and audit log                                                                  | **Done**                                                             |
| Phase 3 — Step 3.1 Cloudflare server-side foundation (client, env validation, wrangler scaffold)              | **Done**                                                             |
| Phase 3 — Step 3.2a Router Worker source, host validation, Wrangler dry-run                                   | **Done**                                                             |
| Phase 3 — Step 3.2b Router Worker deployed on `livocal.tech`, `*.livocal.tech/*` route, `SITES` KV namespace  | **Done** (2026-12-19)                                                |
| Phase 3 — Step 3.3 Worker release pipeline, staging/production separation, smoke + version capture + rollback | **Built** (approved release pending)                                 |
| Phase 4 — Step 4.1 Sites/subdomains schema, RLS, plan limits and audit                                        | **Done**                                                             |
| Phase 4 — Step 4.2 Sites list/detail UI, subdomain reserve/release, API + tests                               | **Done**                                                             |
| Phase 4 — Step 4.3 KV route contract, Router lookup, `SITES` namespace and server-side sync/rebuild source    | **Partial** (staging wiring pending)                                 |
| Phase 4 — Step 4.4 Serving integration and limit audit (concurrency proof + KV/DB reconciliation check)       | **Partial** (local proof + reconciliation done; staging e2e pending) |
| Hosted Supabase project / production deploy                                                                   | **Not started** (needs explicit approval)                            |
| Remaining Cloudflare resources (R2 bucket, staging KV namespace/staging route, custom domains)                | **Not started** (gated)                                              |

**Latest verification snapshot (local + CI):**

- `pnpm install --frozen-lockfile` — exit 0
- `pnpm check` — typecheck, ESLint (`--max-warnings 0`), Prettier check, Vitest
  **37 files / 443 tests passed**, production build succeeded
- `pnpm worker:dry-run` — exit 0 (Worker unchanged); `pnpm worker:dry-run:staging` — exit 0
  (prints Wrangler's expected warning that the top-level `kv_namespaces` binding is not
  inherited until an approved staging KV namespace is added)
- `pnpm test:e2e` — **27 Playwright tests passed**, 0 skipped
- `pnpm verify:rls` — **13/13** profile RLS checks passed
- `pnpm verify:tenancy` — **136/136** tenancy RLS/RBAC/invitation/plan/site/audit checks
  passed (133 existing + 3 Step 4.4A concurrency checks; pre-4.4A breakdown:
  66 existing + 41 Step 2.4 + 26 Step 4.1)
- `node scripts/check-site-routes.mjs --help` — exit 0 (usage text); live `pnpm check:kv`
  deliberately **NOT RUN** (hosted reads require explicit approval; unit coverage mocked)
- GitHub Actions `ci` job — **success** on `45cdeb9` (CI run `50614058298`; Step 4.4A
  `d492534` was run `50550227736`; see header and §9)

---

## 2. Product and architecture

**Subdomain** is a multi-tenant SaaS for publishing customer websites on their own
subdomains (`<handle>.<sites-root-domain>`, `livocal.tech`). Customers will upload
or connect a site and publish it; later phases add custom domains, DNS, GitHub deploys
and billing.

**Hard constraints used throughout:**

1. Customer code never runs in the application backend or Edge Functions.
2. Tenant isolation and authorization live in Postgres RLS and database triggers, never
   only in UI checks.
3. Every `VITE_*` value is public browser configuration; secrets never reach the client.
4. No fake data, mock counts, charts or simulated success states anywhere in the UI.

**Planes (see [ARCHITECTURE.md](ARCHITECTURE.md) for detail):**

| Plane           | Responsibility                                                     | Technology                                                                                                      | Status                                                                                                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard SPA   | Operator UI, auth pages, organization/team management              | React, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod, Lucide               | **BUILT** (shell, auth, tenancy UI)                                                                                                                                                                                                                                              |
| Control plane   | Tenancy, auth, metadata, RLS, RBAC                                 | Supabase local (Postgres, Auth, PostgREST)                                                                      | **BUILT** for profiles, organizations, memberships, invitations, platform admins, plans/limits, audit, sites/subdomains; hosted project **PLANNED**                                                                                                                              |
| Cloudflare base | Server-side Cloudflare env validation + API client + Router Worker | Cloudflare API client, deployed Router Worker, `*.livocal.tech/*` route, `SITES` KV, protected release workflow | **BUILT (Steps 3.1–3.3)**; **PLANNED**: R2 artefact serving, custom domains                                                                                                                                                                                                      |
| Build plane     | Pull/build customer sites in isolation                             | Cloudflare Workers/Containers/Queues/R2                                                                         | **PLANNED**                                                                                                                                                                                                                                                                      |
| Serving plane   | Serve published sites on subdomains/custom domains                 | Cloudflare Workers/R2/KV                                                                                        | **PARTIAL (Steps 3.2b, 4.3, 4.4A)**: Router Worker deployed with KV routing contract, server-side sync/rebuild source and read-only KV/DB reconciliation check (`pnpm check:kv`); **PLANNED**: R2 artefact serving (Phase 5), custom domains (Phase 8), full staging serving e2e |
| CI              | Lint, typecheck, tests, build, e2e, RLS                            | GitHub Actions + Docker local Supabase                                                                          | **BUILT** (PR CI runs `pnpm check` + Worker dry-run; protected `worker-release.yml` deploys/rolls back only after environment approval)                                                                                                                                          |

**Stack versions (exact pins in `package.json` / lockfile):**

- Runtime: Node `24.15.0` (`.nvmrc`, `engines`), pnpm `12.27.0` (`packageManager`)
- App: React `19.3.1`, React DOM `19.3.1`, Vite `8.4.2`, TypeScript `5.9.3`,
  Tailwind CSS `4.3.5` (`@tailwindcss/vite`), React Router `8.5.4`,
  TanStack Query `5.108.7`, React Hook Form `7.93.0`, `@hookform/resolvers` `7.0.16`,
  Zod `4.6.7`, `@supabase/supabase-js` `2.120.0`, `lucide-react` `1.91.0`
- Tooling: ESLint `10.17.0` + typescript-eslint `8.75.0`, Prettier `3.10.2`,
  Vitest `5.1.2`, jsdom `31.3.0`, Testing Library (react/dom/jest-dom/user-event),
  Playwright `1.66.0`, Supabase CLI `3.6.0` (devDependency)

---

## 3. Repository map

```text
.github/workflows/ci.yml      GitHub Actions pipeline on push/PR to main (includes Worker dry-run)
.github/workflows/worker-release.yml  Protected manual/tag-only Worker release + rollback (Step 3.3)
docs/                         ARCHITECTURE.md, PROGRESS.md, REPORT.md, ROADMAP.md, RUNBOOKS.md, supabase notes
public/favicon.svg
scripts/
  verify-rls.mjs              profiles RLS proof (13 checks)
  verify-tenancy-rls.mjs      tenancy RLS/RBAC/invitation/plan/site/audit/concurrency proof (136 checks)
  rebuild-site-routes.mjs     operator KV rebuild/repair CLI (dry-run default, --apply gate; shared snapshot loader)
  check-site-routes.mjs       read-only KV route drift check CLI (pnpm check:kv; exit 0 clean / 1 drift)
  worker-smoke.mjs            post-deploy Worker smoke check (health + host parsing, GET only)
  worker-version-id.mjs       extracts the Worker Version ID from captured deploy output
src/
  app/                        App, RootLayout, router, providers, query-client, config context
  components/                 ErrorBoundary, ui/ (Alert, Badge, Button, TextField, button-styles)
  config/                     env.ts (Zod-validated frozen config), app.ts (constants)
  features/
    auth/                     AuthProvider, ProtectedRoute, api.ts, schemas.ts, auth pages, callback
    dashboard/                DashboardLayout, MobileNavDrawer, DashboardNav, navigation, Overview, Account
    errors/                   NotFoundPage, RouteErrorPage, ConfigErrorScreen
    landing/                  LandingPage
    organizations/            OrganizationProvider, switcher, ActiveOrganizationSummary,
                              TeamPage, InvitationPage, api.ts, schemas.ts
    sites/                    SitesPage, SiteDetailPage, api.ts, schemas.ts
    profile/                  typed profile data-access helpers (no UI yet)
  lib/                        cn helper, supabase/client.ts (typed lazy singleton)
  routes/paths.ts             route constants + invitationPath helper
  styles/globals.css          Tailwind v4 entry + design tokens (dark-first)
  types/database.ts           generated from local Supabase schema (committed)
supabase/
  config.toml                 local stack (ports 54421/54422, Mailpit 54424, auth redirects)
  migrations/                 five SQL migrations (profiles, tenancy, accept_invitation RPC, plans/limits/audit, sites/subdomains)
  functions/_shared/          server-side helpers (never imported by src/):
    env.ts                    Zod validation of CLOUDFLARE_* server variables
    cloudflare/client.ts      Cloudflare API client (verifyToken, zones, DNS records, KV put/get/delete/list)
    cloudflare/site-route.ts  KV route contract (build/parse/sync/delete, host-under-root)
    cloudflare/kv-store.ts    KV adapter for the site-route write contract
    cloudflare/site-route-sync.ts / site-route-rebuild.ts  per-site sync and deterministic rebuild planner/applier
    cloudflare/site-route-snapshot.ts  shared operator Postgres snapshot loader (rebuild + check CLIs)
    cloudflare/site-route-reconcile.ts read-only KV/DB drift check (missing/mismatch/orphan, key names only)
    cloudflare/site-route-check-output.ts  check:kv stdout/exit-code formatter (counts/key names only)
  functions/sync-site-route/  Edge Function HTTP handler, Supabase gateway and Deno entry (not deployed)
  README.md                   local Supabase notes and rules
wrangler.toml                 Workers config: production route/KV + isolated [env.staging]
workers/router/               deployed Router Worker source + smoke-check/release-log helpers
tests/
  unit/                       Vitest + React Testing Library (37 files, 443 tests)
  e2e/                        Playwright (7 spec files, 27 tests) + support helpers
```

**Scripts (`package.json`):**

| Script                                                   | Purpose                                                           |
| -------------------------------------------------------- | ----------------------------------------------------------------- |
| `dev` / `build` / `preview`                              | Vite dev server (port 5173), production build to `dist/`, preview |
| `typecheck` / `lint` / `format` / `format:check`         | `tsc --noEmit`, ESLint `--max-warnings 0`, Prettier               |
| `test` / `test:watch` / `test:e2e`                       | Vitest, Vitest watch, Playwright (needs local Supabase running)   |
| `supabase:start` / `stop` / `status` / `reset` / `types` | Local Supabase stack management and type generation               |
| `verify:rls` / `verify:tenancy`                          | RLS/RBAC verification scripts against the local stack             |
| `rebuild:kv` / `rebuild:kv:apply`                        | KV route rebuild dry-run (default) / apply approval gate          |
| `check:kv`                                               | Read-only KV route drift check vs Postgres (0 clean / 1 drift)    |
| `worker:dry-run` / `worker:dry-run:staging`              | Local Wrangler bundle dry-run for production / staging config     |
| `check`                                                  | `typecheck && lint && format:check && test && build`              |

---

## 4. Configuration and environment variables

`src/config/env.ts` is the single module allowed to read `import.meta.env` (enforced by
an ESLint `no-restricted-syntax` rule). It validates five public variables with Zod and
exports a frozen `AppConfig`; failures render `ConfigErrorScreen` naming the variables and
the rule (never the values).

| Variable                 | Rule                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| `VITE_APP_ENV`           | `development` \| `staging` \| `production`                                                       |
| `VITE_SITES_ROOT_DOMAIN` | bare lowercase hostname, at least two labels (no scheme/port/path/trailing dot)                  |
| `VITE_DASHBOARD_URL`     | absolute `http(s)` URL; https required when `VITE_APP_ENV=production`                            |
| `VITE_SUPABASE_URL`      | absolute `http(s)` URL; https required in production                                             |
| `VITE_SUPABASE_ANON_KEY` | non-empty public anon/publishable key; rejects legacy `service_role` JWTs and `sb_secret_*` keys |

- `.env*` is git-ignored except `.env.example` (placeholders only).
- Server-side only (never `VITE_`, never read by `src/`): `CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_SITES_ROOT_DOMAIN` and
  `CLOUDFLARE_SITES_KV_NAMESPACE_ID` are read from `process.env` by
  `supabase/functions/_shared/env.ts`, validated with Zod (token non-empty/no whitespace/no
  `Bearer ` prefix; account/zone ids non-empty/whitespace-free; sites root domain bare
  lowercase hostname; KV namespace id non-empty/whitespace-free), and returned as frozen
  `CloudflareServerConfig`. Set via `supabase secrets set` for deployed Edge Functions and
  a git-ignored local env file for development. `DASHBOARD_URL` sets the exact CORS origin
  for `sync-site-route`; the operator-only KV rebuild and drift-check CLIs additionally
  read `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the server-side git-ignored env
  (never printed or committed). Worker releases read `CLOUDFLARE_API_TOKEN` (protected
  GitHub Environment secret) and `CLOUDFLARE_ACCOUNT_ID` / `WORKER_SMOKE_URL` /
  `WORKER_SMOKE_ROOT_DOMAIN` (environment variables) at deploy time only; `wrangler.toml`
  contains no account/zone id and no token. ESLint `no-restricted-imports` and
  `tests/unit/cloudflare/import-boundary.test.ts` block `src/` from importing
  `supabase/functions/_shared/`.
- Local Supabase runs on non-default ports (`54421` API, `54422` DB, `54424` Mailpit) to
  avoid colliding with other local Supabase stacks; `config.toml` sets the auth redirect
  allow-list (`localhost:5173`, `127.0.0.1:5173`, `127.0.0.1:4173`), disables email
  confirmation locally, and raises local auth rate limits for repeated test runs.

---

## 5. Work completed, step by step

### Step 1.1 — Application foundation

- Vite + React 19 + TypeScript SPA managed with pnpm; Node pinned in `.nvmrc` and
  `engines`; `packageManager: pnpm@12.27.0`.
- Strict TypeScript (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`,
  `noUnusedLocals/Parameters`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`),
  `@/*` alias to `src/`.
- Folder structure: `src/app`, `src/features`, `src/components/ui`, `src/lib`,
  `src/config`, `src/routes`, `tests/unit`, `tests/e2e`.
- React Router: public landing `/`, dashboard layout `/dashboard`, 404 `*`, router
  `errorElement`; global `ErrorBoundary` with "Try again" + home link.
- TanStack Query provider with documented defaults (`staleTime` 30s, `gcTime` 5min,
  one retry for queries, no retry for mutations, no focus refetch).
- React Hook Form + Zod installed; Zod initially used only for environment validation.
- Dark-first CSS-variable design tokens mapped into Tailwind v4 theme tokens; restrained
  glassmorphism; visible focus; skip link; reduced-motion support; mobile-first from 360px.
- Dashboard shell with desktop sidebar and keyboard-accessible mobile drawer (focus trap,
  Escape to close, focus restore); unbuilt nav items disabled with "Coming soon" badges.
- Tests: env schema, routing/404, error boundary, config error screen, mobile drawer;
  Playwright landing/dashboard/404 including 360px overflow checks.
- Docs: README, `docs/ARCHITECTURE.md`, `docs/PROGRESS.md`.

### Step 1.1b — Public-repo safety audit and first push

- Audited git history: only `.env.example` tracked, no secrets/keys/private-key material,
  no local machine paths or cross-project references in tracked files.
- Added `AGENTS.md` (standing rules: check → e2e → commit → push; no force push; no
  secrets; reports include pushed SHA) and replaced a test fixture named like a
  credential with a neutral placeholder.
- Initialised the local repository, created remote `origin`
  (`https://github.com/shojbahmed330/subdomain.git`) and pushed `main`.

### Step 1.2 — Supabase control-plane foundation

- `supabase/config.toml` for local development (Studio disabled due to flaky Windows
  health check; Storage/Realtime/Analytics/Edge Runtime disabled; services: Postgres,
  Auth, PostgREST, Mailpit).
- Migration `20261214120000_create_profiles.sql`:
  - `public.profiles` 1:1 with `auth.users` (cascade delete), table/column comments,
    `set_updated_at()` BEFORE UPDATE trigger.
  - `handle_new_user()` `security definer` trigger creating the profile row
    (`on conflict do nothing`), execute revoked from `public`/`anon`/`authenticated`.
  - RLS enabled; policies `profiles_select_own` and `profiles_update_own`
    (`using (auth.uid() = id)`, UPDATE also `with check`); no INSERT/DELETE policy;
    explicit `revoke`/`grant` (authenticated SELECT/UPDATE only, anon nothing).
- Generated `src/types/database.ts` committed; regeneration documented (`pnpm supabase:types`).
- Typed browser client `src/lib/supabase/client.ts`: lazy memoised
  `SupabaseClient<Database>`, public anon key only, explicit warning that service_role
  belongs server-side; `src/features/profile/api.ts` typed helpers + query options.
- Environment validation extended with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
  (including rejection of `service_role` JWT payload and `sb_secret_*` prefix).
- `scripts/verify-rls.mjs` + `pnpm verify:rls`: 13 checks against the real local stack
  (trigger-created rows, cross-user SELECT/UPDATE/DELETE/INSERT rejection, ownership
  transfer blocked, anonymous access denied).
- Unit tests extended (39 at that point).

### Step 1.3 — Authentication

- `src/features/auth/api.ts` — the only module calling `supabase.auth`: `signUp`
  (emailRedirectTo from `VITE_DASHBOARD_URL`), `signIn`, `signOut`, `resetPassword`
  (redirect to `/auth/callback?next=/reset-password`), `updatePassword`, `getSession`,
  `onAuthStateChange`, `exchangeCodeForSession`; all errors mapped to static messages.
- Zod schemas (`signInSchema`, `signUpSchema`, `resetPasswordSchema`,
  `updatePasswordSchema`) used with React Hook Form + `zodResolver`.
- `AuthProvider` (inside `QueryClientProvider`, outside the router) loads the session,
  subscribes to auth changes, exposes `user`, `session`, `isLoading`, `signIn`, `signUp`,
  `signOut`, `resetPassword`; session kept in memory only, never logged.
- `ProtectedRoute` wrapping `/dashboard`: loading state, redirect to `/login` with
  `location.state.from` preserved, renders children for signed-in users.
- Pages: `/login`, `/signup` (check-your-email branch when confirmation required),
  `/forgot-password` (generic confirmation, no account enumeration), `/reset-password`
  (requires recovery session, else redirects to `/forgot-password`), `/auth/callback`
  (PKCE code exchange, validated safe `next`).
- Dashboard account block (`DashboardAccount`) shows signed-in email and sign-out
  (clears session, full navigation to `/`); landing page gained Sign in / Get started.
- Supabase redirect allow-list and local Mailpit configured; local email confirmation
  stayed disabled so e2e sign-up signs in immediately.
- Tests: auth schemas, API error mapping, AuthProvider, ProtectedRoute, auth pages,
  redirect safety, mobile drawer; Playwright `auth.spec.ts` with real local Supabase
  (sign-up creates profile via trigger, sign-in/wrong password/sign-out, forgot password,
  reset guard, callback errors, 360px flows). Result: 39 → 106 unit tests, 19 e2e tests.

### Step 1.4 — CI pipeline

- `.github/workflows/ci.yml`: triggers on push to `main` and `pull_request` targeting
  `main`; `permissions: contents: read`; concurrency per ref with cancel-in-progress;
  single sequential `ci` job (30-minute timeout) so the local Supabase stack starts once.
- Steps: checkout → `pnpm/action-setup@v4` (`12.27.0`) → `actions/setup-node@v4`
  (`node-version-file: .nvmrc`, `cache: pnpm`) → `pnpm install --frozen-lockfile` →
  `pnpm check` → `supabase/setup-cli@v1` (`3.6.0`) → `supabase start` (10-min timeout,
  output captured and printed only on failure, REST health poll on port 54421) →
  `supabase db reset --no-seed` → `playwright install --with-deps chromium` →
  `pnpm test:e2e` → `pnpm verify:rls` → `pnpm verify:tenancy` → upload
  `playwright-report/` + `test-results/` on failure (14-day retention) →
  `supabase stop --no-backup` whenever the stack was started.
- No secrets referenced; safe for fork PRs (`pull_request`, never `pull_request_target`).
- Branch protection is documented as a manual one-time GitHub setting (require `ci`).
- Verified green runs: `49364110778` (workflow addition), `49364707418` (docs update).

### Step 2.1 — Tenancy schema, RLS and RBAC

Migration `20261215090000_create_tenancy.sql` (profiles migration untouched):

- Tables (all commented, RLS enabled, explicit grants):
  - `organizations`: `id`, `name`, `slug` (unique, URL-safe CHECK), `is_personal`,
    timestamps (`set_updated_at` trigger).
  - `organization_members`: unique `(organization_id, user_id)`, role CHECK
    `('owner','admin','member')`, indexes on both FKs, `set_updated_at` trigger.
  - `invitations`: role CHECK `('admin','member')`, 64-char hex `token` from
    `extensions.gen_random_bytes(32)`, `expires_at` default `now() + 7 days`,
    partial unique index on `(organization_id, lower(email)) where accepted_at is null`,
    index on `lower(email)`.
  - `platform_admins`: `user_id` PK, `granted_at`; privileges revoked from
    `public`/`anon`/`authenticated`; RLS enabled with no policies.
- Helper functions `is_org_member(uuid)` and `is_org_admin(uuid)`: SQL, stable,
  security definer, `search_path = ''`, execute only for `authenticated`; used by
  policies to avoid recursive self-reference on `organization_members`.
- Signup trigger `handle_new_user()` extended: profile row (unchanged) plus idempotent
  personal organization (`ensure_personal_organization`): name from full name / email
  local part / "Personal", slug = slugified base + first 8 hex of user id, retried with
  random suffix on slug conflicts, owner membership `on conflict do nothing`; failures are
  caught and logged via `RAISE WARNING` so signup still succeeds.
- `handle_new_organization()` AFTER INSERT trigger: creator of a team organization becomes
  owner.
- `enforce_organization_members_integrity` trigger: only owners grant/change/remove
  ownership roles; membership identity columns immutable; last owner cannot be demoted or
  removed (cascades from `organizations`/`auth.users` allowed); trusted SQL/service_role
  sessions keep the last-owner invariant but bypass actor checks.
- `enforce_invitation_update` trigger: invitee updates restricted to `accepted_at`
  (prevents role self-upgrade while accepting); admins may update/revoke.
- Policies: organizations SELECT member / INSERT authenticated with
  `is_personal = false` / UPDATE owner-or-admin / no DELETE; organization_members SELECT
  same-org member / INSERT, UPDATE, DELETE owner-or-admin; invitations SELECT
  admin-or-email-match, INSERT admin with `invited_by = auth.uid()`, UPDATE admin or
  pending invitee with check.
- `scripts/verify-tenancy-rls.mjs` + `pnpm verify:tenancy` (51 checks at this step);
  CI step added after `verify:rls`. Unit tests unchanged (106). Known gap left at the time:
  accepting an invitation only stamped `accepted_at`.

### Step 2.2 — Organization/team UI, API layer and invitation acceptance

Migration `20261215120000_add_accept_invitation_rpc.sql`:

- `public.accept_invitation(p_token text) returns uuid`: security definer,
  `search_path = ''`, execute only for `authenticated`. Looks up invitation by token,
  raises distinct errors for not found / already accepted / expired / email mismatch
  (email from the caller's JWT, never client input), inserts `organization_members`
  (`on conflict do nothing`), stamps `accepted_at`, returns organization id.
- `public.get_invitation_preview(p_token text)`: stable security definer, granted to
  `anon, authenticated`; returns limited token-scoped details (organization name, role,
  inviter email, expiry/`is_expired`, `accepted_at`, `is_member`) for the public invitation
  page; never returns invitee email or tokens.
- `public.list_organization_members(p_org_id uuid)`: member-only RPC returning member
  profile email/full_name + role (profiles RLS still exposes only own profile).
- New `invitations` DELETE policy + grant for owners/admins (used by revoke).
- Fixed `ensure_personal_organization` slug bug: base is now trimmed after truncation so
  email local parts whose 25th character is `-` no longer create `--` slugs that failed
  the slug CHECK and skipped personal organization creation (signup warning logged,
  signup still succeeded).

Frontend:

- `src/features/organizations/api.ts`: `listMyOrganizations`, `getOrganization`,
  `createOrganization` (URL-safe slug with random suffix, retry on `23505`, INSERT without
  RETURNING then SELECT because the owner trigger runs after), `listMembers`,
  `updateMemberRole`, `removeMember`, `createInvitation` (returns row incl. token once),
  `listInvitations` (never selects tokens), `revokeInvitation`, `acceptInvitation`,
  `getInvitationPreview`, `buildInvitationUrl`; typed `{ ok, data } | { ok, error }`
  results with mapped user-facing errors; TanStack Query options helpers.
- `schemas.ts`: `createOrganizationSchema`, `inviteMemberSchema`, `updateRoleSchema`.
- `OrganizationProvider` mounted in `AppProviders` inside `AuthProvider`; loads
  memberships when signed in, falls back stored id → personal org → first org, exposes
  `switchOrganization` / `refreshOrganizations`; active id persisted in localStorage.
- `OrganizationSwitcher`: sidebar + mobile drawer disclosure popover with role badges,
  Escape/focus handling, inline "Create organization" form with error display.
- `TeamPage` (`/dashboard/team`): organization name, viewer role, members with role
  badges and RBAC-aware controls — owners get full member/admin/owner roles + remove (last
  owner controls disabled), admins get member/admin roles + remove only on non-owner rows
  and no owner controls, members get read-only list + "Only admins can invite members";
  invite form shows the invite link from `VITE_DASHBOARD_URL` with copy button; pending
  invitations list with revoke.
- `InvitationPage` (`/invitations/:token`, public): token in path, details for anonymous
  visitors, "Sign in to accept" / "Create account" preserving the invitation path in
  `location.state.from`; authenticated pending users accept via RPC → refresh → switch →
  `/dashboard`; already-member state with "Open organization"; accepted / expired /
  unavailable states with dashboard link.
- `SignupPage` now honours `location.state.from` like `LoginPage`; nav gained enabled
  **Team** link; overview showed active org + role.
- Unit tests: schemas, API/error mapping, provider, switcher, team page, invitation page
  (`tests/unit/organizations/`), reaching **193 unit tests** together with Step 2.3;
  `verify:tenancy` extended by 15 checks (66 total); Playwright `team.spec.ts` added
  (full invite → accept flow with two users + membership row assertion, owner/admin/member
  RBAC views, promote member) reaching **23 e2e tests**.

### Step 2.3 — Dashboard shell context and permission-aware UI

No database changes.

- `ActiveOrganizationSummary` under the switcher in the desktop sidebar and mobile drawer:
  active organization name + "Your role" badge; neutral "Loading organization…"
  placeholder; retryable error alert; zero-organization note (no invented organizations).
- `OrganizationProvider` changes: active id persisted under per-user key
  `livocal:active-org-id:<userId>`; legacy unscoped `livocal:active-org-id` removed on
  load; `switchOrganization(orgId)` returns boolean and on unknown id records a mapped
  error (`That organization is no longer available for your account. Try refreshing.`)
  while keeping the previous active organization; successful switch clears the error and
  drops cached organization-scoped queries (`['organizations', ...]`).
- `DashboardOverview` rewritten as organization-scoped: active organization name + viewer
  role, clearly marked static placeholder ("Placeholder — no workspace data exists yet.",
  "Nothing on this page is simulated data."), shortcut link "Manage members" to
  `/dashboard/team`, and disabled "Coming soon" rows for Sites/Domains/Deploys/Billing.
  Removed the earlier "Active configuration" and phase-note blocks; no counts or metrics.
- `TeamPage` split into a route wrapper (loading / error + retry / zero-organization
  states) and `TeamContent` keyed by organization id so local state (errors, created
  invite link, form) resets when switching organizations.
- `OrganizationSwitcher` shows "No organizations yet." when the list is empty; create form
  remains available.
- Permission-aware navigation: Overview and Team are live links for all roles (Team page
  is read-only for members); disabled items stay inert; the shell renders no admin-only
  controls.
- Tests: new `tests/unit/dashboard/DashboardOverview.test.tsx`,
  `tests/unit/dashboard/DashboardLayout.test.tsx`; expanded provider/switcher/team tests
  (per-user storage, legacy key removal, switch failure, cache clearing, stateful switcher
  update, zero-org/loading/error states) → **20 files / 193 unit tests**.
- New Playwright `tests/e2e/dashboard-context.spec.ts`: personal org name + owner role in
  shell/overview; create second org via switcher, verify shell/overview update, reload
  persistence (per-user), switch back; already-member invitation "Open organization" lands
  on `/dashboard` with the joined org active. Total e2e: **26 tests**.
- Green CI run on the pushed commit: `49396899960`.

### Step 2.4 — Plans, plan limits and audit logging

No frontend changes; no payment/billing code (Phase 11). Pipeline unchanged (CI runs the
extended `verify:tenancy` step).

- Migration `20261215130000_add_plans_limits_audit.sql` (earlier three migrations
  untouched):
  - `public.plans` (text slug PK, name, description, monthly/yearly cents in USD, currency,
    `is_active`, `sort_order`, timestamps, `set_updated_at` trigger) seeded idempotently
    with `free` (price 0), `starter`, `pro`, `business` (sort order 1-4); prices and limits
    are placeholders configurable in the tables.
  - `public.plan_limits` (FK `plan_id` cascade, `limit_key`, `limit_value`, composite PK,
    `set_updated_at` trigger) seeded with `subdomains`/`websites`/`storage_mb`/
    `deployments_per_month`/`custom_domains`: free 1/1/100/5/0, starter 3/3/1000/30/1,
    pro 10/10/5000/200/5, business -1/-1/50000/-1/-1 (-1 = unlimited).
  - Both tables: RLS enabled with `SELECT using (true)` for `anon` and `authenticated`;
    SELECT granted to `anon`/`authenticated`; no write grants/policies (service_role only).
  - `organizations` gained `plan_id` (text NOT NULL default `free`, FK → `plans.id`),
    `plan_started_at` (NOT NULL default `now()`), `plan_expires_at` (nullable); existing
    organizations backfilled to `free` by the column default. The
    `organizations_protect_plan` BEFORE INSERT/UPDATE trigger blocks authenticated users
    from inserting on a paid plan or changing any plan column (`service_role` / trusted SQL
    only).
  - `public.audit_logs` (organization cascade, actor set-null on user delete, action,
    target_type, target_id, metadata jsonb, created_at; indexes on
    `(organization_id, created_at desc)` and `(organization_id, action)`), immutable for
    clients; RLS SELECT only for org owners/admins via `is_org_admin`; SELECT granted to
    `authenticated`, no client INSERT/UPDATE/DELETE.
  - `public.record_audit_log(...)` security-definer helper (`search_path = ''`, execute
    revoked from public/anon/authenticated) wraps the insert in `EXCEPTION WHEN OTHERS`
    with `RAISE WARNING` so audit failures never roll back the main operation.
  - Security-definer AFTER triggers record `organization.created` (signup passes the new
    user through `app.audit_actor_user_id`, service_role inserts get NULL actor),
    `member.invited` (actor `invited_by`, metadata `{role}`), `invitation.accepted`
    (`accepted_at` null → set), `invitation.revoked` (AFTER DELETE), `member.role_changed`
    (`{from, to}`), `member.removed` (`{role}`), `plan.changed` (`{from, to}`, system actor
    NULL by default). Metadata never contains emails, tokens or secrets.
  - `public.get_plan_limit(org_id, limit_key)` and
    `public.check_plan_limit(org_id, limit_key, current_count)` security-definer helpers
    (`search_path = ''`) with membership/service_role checks, missing-plan and unknown-key
    configuration errors, `-1` unlimited semantics and `current_count < limit_value`;
    execute granted to `authenticated` and `service_role`.
- `src/types/database.ts` regenerated.
- `scripts/verify-tenancy-rls.mjs` extended with 41 new checks (107 total): plans/limits
  readable by authenticated and anon, write attempts denied, backfill/new-org default
  `free`, seeded limit values for all four plans, `check_plan_limit` boundary/zero/
  unlimited/unknown-key/non-member cases, plan-change protection (update + paid insert),
  all seven audit actions with actor/metadata assertions, metadata email/token scan,
  owner/admin/member/non-member audit read rules, direct audit write denial, and a live
  audit-failure resilience probe with a temporary CHECK constraint (main operation
  succeeds, warning logged, auditing resumes afterwards).
- Unit tests unchanged (193); Playwright unchanged (26). CI green on the pushed commit
  (recorded below).

### Step 3.1 — Cloudflare server-side foundation

Scaffolding only: **no real Cloudflare resources (DNS records, Workers, routes, R2, KV) were
created and no real Cloudflare API call runs in tests or CI.** No database or frontend
changes; no new dependencies.

- `supabase/functions/_shared/env.ts`: Zod validation of `CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_SITES_ROOT_DOMAIN` from
  `process.env` (never `import.meta.env`); exports frozen typed
  `CloudflareServerConfig` via `loadServerEnv()` / `readServerEnv()`; errors name variables
  and rules, never values.
- `supabase/functions/_shared/cloudflare/client.ts`: framework-agnostic (no Supabase
  imports) `CloudflareClient` / `createCloudflareClient` with `verifyToken`, `getZone`,
  `listDnsRecords`, `createDnsRecord`, `updateDnsRecord`, `deleteDnsRecord`; base URL
  `https://api.cloudflare.com/client/v4`; `Authorization: Bearer` + JSON headers; parses
  `{ success, errors, messages, result }`; typed `CloudflareApiError` (status, codes,
  sanitized messages) and `CloudflareRequestError` (`timeout` / `network`); 10 s default
  `AbortController` timeout; token never logged and redacted from error text.
- `wrangler.toml` at repository root (no Worker source yet; Step 3.2 may keep or move
  under `workers/`) with only `name = "subdomain-workers"` and
  `compatibility_date = "2026-12-01"`; no `account_id`, `zone_id`, routes or bindings;
  `.wrangler/` ignored; wrangler devDependency and `cf:verify` deliberately deferred.
- Import boundary: ESLint `no-restricted-imports` for `src/**` plus
  `tests/unit/cloudflare/import-boundary.test.ts` filesystem scan.
- `.env.example`: commented placeholders marked "SERVER-SIDE ONLY — never prefix with
  VITE_". `tsconfig.json` includes `supabase/functions`; ESLint gives Node globals only to
  server/config/test/script files.
- Unit tests `tests/unit/cloudflare/` (3 files, 27 tests, mocked `fetch`): env validation
  happy/error cases without value echo, request URL/headers/body for every client method,
  error envelope codes/messages, token redaction and absence from message/stack, timeout
  abort, network failure, unreadable response, import boundary.
- Docs: `README.md` (server-side vars, `supabase secrets set`, wrangler location, no real
  resources yet), `docs/ARCHITECTURE.md` "10. Cloudflare Base (Phase 3)" (wildcard DNS plan,
  Worker route plan, no-DNS-call-per-subdomain rule, one-level SSL limitation, server-side
  credential rule), `AGENTS.md` Cloudflare rules, `docs/PROGRESS.md`.

### Step 3.2a — Router Worker scaffold (historical)

Source, tests and local dry-run only; no Worker is deployed and no DNS/route exists.

- `workers/router/src/router.ts`: normalises `Host` (case, port, trailing dot); accepts only
  `<label>.<root>`; rejects apex, outside-root, nested, invalid and reserved labels
  (`app`, `api`, `www`, `admin`, `mail`, `dashboard`, `status`, `cdn`, `support`, `billing`)
  and `xn--` punycode; fails closed with `503` when `SITES_ROOT_DOMAIN` is missing/invalid;
  `GET`/`HEAD` only; `/__router/health` JSON; placeholder for valid subdomains; `404`
  otherwise without echoing the host.
- `workers/router/src/index.ts`: Worker default `fetch` export delegating with
  `env.SITES_ROOT_DOMAIN`.
- `wrangler.toml`: `main` points at the Worker; still no account/zone ids, routes or
  bindings. `wrangler` `4.173.1` devDependency; `pnpm worker:dry-run` bundles locally to
  git-ignored `dist-worker/`; `pnpm-workspace.yaml` records approved `esbuild`/`workerd`
  postinstalls.
- `tests/unit/worker/router.test.ts`: 15 Node-environment tests against real
  `Request`/`Response` (host parsing, reserved/nested/invalid labels, health, placeholder,
  404/405/503, HEAD, default export).
- No database, frontend or dependency beyond Wrangler.

### Step 3.2b — Router Worker deployed on `livocal.tech`

- `wrangler.toml`: `name = "subdomain-workers"`, `workers_dev = false`, `[vars]
SITES_ROOT_DOMAIN = "livocal.tech"`, route `*.livocal.tech/*` on `zone_name =
"livocal.tech"`, KV binding `SITES = 26478f2dbf904bc0ab15cd358b68e206`. No account id,
  zone id or token is committed (kept in git-ignored `.env.local`).
- Deployed with Wrangler `4.173.1` to the `livocal.tech` zone. Health response updated to
  `{"ok":true,"service":"router","status":"ok"}`.
- DNS: the zone already had proxied `*.livocal.tech`, apex and `www` A records pointing at
  an unreachable origin (`522`). No new DNS record was created; the proxied wildcard is
  intercepted by the Worker route. Existing DNS-only Resend/DMARC/DKIM records under
  `smartward.livocal.tech` bypass the Worker.
- Live verification: health `200`; unknown host `404`; reserved `api.`/`www.` `404`; apex
  `livocal.tech` unchanged (`522`); manual KV put → `200` placeholder, KV delete → `404`.
- 38 Worker unit tests pass; `pnpm check` green (27 files / 296 tests); no database or
  frontend change.

### Step 3.3 — Worker release pipeline and environment separation (built; approved release pending)

- `wrangler.toml`: top-level production config remains `subdomain-workers` on the
  `livocal.tech` zone; `[env.staging]` defines `subdomain-workers-staging`
  (`workers_dev = true`, explicit `routes = []` overriding Wrangler-inherited top-level
  routes, `SITES_ROOT_DOMAIN = "staging.livocal.tech"`, no production KV namespace id). No
  account id, zone id or token is committed. Creating the staging KV namespace is an
  approval gate; the staging dry-run emits Wrangler's expected warning that top-level
  `kv_namespaces` is not inherited.
- `.github/workflows/worker-release.yml`: no pull-request trigger; `workflow_dispatch`
  (`worker-staging` / `worker-production`, optional `rollback_version_id`) or `worker-v*`
  tag push (production only). `verify` runs `pnpm check` + dry-runs with no credentials and
  enforces the production `worker-v*` tag rule. `deploy` is bound to the protected
  environment expression, uses `CLOUDFLARE_API_TOKEN` (secret) and
  `CLOUDFLARE_ACCOUNT_ID` / `WORKER_SMOKE_URL` / `WORKER_SMOKE_ROOT_DOMAIN` (variables),
  deploys with `wrangler deploy` (`--env staging` for staging) or rolls back with
  `wrangler rollback` after strict UUID validation, captures the Worker Version ID via
  `scripts/worker-version-id.mjs`, records it in the step summary, and runs the smoke script.
- `.github/workflows/ci.yml`: adds `pnpm worker:dry-run` after `pnpm check` (no secrets, no
  deploy; PR CI never deploys). `package.json`: `worker:dry-run:staging`.
- `workers/router/src/smoke-check.ts` + `scripts/worker-smoke.mjs`: GET-only post-deploy
  smoke — `/__router/health` 200 with exact health JSON, `Cache-Control: no-store`,
  `X-Content-Type-Options: nosniff`; host parsing fails closed (reserved `www.<root>` 404
  when base URL is under the root, otherwise outside-root base host 404 for non-health
  paths). Rejects invalid base URL, credentials, root domain and timeout before any
  request; static errors never echo response bodies. Verified end-to-end against local
  `wrangler dev` (health + host-parsing PASS, exit 0).
- `workers/router/src/release-log.ts` + `scripts/worker-version-id.mjs`: extracts the last
  valid `Current Version ID:` / `Worker Version ID:` UUID from captured Wrangler output
  (ANSI/CRLF safe) and prints only the lowercase UUID.
- Tests: `tests/unit/worker/smoke-check.test.ts` (16), `release-log.test.ts` (7),
  `release-config.test.ts` (6 — production/staging isolation, no ids/tokens, dry-run
  scripts, PR CI dry-run without secrets/deploy, workflow protection/rollback/smoke
  shape). Worker suite 75 tests in 5 files; full suite 399 tests in 34 files.
- `docs/RUNBOOKS.md` §3: environments, one-time GitHub Environment setup, release,
  rollback (workflow + manual) and secrets/rotation.
- Not executed (gated): staging KV namespace and staging route creation, GitHub Environment
  configuration, and the first approved release/rollback drill. Production is unchanged
  since Step 3.2b.

### Step 4.1 — Sites and subdomains schema, RLS and plan limits

- Migration `20261215140000_add_sites_subdomains.sql` adds `public.sites` and
  `public.subdomains`: organization-owned, soft-delete status, immutable creator/org/site
  references, generated unique `hostname`, one primary per site, reserved/nested/invalid
  labels rejected, `unique (organization_id, slug)` for sites.
- RLS: members SELECT; owners/admins INSERT/UPDATE; no client DELETE; helper policies use
  `is_org_member` / `is_org_admin`.
- Plan limits: `BEFORE INSERT` triggers call `check_plan_limit(..., 'websites', ...)` and
  `check_plan_limit(..., 'subdomains', ...)` under a per-organization advisory lock. The
  free plan allows one website and one subdomain; disabling a subdomain or soft-deleting a
  site frees the slot.
- Audit: `site.created`, `site.updated`, `site.deleted`, `subdomain.created`,
  `subdomain.updated`, `subdomain.released`, minimal metadata, no emails/tokens.
- `scripts/verify-tenancy-rls.mjs` extended to **133 checks** (26 new): cross-tenant site
  and subdomain isolation, creator spoofing, invalid/reserved/nested labels, duplicate
  hostnames, free-plan limits, quota release, soft delete, audit actions/metadata.

### Step 4.2 — Sites and subdomain API + UI

- `src/features/sites/schemas.ts` — site name, generated slug, subdomain label and reserved
  labels; 17 tests.
- `src/features/sites/api.ts` — typed `listSites`, `getSite`, `createSite`, `updateSite`,
  `listSiteSubdomains`, `createSubdomain`, `releaseSubdomain`; mapped
  `limit_reached`/`conflict`/`not_allowed`/`invalid`/`network`/`unknown` errors;
  organization-scoped query keys/options; 21 tests.
- `/dashboard/sites` — list + create form for owners/admins, member read-only, real
  loading/error/empty states, no fake counts. `/dashboard/sites/:siteId` — details,
  subdomain list, reserve/release, live hostname preview from `VITE_SITES_ROOT_DOMAIN`.
- Navigation enables Sites; Domains/Deploys/Billing remain “Coming soon”; overview adds a
  “Manage sites” shortcut; dashboard/routing tests updated.
- e2e `tests/e2e/sites.spec.ts` — create site, reserve subdomain, reload persistence,
  free-plan limit, back to list. Playwright suite is now **27 tests**.
- No site content/upload/deploy/serving path exists yet; KV and Router lookup are Step 4.3.

### Step 4.3 - KV route contract, Router lookup and server-side sync/rebuild (server path built; staging wiring pending)

- Shared `supabase/functions/_shared/cloudflare/site-route.ts`: `site:<hostname>` key,
  validated record `{organizationId, siteId, hostname, status:'active',
artifactPrefix|null, updatedAt}`, normalization, `parseSiteRoute` fail-closed,
  `syncSiteRoute` idempotent write/delete, `deleteSiteRoute` and `isSiteHostUnderRoot`
  (one-level root-domain check).
- Router Worker reads the `SITES` KV binding (`get`): valid active route → clearly
  marked “route is active” placeholder; missing/malformed → `404`; KV error → `503`; no
  binding → Step 3.2a scaffold. Only published + active pairs produce records. Every
  response is `Cache-Control: no-store`.
- KV namespace `SITES` (`26478f2dbf904bc0ab15cd358b68e206`) created and bound in
  `wrangler.toml`; live put/delete round-trip verified through the deployed Worker.
- Server env now requires `CLOUDFLARE_SITES_KV_NAMESPACE_ID`; `.env.example` adds empty
  placeholders and `DASHBOARD_URL` for CORS.
- Cloudflare client KV methods `putKvValue`, `deleteKvValue`, paginated `listKvKeys`
  (cursor loop, repeated-cursor/page-cap/shape failures, limit 10–1000 validation, token
  redaction); `kv-store.ts` adapts them to the site-route write contract.
- `site-route-sync.ts` (`syncSiteRoutesForSite`) verifies site/organization integrity and
  one-level root-domain membership before any KV write; `site-route-rebuild.ts` plans
  deterministic puts for published+active pairs and deletes for orphan `site:` keys (keys
  outside the prefix untouched), with a dry-run-by-default runner.
- `supabase/functions/sync-site-route/`: `handler.ts` (POST `{siteId}`, Bearer token,
  strict content-type/body-size/JSON-shape checks, static error responses, `no-store`,
  `nosniff`, exact-origin CORS), `gateway.ts` (anon key + caller token only, `/auth/v1/user`
  verification, RLS-scoped site/subdomain reads, `is_org_admin` RBAC, response shape
  validation, timeout), `index.ts` (Deno entry, logs variable names only on config error).
  No `service_role`. Local Edge Runtime is disabled, so the function is not served locally.
- `scripts/rebuild-site-routes.mjs` + `pnpm rebuild:kv` (dry run) / `pnpm rebuild:kv:apply`
  (approval gate): paginated service-role REST snapshot, KV key listing, fail-closed
  validation, prints only mode/counts/key names. Runbook in `docs/RUNBOOKS.md`.
- Tests: 19 site-route tests + 4 Router KV tests (in-memory KV), kv-store, rebuild
  planner/runner, sync handler, sync gateway and expanded client KV tests; full unit suite
  was 31 files / 370 tests at Step 4.3 (34 files / 399 tests after Step 3.3). Worker suite
  was 38 tests at Step 4.3 (75 after Step 3.3).
- Still pending (Step 4.4/staging): deploy `sync-site-route` to hosted Supabase, invoke it
  from the dashboard after site/subdomain mutations with idempotent retries, live
  end-to-end smoke, and R2 content serving (Phase 5). Live KV stays empty until an approved
  `pnpm rebuild:kv:apply`.

### Step 4.4 — Serving integration and limit audit (partial: local proof + reconciliation done; staging e2e pending)

Step 4.4A (local, approval-free portion) is complete and verified locally. The full Step
4.4 staging serving e2e is **not run**: it is blocked on approval-gated hosted staging
(Supabase staging project, Cloudflare staging KV namespace/route, GitHub Environments,
deploying `sync-site-route` and wiring the dashboard to invoke it with idempotent retry on
`502`/`503`) and on Phase 5 R2 content serving. No production or hosted resource was
touched, and no live `pnpm check:kv` / `pnpm rebuild:kv` run was made against real KV.

Local work delivered:

- **Concurrent plan-limit proof (`cb01e3b`):** `scripts/verify-tenancy-rls.mjs` adds three
  checks (133 → 136): two concurrent site inserts in one fresh free-plan organization
  produce exactly one success and one `Plan limit reached for websites` rejection; two
  concurrent subdomain inserts produce one success and one
  `Plan limit reached for subdomains` rejection; concurrent site inserts into two
  different organizations both succeed. This proves the per-organization advisory lock in
  the existing `enforce_site_plan_limit` / `enforce_subdomain_plan_limit` triggers; no
  migration was needed.
- **Read-only `getKvValue` (`42a0f03`):** `CloudflareClient.getKvValue(namespaceId, key)`
  GETs raw KV value text (empty string valid; 404 → `null`; API/transport errors throw typed
  errors with the token redacted; blank namespace/empty key rejected before fetch). 7 new
  mocked tests in `tests/unit/cloudflare/client.test.ts` (25 total in that file).
- **Shared snapshot loader (`f3a35e7`):** `supabase/functions/_shared/cloudflare/site-route-snapshot.ts`
  exports `readSupabaseOperatorConfig` and `loadSiteRouteSnapshot` (keyset pagination, row
  validation, static errors, 10 s timeout, service-role env); `scripts/rebuild-site-routes.mjs`
  now uses it with unchanged output/behaviour. 21 new mocked tests.
- **Reconciliation module (`74666cc`):** `supabase/functions/_shared/cloudflare/site-route-reconcile.ts`
  exports `checkSiteRoutes` (reuses `planSiteRouteRebuild`; reports `activeRoutes`,
  `missingKeys`, `mismatchedKeys`, `orphanKeys`, `checkedValues`, `drift`; reads only
  desired active keys; ignores keys outside `site:`; key names/counts only, never values).
  9 new mocked tests.
- **Read-only CLI + runbook (`c12006e`):** `scripts/check-site-routes.mjs` + `pnpm check:kv`
  loads the Postgres snapshot, lists `site:` keys, compares active route values via
  `getKvValue`, and prints `Mode: check`, counts and key names only
  (`missing`/`mismatch`/`orphan`); exit `0` clean (`No route drift detected.`) / `1` drift
  or failure; no KV writes, no DNS calls, no values/tokens/service-role key/response
  bodies. `docs/RUNBOOKS.md` §1 adds "Drift / orphan check" (read-only nature, required env,
  finding meanings, exit codes, hosted read approval, remediation through the existing
  dry-run → approved `apply` flow).
- **Housekeeping/docs:** `.superpowers` added to `.prettierignore`; `docs/RUNBOOKS.md` §1
  wording strengthened — production databases are never accessed or modified. Reads
  (dry run/check) and writes (apply) against hosted targets — including non-production
  Supabase projects and Cloudflare accounts/KV namespaces — require explicit human
  approval of the exact target; production Cloudflare resources require explicit human
  approval. `README`, `AGENTS`, `ARCHITECTURE`, `PROGRESS`, `ROADMAP`, this report and
  the plan checkboxes updated.

Verification (final deferred-minor hardening; results recorded in the §1 verification
snapshot):
`pnpm check` green with **37 files / 443 unit tests** (36 / 436 before hardening),
**27 Playwright**
tests, **13/13** profile RLS, **136/136** tenancy checks (133 + 3 concurrency),
`pnpm worker:dry-run` and `pnpm worker:dry-run:staging` exit 0,
`node scripts/check-site-routes.mjs --help` exit 0. All tests are local/mocked.

**Deferred-minor hardening (Step 4.4A follow-up):** shared fetch/timeout/error helpers in
`CloudflareClient` (timeout now covers body reads; `getKvValue` body-read timeout maps to
`CloudflareRequestError`; `Accept: text/plain` and redaction assertions added); snapshot
loader uses an explicit fetch outcome (no throw/undefined conflation) and tests default
fetch, `MAX_PAGES` overflow and the exact 10 s timeout; reconciliation reads use bounded
concurrency 8 while preserving deterministic key order and tests derive canonical values
via `buildSiteRoute`/`serializeSiteRoute` plus custom prefix forwarding; `verify-tenancy`
concurrency details report precondition errors and share an org bootstrap helper; the
`check:kv` output/exit-code formatter has automated tests. Totals: **37 files / 443 tests**
(+7; Cloudflare suite 10 files / 137 tests), 136/136 tenancy, 27 e2e, 13/13 RLS.

Not run / still pending: full staging e2e (create org/site/subdomain → publish fixture →
request hostname → correct content; switch tenant → no leakage) and live staging
reconciliation evidence (`pnpm rebuild:kv` dry-run + `pnpm check:kv` against an approved
staging target). Live KV stays empty until an approved apply or staging wiring.

---

## 6. Database summary (control plane)

**Migrations (in order):**

1. `supabase/migrations/20261214120000_create_profiles.sql` — `profiles` + triggers + RLS.
2. `supabase/migrations/20261215090000_create_tenancy.sql` — tenancy tables, helpers,
   RBAC triggers, RLS, personal-organization provisioning.
3. `supabase/migrations/20261215120000_add_accept_invitation_rpc.sql` — invitation
   acceptance/preview RPCs, member-list RPC, invitation delete policy, slug fix.
4. `supabase/migrations/20261215130000_add_plans_limits_audit.sql` — `plans` /
   `plan_limits` (seeded), organization plan columns + protection trigger, `audit_logs` +
   audit triggers/helper, `check_plan_limit` / `get_plan_limit`.
5. `supabase/migrations/20261215140000_add_sites_subdomains.sql` — `sites` + `subdomains`,
   RLS, plan-limit and integrity triggers, site/subdomain audit actions.

All migrations are idempotent (`if not exists`, `create or replace`, `drop … if exists`)
and replayed from scratch in CI with `supabase db reset --no-seed`.

**Tables / grants:**

| Table                  | RLS                                                                                                                  | authenticated privileges                | Notes                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `profiles`             | SELECT/UPDATE own row (`auth.uid() = id`)                                                                            | SELECT, UPDATE                          | No INSERT/DELETE policies; created by signup trigger, cascades from `auth.users`                                  |
| `organizations`        | SELECT member, INSERT authenticated (`is_personal = false`), UPDATE owner/admin, no DELETE                           | SELECT, INSERT, UPDATE                  | Creator becomes owner via AFTER INSERT trigger; `INSERT ... RETURNING` fails SELECT policy, so insert then select |
| `organization_members` | SELECT same-org member, INSERT/UPDATE/DELETE owner/admin + integrity trigger                                         | SELECT, INSERT, UPDATE, DELETE          | RBAC + last-owner protection enforced by trigger                                                                  |
| `invitations`          | SELECT admin or email match, INSERT admin (`invited_by = auth.uid()`), UPDATE admin or pending invitee, DELETE admin | SELECT, INSERT, UPDATE, DELETE          | Partial unique index for pending invites; invitee update trigger freezes other columns                            |
| `platform_admins`      | RLS enabled, **no policies**                                                                                         | none (privileges revoked; anon revoked) | Service role/postgres only                                                                                        |
| `plans`                | SELECT for `anon` + `authenticated` (`using (true)`)                                                                 | SELECT (and anon SELECT)                | Reference data seeded with free/starter/pro/business (placeholders, configurable)                                 |
| `plan_limits`          | SELECT for `anon` + `authenticated` (`using (true)`)                                                                 | SELECT (and anon SELECT)                | Per-plan limits per key; -1 = unlimited                                                                           |
| `audit_logs`           | SELECT owner/admin via `is_org_admin(organization_id)`                                                               | SELECT only                             | Immutable; written by security-definer triggers via `record_audit_log`; never stores emails/tokens/secrets        |
| `sites`                | SELECT member, INSERT/UPDATE admin, no DELETE                                                                        | SELECT, INSERT, UPDATE                  | Org-owned; soft delete via status; plan-limit trigger (`websites`) under advisory lock; creator/org immutable     |
| `subdomains`           | SELECT member, INSERT/UPDATE admin, no DELETE                                                                        | SELECT, INSERT, UPDATE                  | One-level label + root_domain → unique hostname; plan-limit trigger (`subdomains`); disable/release frees quota   |

`organizations` also carries `plan_id` (default `free`), `plan_started_at` and
`plan_expires_at`; the `organizations_protect_plan` trigger blocks authenticated users
from changing them.

**SQL functions:** `set_updated_at`, `handle_new_user`, `ensure_personal_organization`,
`handle_new_organization`, `enforce_organization_members_integrity`,
`enforce_invitation_update`, `is_org_member`, `is_org_admin`, `accept_invitation`,
`get_invitation_preview`, `list_organization_members`, `record_audit_log`,
`audit_organizations_change`, `audit_organization_members_change`,
`audit_invitations_change`, `protect_organization_plan_columns`, `get_plan_limit`,
`check_plan_limit`, `enforce_site_integrity`, `enforce_subdomain_integrity`,
`enforce_site_plan_limit`, `enforce_subdomain_plan_limit`, `audit_sites_change`,
`audit_subdomains_change` — all trigger/security-definer functions use `search_path = ''`;
execute is revoked from `public`/`anon` unless explicitly needed (`is_org_*` for
`authenticated`; preview for `anon, authenticated`; accept/member list/plan-limit
functions for `authenticated` and `service_role`).

**Verification scripts:**

- `scripts/verify-rls.mjs` (13 checks): profile isolation, trigger-created rows, blocked
  cross-user SELECT/UPDATE/DELETE/INSERT, blocked ownership transfer, anonymous denial.
- `scripts/verify-tenancy-rls.mjs` (136 checks): personal org creation/idempotency, cross-tenant isolation, team org creation/owner trigger, member/admin/owner RBAC, last-owner
  protection, invitation rules (token format, pending uniqueness, `invited_by` spoofing,
  email-match visibility, invitee accept restrictions), platform_admins
  unreachable, `accept_invitation` happy path + wrong email / invalid token / expired /
  already-accepted rejections + membership row creation, `get_invitation_preview`
  (details for token, empty for unknown token, `is_member` after accept),
  `list_organization_members` (member allowed, non-member rejected), plans/plan_limits
  read/write rules and seeds, organization plan default/backfill/protection, plan-limit
  RPC boundary/unlimited/unknown-key/non-member cases, all seven organization audit actions
  with actor
  and metadata checks, audit-log read rules, direct audit write denial, metadata
  email/token scan and a live audit-failure resilience probe; sites/subdomains:
  cross-tenant isolation, creator spoofing, reserved/nested labels, duplicate hostnames,
  free-plan limits (`websites`/`subdomains`), quota release, soft delete, audit actions;
  concurrency proof (Step 4.4A): concurrent site inserts in one organization yield one
  success + one limit rejection, concurrent subdomain inserts the same, and concurrent
  inserts in different organizations both succeed.

---

## 7. Application routes and providers

**Routes:**

| Path                       | Access                    | Purpose                                                                  |
| -------------------------- | ------------------------- | ------------------------------------------------------------------------ |
| `/`                        | Public                    | Landing page with Sign in / Get started, roadmap, warnings               |
| `/login`                   | Public                    | Email/password sign-in; honours `state.from`                             |
| `/signup`                  | Public                    | Email/password/confirm sign-up; honours `state.from`                     |
| `/forgot-password`         | Public                    | Reset request with generic confirmation                                  |
| `/reset-password`          | Public + recovery session | Choose new password; redirects to `/forgot-password` without session     |
| `/auth/callback`           | Public                    | PKCE code exchange; safe `next` redirect                                 |
| `/invitations/:token`      | Public                    | Invitation details, sign-in/up prompt, accept or "Open organization"     |
| `/dashboard`               | Protected                 | Overview: active org name/role, placeholder, shortcuts, coming-soon list |
| `/dashboard/team`          | Protected                 | Members, roles, invitations (RBAC-aware)                                 |
| `/dashboard/sites`         | Protected                 | Organization sites list + create form (owners/admins)                    |
| `/dashboard/sites/:siteId` | Protected                 | Site details, subdomains, reserve/release                                |
| `*`                        | Public                    | 404 page                                                                 |

**Provider tree:** `ErrorBoundary` → `AppConfigProvider` → `AppProviders`
(`QueryClientProvider` → `AuthProvider` → `OrganizationProvider`) → `RouterProvider`.
`OrganizationProvider` fetches only when authenticated.

**State & caching rules:** auth session in memory (supabase-js persistence);
active organization id only in user-scoped localStorage; organization-scoped TanStack
Query keys are `['organizations', orgId, 'members'|'invitations']` (plus
`['invitations','preview',token]`); switching organization clears `['organizations', ...]`
cache entries; mutations invalidate the affected org queries and refresh organizations.

---

## 8. Security posture (as implemented)

- No secrets or `.env` files committed; only `.env.example` with empty placeholders
  (Cloudflare and operator variables are server-side placeholders only). Local values live
  in git-ignored `.env.local` (`.env.*` ignored); `.dev.vars*` is also ignored.
- Cloudflare credentials are server-side only (`process.env` in Edge Functions/Workers,
  `supabase secrets set` for deployed functions); never `VITE_`, never imported into
  `src/` (ESLint `no-restricted-imports` + unit test import-boundary scan), never logged
  (the API client redacts the token from error text). The `sync-site-route` Edge Function
  source is built and unit-tested (mocked fetch) but not deployed; no real Cloudflare API
  calls in tests/CI.
- `VITE_*` values are public and Zod-validated; `service_role`/`sb_secret_*` keys are
  rejected before startup with static messages; the client uses only the anon/publishable
  key. No `service_role` in the browser app, Edge Function, tests or CI; only the
  operator-only rebuild/check CLIs (`scripts/rebuild-site-routes.mjs`,
  `scripts/check-site-routes.mjs`) read `SUPABASE_SERVICE_ROLE_KEY` server-side from the
  git-ignored env and never print it.
- **Read-only KV drift check (Step 4.4A):** `pnpm check:kv` (`scripts/check-site-routes.mjs` +
  `site-route-reconcile.ts`) only lists `site:` keys and reads active route values with
  `getKvValue` (GET); it never writes KV, calls DNS or prints KV values, tokens,
  service-role keys or response bodies — output is mode, counts and key names only, exit
  `0` clean / `1` drift or error. Production databases are never accessed or modified.
  Reads (dry run/check) and writes (apply) against hosted targets — including
  non-production Supabase projects and Cloudflare accounts/KV namespaces — require explicit
  human approval of the exact target; production Cloudflare resources require explicit
  human approval. `getKvValue` redacts the token from errors and throws typed errors for
  API/transport failures.
- `sync-site-route` uses the public anon key plus the caller's access token only, so RLS
  scopes site/subdomain reads and `is_org_admin` enforces owner/admin RBAC. It rejects
  cross-site/organization rows and hostnames outside `CLOUDFLARE_SITES_ROOT_DOMAIN` before
  any KV write; values are always derived from current database rows, never request input
  beyond `siteId`. Errors are static and cached `no-store`.
- Worker releases (`worker-release.yml`, Step 3.3) run only via manual dispatch or a
  `worker-v*` tag; production releases require a `worker-v*` tag and the deploy job is bound
  to a protected GitHub Environment (`worker-staging` / `worker-production`, reviewer
  approval + environment secrets/variables). Pull-request CI runs `pnpm worker:dry-run` only
  with no Cloudflare credentials and never deploys. `wrangler.toml` holds no account/zone
  id or token; the token/account id reach Wrangler as process environment variables, never
  command-line arguments, and Wrangler output is captured to a temp file from which only the
  version UUID is extracted. `[env.staging]` sets `routes = []` and never references the
  production KV namespace id, so a staging deploy cannot take `livocal.tech` traffic.
  `worker-smoke.mjs` sends GET requests only and prints static failure messages;
  `worker-version-id.mjs` prints only the version UUID. Rollback is traffic-only
  (`wrangler rollback` to a recorded version; KV/bindings/secrets are not reverted) and is
  documented in `docs/RUNBOOKS.md` §3.
- Tenant isolation enforced by Postgres RLS and triggers/RPCs, verified by
  `pnpm verify:rls` and `pnpm verify:tenancy` locally and in CI.
- All Supabase Auth calls go through `src/features/auth/api.ts`; all
  organization/member/invitation calls go through `src/features/organizations/api.ts`;
  components never call `supabase.auth`, `supabase.from`, or `supabase.rpc` directly.
- Raw Supabase/trigger error messages are mapped to static user-facing strings; error
  screens never echo supplied values.
- Invitation tokens are 64-char hex random values passed as path segments
  (`/invitations/:token`), never logged, never placed in query strings; analytics must
  exclude `/invitations/*`.
- Sign-out clears the session and performs a full navigation; active organization selection
  is stored per user id.
- No `dangerouslySetInnerHTML`; no skipped tests; no `eslint-disable`/`@ts-ignore` hacks.

---

## 9. Testing and CI details

- **Unit/integration (Vitest + React Testing Library, jsdom):** 37 files / 443 tests - env
  schema, routing, error boundary, config error screen, mobile drawer, auth schemas/API/
  provider/guards/pages/redirects, organizations schemas/API/error mapping/provider/
  switcher/team page/invitation page, dashboard overview/shell, sites schemas/API/slug
  generation, Cloudflare server env validation (incl. KV namespace id), Cloudflare API
  client (mocked fetch; DNS + KV put/get/delete/list pagination/limits/redaction; 7 new
  `getKvValue` tests), site-route KV contract/sync/delete/root check, KV store adapter,
  rebuild planner/applier/runner, shared operator snapshot loader (23 tests, default fetch,
  page limit, timeout), read-only reconciliation module (11 tests incl. bounded read
  concurrency/prefix/canonical fixtures), drift-check output formatter (2 tests),
  `sync-site-route` handler and gateway (mocked deps/fetch), Router Worker host/KV tests
  (Node environment), Worker smoke checks (mocked fetch), release-log parsing, release
  configuration invariants (staging isolation, no ids/tokens, PR dry-run only, protected
  workflow/rollback shape) and the server-side import boundary. Cloudflare test directory
  is 10 files / 137 tests.
- **E2E (Playwright, Chromium, real local Supabase):** 27 tests across `landing`,
  `dashboard` (desktop + 360px mobile keyboard drawer and overflow), `not-found`,
  `auth` (sign-up/sign-in/wrong password/sign-out/forgot/reset guard/callback/360px),
  `team` (create org/invite/accept with two users + membership assertion, owner/admin/
  member RBAC, promote member), `dashboard-context` (personal org/role, switcher create +
  switch + reload persistence, already-member "Open organization") and `sites` (create
  site, reserve subdomain, reload, free-plan limit, list).
- **Local prerequisites:** Docker + `pnpm supabase:start` before `pnpm test:e2e`,
  `pnpm verify:rls`, `pnpm verify:tenancy`; Playwright browsers installed once via
  `pnpm exec playwright install chromium`.
- **CI (`.github/workflows/ci.yml`):** push/PR to `main`, single sequential `ci` job;
  frozen install, `pnpm check`, `pnpm worker:dry-run` (no Cloudflare credentials, no
  deploy), pinned Supabase CLI `3.6.0`, local stack + health poll, `db reset --no-seed`,
  Chromium install, `pnpm test:e2e`, `pnpm verify:rls`, `pnpm verify:tenancy`; failure
  artifact upload; always stop Supabase; no secrets; safe for fork PRs.
  `.github/workflows/worker-release.yml` is separate (manual/tag-only, protected
  environments, smoke + rollback; no pull-request trigger).
- **CI runs successfully verified:** `49364110778`, `49364707418`, `49378841980`,
  `49388269880`, `49396899960`, `50515883525`, `50518703330`, `50525708640`,
  `50526089940`, `50532388702`, `50550227736`, `50614058298` — all conclusion **success** on their
  respective commits (`50515883525` domain rename, `50518703330` Step 3.2b,
  `50525708640` Step 4.3b, `50526089940` Step 4.3b docs follow-up, `50532388702` Step 3.3,
  `50550227736` Step 4.4A, `50614058298` Step 4.4A deferred-minor hardening; the first
  attempt of `50532388702` hit a transient GitHub runner
  port 54422 conflict during `supabase start`, and its rerun passed all steps).

---

## 10. Commit history

| Commit             | Date       | Message                                                                                   |
| ------------------ | ---------- | ----------------------------------------------------------------------------------------- |
| `c5566ca`          | 2026-12-14 | feat: phase 1 step 1.1 application foundation                                             |
| `cba4616`          | 2026-12-14 | docs: record step 1.1 verification evidence and normalise line endings                    |
| `6aade36`          | 2026-12-14 | refactor: resolve home route from path constants                                          |
| `544f52c`          | 2026-12-14 | chore: add agent operating rules and de-risk public test fixture                          |
| `1d84032`          | 2026-12-14 | fix: remove local path from agent rules                                                   |
| `ffc6c77`          | 2026-12-14 | feat(control-plane): add supabase profiles schema, rls, generated types and typed client  |
| `261cc22`          | 2026-12-15 | feat(auth): add supabase auth flows and protect the dashboard                             |
| `2bddc9e`          | 2026-12-15 | ci: add github actions pipeline with local supabase e2e and rls checks                    |
| `9def547`          | 2026-12-15 | docs: record green ci run for step 1.4                                                    |
| `480ed26`          | 2026-12-15 | feat(tenancy): add organizations, memberships, invitations and rbac with rls              |
| `e5bacc3`          | 2026-12-15 | feat(organizations): add org switcher, team management and invitation acceptance          |
| `345e254`          | 2026-12-15 | feat(dashboard): integrate active organization context across shell and overview          |
| _Step 2.4 commit_  | 2026-12-15 | feat(plans): add plans, plan limits and audit log triggers with rls                       |
| _Step 3.1 commit_  | 2026-12-15 | feat(cloudflare): add server-side cloudflare client, env validation and wrangler scaffold |
| _Step 3.2a commit_ | 2026-12-15 | feat(worker): add router worker scaffold with host validation and dry-run                 |
| _Step 4.2 commit_  | 2026-12-15 | feat(sites): add sites and subdomains with rls, plan limits and dashboard screens         |
| _Step 4.3 commit_  | 2026-12-15 | feat(kv): add site route contract and router lookup                                       |
| `5cc0401`          | 2026-12-19 | chore(security): ignore local wrangler dev secrets                                        |
| `381dd56`          | 2026-12-19 | chore(domain): use livocal.tech as the customer-site root domain                          |
| _Step 3.2b commit_ | 2026-12-19 | feat(worker): deploy router to livocal.tech with kv route lookup                          |
| `44d4169`          | 2026-12-20 | feat(kv): add server-side site route sync, KV client methods and rebuild cli              |
| `8a11e79`          | 2026-12-20 | ci(worker): add protected worker release pipeline with staging separation and rollback    |
| `d492534`          | 2026-12-20 | feat(ops): prove concurrent plan limits and add kv reconciliation check                   |
| `45cdeb9`          | 2026-12-20 | fix(kv): resolve step 4.4a deferred minors and harden checks                              |

---

## 11. Known issues, open questions and deferred work

- **Site content/serving is not built yet:** sites and subdomains are metadata only; there
  is no upload, R2 object, build or deployment yet. The deployed Router Worker resolves a
  real KV route and returns a clearly marked placeholder; R2 content serving is Phase 5,
  builds Phase 6 and deployments Phase 7. There is no plan/billing UI, no `change_plan` RPC
  and no audit-log viewer; payments/billing are Phase 11 (no Stripe/bKash/Nagad code). Plan
  changes are possible only through trusted SQL / `service_role`. Plan prices/limits are
  placeholder values in `plans`/`plan_limits`.
- **KV route contract is provisioned; the server-side write path is built but not wired
  end-to-end:** `SITES` namespace `26478f2dbf904bc0ab15cd358b68e206` is created and bound
  to the deployed Worker; a manual API put/delete round-trip was verified live. The
  `sync-site-route` Edge Function (caller token + anon key + RLS/`is_org_admin`, hostname
  root validation), the `pnpm rebuild:kv` / `pnpm rebuild:kv:apply` operator CLI and the
  read-only `pnpm check:kv` drift check with `docs/RUNBOOKS.md` are built and unit-tested.
  Not yet done: deploying the function to a hosted Supabase project, calling it from the
  dashboard after site/subdomain mutations, live end-to-end smoke, running an approved
  `--apply` to seed live KV, and running `pnpm check:kv` against an approved staging
  target. Until then live KV stays empty (unknown hosts → `404`).
- **Step 4.4 staging serving e2e pending (gated):** concurrent plan-limit proof (3 new
  tenancy checks, 136 total) and the read-only reconciliation check/runbook are complete.
  Still not run: the full staging create org/site/subdomain → publish fixture → request
  hostname → correct content flow with tenant-switch no-leakage, plus live staging
  reconciliation evidence. Blocked on approval-gated hosted Supabase staging, staging
  Cloudflare KV namespace/route, GitHub Environments, deploying/wiring `sync-site-route`
  (dashboard invocation with idempotent retry on `502`/`503`), and Phase 5 R2 content
  serving. Production databases are never accessed or modified. Reads (dry run/check) and
  writes (apply) against hosted targets — including non-production Supabase projects and
  Cloudflare accounts/KV namespaces — require explicit human approval of the exact target;
  production Cloudflare resources require explicit human approval.
- **Operator-only service-role usage:** `scripts/rebuild-site-routes.mjs` and
  `scripts/check-site-routes.mjs` read `SUPABASE_SERVICE_ROLE_KEY` from the git-ignored
  server-side env to snapshot sites and subdomains (both use the shared
  `site-route-snapshot.ts` loader). They are never used by the browser, Edge Function,
  tests or CI; `rebuild:kv` dry-run is the default and `--apply` writes KV only after
  explicit approval of the target environment; `check:kv` is read-only and never writes
  KV.
- **Apex and `www` are not served:** the Worker route is `*.livocal.tech/*`; the apex
  `livocal.tech` still points at the previous (unreachable) origin and returns `522`.
  `www.livocal.tech` is a reserved label and returns `404`. The dashboard is not deployed.
- **Cloudflare state after Step 3.3:** `subdomain-workers` is deployed on `livocal.tech`
  (`workers_dev = false`) and unchanged since Step 3.2b; the pre-existing proxied
  `*.livocal.tech`, apex and `www` A records were reused and no new DNS record was created.
  DNS-only Resend/DMARC/DKIM records under `smartward.livocal.tech` bypass the Worker. R2
  buckets and custom-domain certificates do not exist yet; tests and CI make no Cloudflare
  API call. Credentials live in a git-ignored `.env.local` (`.env.example` holds empty
  placeholders only).
- **Worker release pipeline built; staging/rollback drill pending approval:** the protected
  `worker-release.yml` workflow, `[env.staging]` isolation, smoke script, version capture
  and rollback path are built and unit-tested locally. Not yet done: creating the staging
  KV namespace and staging wildcard DNS/route, setting up the GitHub Environments
  (`worker-staging`/`worker-production` reviewers, secrets, variables), and executing an
  approved release + rollback drill. Production remains untouched until an approved release.
  The staging dry-run intentionally prints Wrangler's warning that top-level
  `kv_namespaces` is not inherited because the staging namespace is not provisioned.
- **Hosted Supabase project** has not been created or linked; no `db push`. Production
  requires applying the five migrations, configuring hosted Auth Site URL / redirect URLs
  (dashboard origin `/**`, at least `/auth/callback`), and email templates under an
  explicit approval gate.
- **Invitation acceptance** marks `accepted_at` and creates the membership via RPC; an
  already-member visitor gets the "already a member" state. Deleting a user leaves an
  orphaned personal organization (account-deletion flow is future work). Organization
  deletion is service_role/cascade only.
- **Invitation preview** reveals organization name and inviter email to anyone holding the
  256-bit token (intentional for public invite links).
- **Switch-organization failure** is only reachable from a stale in-memory organization
  list; the provider shows a mapped error with retry and keeps the previous selection.
- **Password-reset link click-through** (email → Mailpit → callback → new password) is not
  automated in e2e; Mailpit runs locally on port 54424 for manual checks.
- **Bundle size advisory:** production JS is ~785 kB (Vite >500 kB warning, non-fatal); no
  route-level code splitting yet.
- **CI annotation:** the pinned actions (`actions/checkout@v4`, `actions/setup-node@v4`,
  `pnpm/action-setup@v4`, `supabase/setup-cli@v1`) still target Node 20, which GitHub
  forces onto Node 24; runs are green. Branch protection ("require `ci`") remains a manual
  one-time GitHub setting.
- **Local Supabase Studio** is disabled in `supabase/config.toml` because its container
  health check timed out on a Windows host; enable locally if needed. Local stack is
  normally stopped after verification (`pnpm supabase:start` to run local tests).
- **Local databases created before the slug fix** may contain users without a personal
  organization; `supabase db reset` recreates them correctly.

---

## 12. How to run and verify

```bash
pnpm install --frozen-lockfile
pnpm supabase:start            # Docker required for DB/e2e work
pnpm check                     # typecheck, lint, format check, unit tests, build
pnpm test:e2e                  # Playwright against the local Supabase stack
pnpm verify:rls                # profiles RLS checks
pnpm verify:tenancy            # tenancy RLS/RBAC/invitation/plan/site/audit/concurrency checks
pnpm worker:dry-run            # local Worker bundle (no deploy)
# pnpm check:kv                # read-only KV drift check; hosted reads need approval
pnpm supabase:stop             # optional cleanup
```

For local app development: copy `.env.example` to `.env.local`, run
`pnpm supabase:status` to read the local API URL and anon key into `.env.local`, then
`pnpm dev` (http://localhost:5173). Branch protection and CI mirror these checks on every
push and pull request.
