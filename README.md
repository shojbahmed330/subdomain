# Subdomain

Multi-tenant SaaS for publishing customer websites on their own subdomains
(`<handle>.<sites-root-domain>`), built with React + Vite + TypeScript.

> **Naming note** — the product brief describes this platform as `livocal.tech`; this
> repository is named **Subdomain**. No domain is hardcoded anywhere: the customer-site
> root domain and the dashboard origin both come from validated environment
> configuration, so renaming the product or moving domains is a config change only.

## Status: Phase 4 through Step 4.4A built locally (Router Worker deployed on `livocal.tech`; Step 3.3 release pipeline built, approved release pending; Step 4.4 staging e2e pending)

Phase 1 (Steps 1.1-1.4) and Phase 2 (Steps 2.1-2.4) are complete. Phase 3 is built
through Step 3.3: the Router Worker is deployed on the `livocal.tech` zone with the
`*.livocal.tech/*` route and the `SITES` KV binding (Step 3.2b), and a protected
manual/tag-only release workflow with staging/production separation, version capture,
smoke test and rollback is in place (Step 3.3; no approved staging release has been run
yet). Phase 4 is in progress: Steps 4.1-4.2 are done; Step 4.3's shared contract, Router
lookup, real `SITES` namespace, server-side sync Edge Function and KV rebuild CLI are
built and unit-tested; Step 4.4's local work (concurrent plan-limit proof and the
read-only KV/DB reconciliation check + runbook) is done. End-to-end client invocation,
hosted deployment and the full staging serving e2e are pending staging integration:

- **Control plane (1.2, 2.1):** `supabase/` local config, `profiles`, `organizations`,
  `organization_members`, `invitations`, `platform_admins`, signup triggers, strict RLS
  policies, DB-enforced RBAC, generated database types and typed browser client.
  **Built and verified locally and in CI.**
- **Authentication (1.3):** email sign-up, sign-in, sign-out, password reset and an
  email-confirmation / recovery callback. `/dashboard` is guarded by `ProtectedRoute`.
- **Organizations and teams (2.2):** organization switcher, team management page
  (`/dashboard/team`), invitations with a working accept flow
  (`/invitations/:token` + `accept_invitation` RPC), typed API layer with TanStack Query.
  **Built and verified against the local Supabase stack.**
- **Dashboard shell (2.3):** the active organization name and the viewer's role are shown in
  the sidebar and the mobile drawer, the overview page is organization-scoped (real org
  context + clearly marked placeholder + links to built routes only, no fake counts), and
  permission-aware states cover loading, load errors with retry, empty organization lists
  and failed switches. **Built and verified against the local Supabase stack.**
- **Plans, limits and audit log (2.4):** `plans` / `plan_limits` seeded with
  free/starter/pro/business tiers and public read-only access, `organizations.plan_id`
  (default `free`) protected from authenticated changes, immutable `audit_logs` written by
  triggers for organization/member/invitation/plan actions and readable only by
  organization owners/admins, and server-side `check_plan_limit` / `get_plan_limit`
  functions used by the new site/subdomain triggers. **Built and verified.**
- **Cloudflare base (3.1):** server-side environment validation
  (`supabase/functions/_shared/env.ts`), a framework-agnostic Cloudflare API client
  (`supabase/functions/_shared/cloudflare/client.ts`) with mocked tests, a root
  `wrangler.toml` and an ESLint import boundary keeping server-side code out of `src/`.
  **Built and verified with mocked tests; tests and CI never call the real API.**
- **Router Worker (3.2a/3.2b):** `workers/router/src/` parses a one-level subdomain under
  `SITES_ROOT_DOMAIN`, rejects nested/reserved/invalid hosts, reads the `SITES` KV route
  and returns health, placeholder or `404` responses. **Deployed** as `subdomain-workers`
  on the `livocal.tech` zone with the `*.livocal.tech/*` route and the `SITES` KV binding;
  `pnpm worker:dry-run` still builds the bundle locally.
- **Worker release pipeline (3.3):** `.github/workflows/worker-release.yml` runs only via
  manual dispatch or a `worker-v*` tag and deploys only inside a protected GitHub
  Environment (`worker-staging` / `worker-production`). Wrangler config defines an
  isolated staging Worker (`subdomain-workers-staging`, `workers_dev = true`,
  `routes = []`, root `staging.livocal.tech`, no production KV id) alongside the
  production default; no account/zone id or token is in `wrangler.toml`. The workflow
  verifies with `pnpm check` + dry-runs, captures the deployed Worker Version ID via
  `scripts/worker-version-id.mjs`, smoke-tests health + host parsing with
  `scripts/worker-smoke.mjs`, and supports rollback by version id. PR CI only runs
  `pnpm worker:dry-run` (no secrets, no deploy). **No approved staging release or
  rollback drill has been executed yet; creating the staging KV namespace and setting up
  GitHub Environments require the documented approvals.**
- **Sites and subdomains (4.1-4.2):** new `sites` and `subdomains` tables with RLS,
  DB-enforced plan limits (free: 1 website / 1 subdomain) under a per-organization advisory
  lock, immutable creator/organization fields, reserved-label and one-level hostname checks,
  and audit actions for create/update/soft-delete/subdomain release. The dashboard adds
  `/dashboard/sites` and `/dashboard/sites/:siteId`: owners/admins create sites, reserve a
  one-level subdomain under `VITE_SITES_ROOT_DOMAIN`, and release a subdomain; members read
  only. **No site content, upload, deployment or serving path exists yet.**
- **KV route contract + server-side sync (4.3):** `supabase/functions/_shared/cloudflare/site-route.ts`
  defines the `site:<hostname>` record, validation, serialization and idempotent
  write/delete helpers; the deployed Router Worker reads the `SITES` KV binding and returns
  `404` for missing/invalid routes or a clearly marked “route is active” placeholder.
  Only published+active pairs produce routes. KV namespace `SITES`
  (`26478f2dbf904bc0ab15cd358b68e206`) exists and is bound. The `sync-site-route` Edge
  Function (Bearer user token, RLS + `is_org_admin`, no `service_role`, hostname egress
  check against the configured root) and `pnpm rebuild:kv` / `pnpm rebuild:kv:apply`
  repair CLI are built and covered by mocked unit tests. **Not yet wired end-to-end:**
  the function is not deployed, the dashboard does not invoke it yet and live KV is still
  empty until an approved rebuild apply. **Server-side only:** never write KV from the
  browser.
- **Serving integration and limit audit (4.4, partial — local proof + reconciliation done; staging e2e pending):**
  `pnpm verify:tenancy` adds three concurrency checks (136 total) proving the
  per-organization advisory lock stops concurrent inserts from exceeding the free-plan
  website/subdomain limits while inserts in different organizations do not block each
  other. The Cloudflare client gained read-only `getKvValue`, the operator snapshot
  loader moved into shared `site-route-snapshot.ts` (used by both operator CLIs), and
  `site-route-reconcile.ts` + `scripts/check-site-routes.mjs` (`pnpm check:kv`) provide a
  read-only drift check for missing, mismatched and orphan `site:` KV routes (exit `0`
  clean / `1` drift; key names and counts only; no KV writes). Procedure and approval
  rules are in [docs/RUNBOOKS.md](docs/RUNBOOKS.md). **Not run:** the full staging
  create org/site/subdomain → publish fixture → request hostname → correct content flow
  (plus tenant-switch no-leakage), which needs approval-gated hosted staging/
  `sync-site-route` deployment and Phase 5 R2 content serving; no live `check:kv` or
  `rebuild:kv` run was made against hosted/real KV.
- **Not built yet:** site content/uploads, deploys, custom domains, billing/payments
  (Phase 11), R2 buckets, a staging Cloudflare KV namespace/routes, hosted Supabase
  project/Edge Function deployment and dashboard invocation of the route sync endpoint,
  and the full staging serving e2e (`sync-site-route` deploy + Phase 5 R2 serving).
  **No demo data, charts, counters or success messages** — nothing is faked.
- A full local Supabase stack (Docker) is required for database work **and for
  `pnpm test:e2e`**; see [Supabase local development](#supabase-local-development).

Built navigation: Overview, Team and Sites are live links. Domains, Deploys and Billing
remain disabled text labelled **Coming soon** and cannot be navigated to.
Team is enabled and routes to `/dashboard/team`.

## Requirements

| Tool   | Version   | Where it is pinned                                              |
| ------ | --------- | --------------------------------------------------------------- |
| Node   | `24.15.0` | `.nvmrc` and `package.json#engines`                             |
| pnpm   | `12.27.0` | `package.json#packageManager`                                   |
| Docker | running   | Required only for the local Supabase stack and RLS verification |

```bash
nvm use            # or: fnm use
corepack enable    # makes the pinned pnpm available
pnpm install
```

## Quick start

```bash
cp .env.example .env.local      # Windows PowerShell: Copy-Item .env.example .env.local
pnpm supabase:start             # local Postgres/Auth/REST on ports 54421-54422
pnpm supabase:status            # copy the local framework URL + anon key into .env.local
pnpm dev                        # http://localhost:5173
```

`.env.local` is git-ignored. If the environment is missing or invalid, the app renders a
**configuration error screen** that names each failing variable (never its value)
instead of showing a blank page.

## Scripts

| Script                        | What it does                                                   |
| ----------------------------- | -------------------------------------------------------------- |
| `pnpm dev`                    | Vite dev server on port 5173 (strict port)                     |
| `pnpm build`                  | Production build to `dist/` (`typecheck` is separate)          |
| `pnpm preview`                | Serve the production build locally                             |
| `pnpm typecheck`              | `tsc --noEmit` over app, tests and tooling configs             |
| `pnpm lint`                   | ESLint with `--max-warnings 0`                                 |
| `pnpm format`                 | Prettier write                                                 |
| `pnpm format:check`           | Prettier check (used by CI)                                    |
| `pnpm test`                   | Vitest unit/integration tests (jsdom + Testing Library)        |
| `pnpm test:e2e`               | Playwright browser tests (starts its own dev server)           |
| `pnpm supabase:start`         | Start the local Supabase stack (Docker)                        |
| `pnpm supabase:stop`          | Stop the local stack                                           |
| `pnpm supabase:status`        | Show local URLs and keys                                       |
| `pnpm supabase:reset`         | Re-apply all migrations to a clean local database              |
| `pnpm supabase:types`         | Regenerate `src/types/database.ts` and format it               |
| `pnpm verify:rls`             | Prove profile RLS isolation against the running local stack    |
| `pnpm verify:tenancy`         | Prove tenancy RLS + RBAC, plans, sites, audit and concurrency  |
| `pnpm rebuild:kv`             | Dry-run KV route rebuild/repair from Postgres (no KV writes)   |
| `pnpm rebuild:kv:apply`       | Apply the KV route rebuild plan (explicit approval gate)       |
| `pnpm check:kv`               | Read-only KV route drift check vs Postgres (0 clean / 1 drift) |
| `pnpm worker:dry-run`         | Bundle the Router Worker locally with Wrangler (no deploy)     |
| `pnpm worker:dry-run:staging` | Bundle the staging Worker config locally (no deploy)           |
| `pnpm check`                  | `typecheck` → `lint` → `format:check` → `test` → `build`       |

`pnpm test:e2e` needs browsers once: `pnpm exec playwright install chromium`.
`pnpm verify:rls` is **not** part of `pnpm check` because it requires Docker and a running
local stack.

## Environment variables

Every `VITE_*` value is **inlined into the public browser bundle**. Treat them as public.
The Supabase anon/publishable key is public by design: **RLS, not the key, protects the
data**. A service_role key bypasses RLS and must never appear in a `VITE_` variable, the
repository, or client code; `src/config/env.ts` refuses to start if one is supplied.

| Variable                 | Required | Rule                                                                               |
| ------------------------ | -------- | ---------------------------------------------------------------------------------- |
| `VITE_APP_ENV`           | yes      | one of `development`, `staging`, `production`                                      |
| `VITE_SITES_ROOT_DOMAIN` | yes      | bare hostname, e.g. `sites.example.com` — no protocol, port, path or trailing dot  |
| `VITE_DASHBOARD_URL`     | yes      | absolute `http(s)` URL; **https is mandatory when `VITE_APP_ENV=production`**      |
| `VITE_SUPABASE_URL`      | yes      | absolute `http(s)` URL of the control-plane project; https required in production  |
| `VITE_SUPABASE_ANON_KEY` | yes      | non-empty public anon/publishable key; service_role and `sb_secret_` keys rejected |

Validation lives in `src/config/env.ts` (Zod) and produces a frozen `AppConfig`:

```ts
readonly environment: 'development' | 'staging' | 'production';
readonly sitesRootDomain: string; // normalised to lower case
readonly dashboardUrl: string;
readonly supabaseUrl: string;
readonly supabaseAnonKey: string; // public anon/publishable key only
```

`import.meta.env` may only be read inside `src/config/env.ts`; an ESLint rule blocks it
everywhere else. Components read configuration through `useAppConfig()`.

## Folder structure

```text
src/
  app/           providers (TanStack Query), app-level config context, router, app shells
  components/    cross-feature components (ErrorBoundary) and ui/ primitives (Button, Badge)
  config/        Zod-validated environment (env.ts) and product constants (app.ts)
  features/      feature slices: auth/, organizations/, sites/, landing/, dashboard/, errors/, profile/
  lib/           helpers (cn) and supabase/ (typed browser client)
  routes/        route path constants
  styles/        Tailwind entry point and design tokens
  types/         database.ts generated from the local schema
supabase/
  config.toml    local stack configuration (ports, auth, disabled services)
  migrations/    SQL migrations applied by the CLI
workers/
  router/        Router Worker source (host parsing, health, placeholder)
tests/
  unit/          Vitest + React Testing Library
  e2e/           Playwright
scripts/
  verify-rls.mjs RLS isolation proof against the local stack
```

Layout conventions: `src/app` owns application composition, `src/features/<feature>`
owns screens, `src/components/ui` owns reusable primitives. No placeholder modules are
created for future phases.

## Supabase local development

The control plane is scaffolded in `supabase/`. Local ports are offset by +100 from the
Supabase defaults (API `54421`, database `54422`, Mailpit `54424`) so this stack can run
next to another Supabase project on the same machine. Studio, Storage, Realtime, Analytics
and Edge Functions are disabled in `supabase/config.toml` — this project only needs
Postgres, Auth, PostgREST and the local email sink.

### Local email testing (Mailpit)

Email confirmation is **disabled locally** (`[auth.email] enable_confirmations = false`)
so sign-up returns a session immediately and e2e tests never depend on clicking an email
link. That toggle lives only in `supabase/config.toml`; hosted Supabase keeps its own
setting.

Password-reset emails are still sent through GoTrue's local SMTP sink (Mailpit). Open
**http://127.0.0.1:54424** to read captured messages; the reset link points at
`/auth/callback?code=…&next=/reset-password` on the dashboard origin.

### Redirect URLs (`VITE_DASHBOARD_URL`)

Every redirect used by the app is built from `VITE_DASHBOARD_URL` — nothing is hardcoded:

- sign-up confirmation → `<VITE_DASHBOARD_URL>/auth/callback`
- password recovery → `<VITE_DASHBOARD_URL>/auth/callback?next=/reset-password`

`supabase/config.toml` allows `http://localhost:5173/**`, `http://127.0.0.1:5173/**` and
`http://127.0.0.1:4173/**` (the Playwright dev server). **Hosted Supabase:** add the same
values in the dashboard under _Authentication → URL Configuration_ — set **Site URL** to
the production dashboard origin and add `https://<dashboard-origin>/**` to **Redirect
URLs** (at minimum `https://<dashboard-origin>/auth/callback`). A redirect URL that is not
allow-listed is rejected by Supabase Auth.

### Tests that need the local stack

```bash
pnpm supabase:start     # required before pnpm test:e2e, pnpm verify:rls and type generation
pnpm test:e2e           # Playwright creates real users through the local Auth API
```

```bash
pnpm supabase:start     # first run pulls images and applies migrations
pnpm supabase:status    # prints API_URL and ANON_KEY for .env.local
pnpm supabase:reset     # re-apply migrations from scratch
pnpm supabase:stop      # stop the stack
```

Schema changes are additive migrations in `supabase/migrations/`. The first one,
`20261214120000_create_profiles.sql`, creates:

- `public.profiles` (1:1 with `auth.users`, cascading delete, `updated_at` trigger)
- `public.handle_new_user()` — `security definer` trigger that inserts the profile row
- RLS with **SELECT** and **UPDATE** policies scoped to `auth.uid() = id`, no INSERT or
  DELETE policies for `authenticated`, plus explicit `GRANT`s (anon gets nothing)

The second migration, `20261215090000_create_tenancy.sql`, adds the Phase 2 tenancy
foundation:

- `public.organizations`, `public.organization_members`, `public.invitations` and
  `public.platform_admins`, all with RLS enabled and explicit grants
- `public.handle_new_user()` is extended (same trigger) to also create a **personal
  organization** (`is_personal = true`, unique slug) and an owner membership for every new
  user, idempotently; failures are logged as a Postgres warning and never block signup
- `public.is_org_member(org_id)` / `public.is_org_admin(org_id)` security-definer helpers
  used by the RLS policies (no recursive policy on `organization_members`)
- RBAC (`owner` / `admin` / `member`) enforced in the database: members cannot change
  roles, admins cannot grant/alter/remove owners, and nobody can demote or remove the last
  owner (trigger-enforced)
- `public.platform_admins` has **no** RLS policies and no privileges for `anon` or
  `authenticated` — only `service_role` / `postgres` can touch it
- Creating a team organization (`INSERT` into `organizations`) makes the creator its owner
  via an `AFTER INSERT` trigger; fetch the row with a follow-up `SELECT` rather than
  `INSERT ... RETURNING`, because the owner membership is created by that trigger

The third migration, `20261215120000_add_accept_invitation_rpc.sql`, adds:

- `public.accept_invitation(p_token)` — security-definer RPC that validates the token
  (pending, not expired, email matches the caller's JWT email), inserts the membership
  row (`on conflict do nothing`) and stamps `accepted_at`; execute granted to
  `authenticated` only
- `public.get_invitation_preview(p_token)` — limited, token-scoped details for the public
  `/invitations/:token` page (organization name, role, inviter email, expiry/expired,
  accepted state, `is_member`); never returns the invitee email or tokens
- `public.list_organization_members(p_org_id)` — member list (profile email/full_name +
  role) for members of that organization only (profiles RLS still hides other profiles)
- An `invitations` DELETE policy for organization owners/admins (used by "Revoke")
- A fix to `ensure_personal_organization`: the slug base is trimmed **after** truncation,
  so email local parts whose 25th character is `-` no longer produce an invalid `--` slug
  that failed the slug CHECK (previously signup succeeded without a personal organization)

The fourth migration, `20261215130000_add_plans_limits_audit.sql`, adds:

- `public.plans` and `public.plan_limits`, seeded idempotently with placeholder
  free/starter/pro/business tiers and limit keys `subdomains`, `websites`, `storage_mb`,
  `deployments_per_month`, `custom_domains` (`-1` = unlimited). All values are configurable
  in the tables — never hardcoded in application code. Readable by `anon` and
  `authenticated`; writable only by `service_role`.
- `organizations.plan_id` (default `free`, FK to `plans.id`), `plan_started_at`,
  `plan_expires_at`; a trigger blocks authenticated users from setting/changing plan
  columns.
- `public.audit_logs` (immutable; RLS SELECT for organization owners/admins only, no
  client INSERT/UPDATE/DELETE) populated by security-definer triggers through
  `public.record_audit_log(...)` for `organization.created`, `member.invited`,
  `invitation.accepted`, `invitation.revoked`, `member.role_changed`, `member.removed` and
  `plan.changed`. Audit failures are logged as warnings and never roll back the main
  operation; metadata never contains emails, tokens or secrets.
- `public.get_plan_limit(org_id, limit_key)` and
  `public.check_plan_limit(org_id, limit_key, current_count)` — security-definer helpers;
  they require organization membership (or `service_role`) and raise a configuration error
  for unknown limit keys. The site/subdomain triggers call them before inserts;
  billing/payments are Phase 11 (not started).

The fifth migration, `20261215140000_add_sites_subdomains.sql`, adds:

- `public.sites` (organization-owned name/slug/status, immutable creator, soft delete via
  `status = deleted`) and `public.subdomains` (`label` + `root_domain` → generated unique
  `hostname`, primary flag, reserved/active/disabled status). RLS lets members read and
  owners/admins create/update; clients have no DELETE privilege.
- DB-enforced plan limits: `sites` inserts call `check_plan_limit(..., 'websites', ...)`;
  `subdomains` inserts call `check_plan_limit(..., 'subdomains', ...)`, both under a
  per-organization advisory lock. A released/disabled subdomain frees its slot.
- Integrity triggers keep organization/creator/site references immutable, reject nested
  or invalid labels, reserved infrastructure labels (`api`, `app`, `www`, …), duplicate
  hostnames and disabled-on-insert rows.
- Audit actions `site.created`, `site.updated`, `site.deleted`, `subdomain.created`,
  `subdomain.updated`, `subdomain.released` with minimal metadata.

The dashboard adds `/dashboard/sites` and `/dashboard/sites/:siteId` (create/list sites,
reserve/release one-level subdomains under `VITE_SITES_ROOT_DOMAIN`; members read-only).
No site content, upload, deployment or serving path exists yet.

After changing the schema, regenerate the committed types:

```bash
pnpm supabase:types     # supabase gen types typescript --schema public → src/types/database.ts
```

Prove isolation against the running stack (creates throwaway users):

```bash
pnpm verify:rls         # profiles isolation
pnpm verify:tenancy     # personal orgs, members, roles, invitations, platform_admins
```

The browser client is `src/lib/supabase/client.ts` — a lazy, memoised
`SupabaseClient<Database>` built only from `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`. Typed data access for the signed-in user lives in
`src/features/profile/api.ts`; no UI consumes it yet.

## Authentication

Routes: `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/callback` are
public (the reset page requires a recovery session); `/dashboard` is wrapped in
`ProtectedRoute`.

```text
main.tsx → App → ErrorBoundary → AppConfigProvider → AppProviders
                                                    ├─ QueryClientProvider
                                                    └─ AuthProvider  (session state + methods)
                                                         └─ RouterProvider
                                                              └─ ProtectedRoute → DashboardLayout
```

- **`AuthProvider`** (`src/features/auth/AuthProvider.tsx`) loads the initial session with
  `getSession()`, subscribes to `onAuthStateChange`, and exposes `user`, `session`,
  `isLoading`, `signIn`, `signUp`, `signOut` and `resetPassword`. It keeps the session in
  memory only; token persistence is handled by supabase-js (never manually written to
  storage and never logged).
- **`ProtectedRoute`** (`src/features/auth/ProtectedRoute.tsx`) shows a minimal loading
  state while `isLoading`, redirects anonymous visitors to `/login` with
  `location.state.from`, and renders children for signed-in users. After sign-in the user
  returns to the intended path; `from` and the callback's `next` are validated as in-app
  paths (no open redirects).
- **Auth API boundary** (`src/features/auth/api.ts`) is the only module allowed to call
  `supabase.auth`. It maps Supabase errors to static, user-friendly messages (invalid
  credentials, email already registered, email not confirmed, network, unknown) and never
  returns raw provider text. Validation schemas live in `src/features/auth/schemas.ts`
  (Zod + `zodResolver` with React Hook Form).
- **Flows:** sign-up honours `requiresEmailConfirmation` (shows "Check your email" when a
  confirmation is required, otherwise goes straight to `/dashboard`);
  forgot-password always shows the same generic confirmation for non-network outcomes
  (no account enumeration); `/reset-password` only renders with a recovery session and
  otherwise redirects to `/forgot-password`; `/auth/callback` exchanges the PKCE `code`
  via `exchangeCodeForSession` and redirects to the validated `next` path.
- **Sign-out** lives in the dashboard sidebar and mobile drawer (`DashboardAccount`),
  clears the session and performs a full navigation to `/` so all client state is reset.
- Sign-up also creates the `public.profiles` row through the existing
  `handle_new_user` trigger (verified in e2e).

## Organizations and teams

- **`OrganizationProvider`** (`src/features/organizations/OrganizationProvider.tsx`) is
  mounted inside `AuthProvider` for the whole app. It fetches `listMyOrganizations()` only
  when a user is signed in, exposes `organizations`, `activeOrganization`, `isLoading`,
  `error`, `switchOrganization(orgId)` and `refreshOrganizations()`. Only the active
  organization **id** is stored in `localStorage`, under a **per-user key**
  (`livocal:active-org-id:<userId>`) so a shared device never leaks a selection between
  users; the old unscoped `livocal:active-org-id` key is removed on load. If the stored id
  no longer exists the provider falls back to the personal organization, then to the first
  organization. `switchOrganization` returns `false` and keeps the previous active
  organization when the id is not in the user's list (mapped error, retryable via refresh);
  a successful switch also clears cached organization-scoped TanStack Query data.
- **Switcher** (`OrganizationSwitcher`): shows the active organization + role, lists all
  memberships with role badges (or "No organizations yet." when empty), switches on click,
  and has an inline "Create organization" form (it creates the org via the API, refreshes
  memberships and switches to it). It sits in the desktop sidebar and the mobile drawer.
- **Shell context:** the desktop sidebar and the mobile drawer both show the
  `OrganizationSwitcher` followed by an `ActiveOrganizationSummary` (active organization
  name + "Your role" badge), with a neutral loading placeholder, a retryable error alert,
  or a zero-organization note. Switching an organization immediately updates the switcher,
  the summary, the overview and any organization-scoped screen.
- **Dashboard overview (`/dashboard`):** shows only real data — the active organization
  name and the viewer's role — plus a clearly marked static placeholder ("Your websites,
  subdomains, and deployments will appear here"), shortcuts to the Sites and Team pages
  ("Manage sites", "Manage members") and disabled "Coming soon" rows for
  Domains/Deploys/Billing. No counts, charts or simulated metrics are rendered.
- **Permission-aware navigation:** `navigation.ts` keeps Overview, Team and Sites as live
  links; Team and Sites are visible to members too (both pages are read-only for them).
  Disabled items stay inert text labelled "Coming soon", and the shell renders no
  admin-only actions (invite/role/remove/site controls live only on their pages, gated by
  the viewer's role).
- **Team page (`/dashboard/team`):** organization name, the viewer's role, members with
  role badges, and RBAC-aware controls:
  - owners: role select with `member`/`admin`/`owner`, remove, invite, revoke; the last
    owner's controls are disabled;
  - admins: role select limited to `member`/`admin`, remove for non-owner rows, invite,
    revoke — no owner-promotion/owner-row controls;
  - members: read-only member list with the message "Only admins can invite members".
    UI rules are cosmetic: RLS and the Step 2.1 triggers are the enforcement.
    Pending invitations (owner/admin) can be revoked. After creating an invitation the page
    shows the invite link (built from `VITE_DASHBOARD_URL`) with a copy button.
- **Invitation links:** `<VITE_DASHBOARD_URL>/invitations/<token>`. The token is a 64-char
  hex path segment (not a query string); analytics must exclude `/invitations/*`. The
  page is public: anonymous visitors see the organization/role/inviter/expiry and links
  to **Sign in to accept** / **Create account** that preserve the invitation path in
  router state (`location.state.from`) through the existing auth flow. Signed-in users
  accept via the `accept_invitation` RPC, which creates the membership row; the page then
  refreshes organizations, switches to the joined organization and redirects to
  `/dashboard`. Already-member, already-accepted, expired, wrong-email and invalid-token
  states each render a readable message with a link to `/dashboard`.
- **API layer:** every organization/member/invitation call lives in
  `src/features/organizations/api.ts` (typed browser client only, no service_role);
  components never call `supabase.from()` / `supabase.rpc()` directly. Errors are mapped
  to user-friendly messages (trigger errors, RLS `42501`, invitation RPC errors, network
  and unknown). Forms use React Hook Form + Zod (`schemas.ts`); members/invitations
  queries use TanStack Query, and mutations invalidate the affected queries.
- **Local testing with two users:** `tests/e2e/team.spec.ts` creates real users through
  the local sign-up API, creates a team organization, sends an invitation, signs in as the
  second user in a separate browser context, accepts the link and checks the membership
  row through the public API. `pnpm verify:tenancy` covers the `accept_invitation` RPC
  (wrong email, invalid token, expired, already accepted, valid accept + membership row).

## Sites and subdomains

- `/dashboard/sites` lists the active organization's sites (newest first) and lets owners/admins
  create one. `/dashboard/sites/:siteId` shows the site, its reserved subdomains, and a form to
  reserve or release a one-level subdomain. Members can read but not create or release.
- Every request goes through `src/features/sites/api.ts` (typed browser client only); RLS and the
  Postgres triggers are the security boundary. Errors are mapped to static messages
  (`limit_reached`, `conflict`, `not_allowed`, `invalid`, `network`).
- Plan limits are enforced by `BEFORE INSERT` triggers using `check_plan_limit` under a
  per-organization advisory lock. The free plan allows one website and one subdomain; a released
  subdomain frees its slot.
- Subdomains are one-level only (`<label>.<VITE_SITES_ROOT_DOMAIN>`); the database rejects invalid,
  nested, duplicate and reserved labels. No DNS record or Worker route is created per subdomain.
- The KV route contract lives in `supabase/functions/_shared/cloudflare/site-route.ts`:
  `site:<hostname>` records are written only for a published site with an active subdomain,
  and deleted when either condition stops holding. The Router Worker reads the `SITES` KV
  binding; missing/invalid routes return `404`. The namespace (`SITES`,
  `26478f2dbf904bc0ab15cd358b68e206`) is created and bound. Routes are written/deleted only
  server-side: the `sync-site-route` Edge Function and the operator rebuild CLI
  (`pnpm rebuild:kv` dry-run / `pnpm rebuild:kv:apply`) derive every value from Postgres
  and reject hostnames outside the configured root domain. The dashboard does not call the
  sync endpoint yet; that wiring is pending staging integration (Step 4.4).

## Cloudflare (server-side foundation, Router Worker and KV sync)

Step 3.1 adds the server-side foundation. Step 3.2a adds the Router Worker source and local
dry-run. Step 3.2b deploys the Worker to the `livocal.tech` zone with the
`*.livocal.tech/*` route and creates the `SITES` KV namespace. Step 3.3 adds the protected
release/rollback workflow, staging environment separation, version capture and smoke
script. Step 4.3 adds the server-side `sync-site-route` Edge Function and the KV rebuild
CLI/runbook. Step 4.4A adds the read-only KV drift check (`pnpm check:kv`) and the
concurrent plan-limit proof. Tests and CI never make a real Cloudflare API request;
deployment, hosted reads and KV `--apply` are manual, approved steps.

**Server-side credentials** — these are read by Edge Functions / Workers through
`process.env`, validated with Zod in `supabase/functions/_shared/env.ts`, and must **never**
use a `VITE_` prefix or be imported into `src/` (ESLint `no-restricted-imports` plus a unit
test enforce the boundary):

| Variable                           | Rule                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`             | scoped API token; non-empty, no whitespace, must not start with `Bearer `     |
| `CLOUDFLARE_ACCOUNT_ID`            | non-empty id, no whitespace (Cloudflare ids are normally 32-char hex)         |
| `CLOUDFLARE_ZONE_ID`               | non-empty zone id, no whitespace                                              |
| `CLOUDFLARE_SITES_ROOT_DOMAIN`     | bare hostname (server-side copy of `VITE_SITES_ROOT_DOMAIN`)                  |
| `CLOUDFLARE_SITES_KV_NAMESPACE_ID` | KV namespace bound to the Router Worker as `SITES` (identifier, not a secret) |

Set them for **deployed** Edge Functions with
`supabase secrets set CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_ZONE_ID=... CLOUDFLARE_SITES_ROOT_DOMAIN=... CLOUDFLARE_SITES_KV_NAMESPACE_ID=...`,
and for **local** development in a git-ignored env file. `.env.example` contains empty
placeholders marked "SERVER-SIDE ONLY"; never commit real values. Validation errors name
the failing variable and rule, never the value.

`DASHBOARD_URL` (origin only) is the CORS allow-list for `sync-site-route`; empty or
invalid rejects browser cross-origin calls. The operator rebuild and drift-check CLIs
additionally read `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the server-side
environment (never `VITE_`, never in the Edge Function, never in browser code or CI).
See [docs/RUNBOOKS.md](docs/RUNBOOKS.md).

**Cloudflare API client** — `supabase/functions/_shared/cloudflare/client.ts`
(framework-agnostic, no Supabase imports, reusable from Workers later) takes the validated
config and exposes DNS/zone methods (`verifyToken`, `getZone`, `listDnsRecords`,
`createDnsRecord`, `updateDnsRecord`, `deleteDnsRecord`) plus KV methods `putKvValue`,
`getKvValue` (read-only raw value; 404 → `null`, errors throw with the token redacted),
`deleteKvValue` and paginated `listKvKeys` (cursor loop with repeated-cursor/page-cap
fail-closed checks, names only). It calls `https://api.cloudflare.com/client/v4`, sends
`Authorization: Bearer <token>`, parses Cloudflare's `{ success, errors, messages, result }`
envelope, throws typed `CloudflareApiError` (status + error codes/messages) or
`CloudflareRequestError` (timeout/network), aborts requests after 10 seconds by default,
and never logs or includes the token in errors (error text is redacted if Cloudflare ever
echoes it). Unit tests mock `fetch`; no real network calls are made.

**KV route sync Edge Function (`sync-site-route`)** — `supabase/functions/sync-site-route/`
contains the HTTP handler, Supabase gateway and Deno `serve` entry. A caller POSTs
`{ "siteId": "<uuid>" }` with their Supabase user access token (`Authorization: Bearer`)
and the anon `apikey`; CORS is restricted to the exact `DASHBOARD_URL` origin when set.
The gateway uses only the public anon key plus the caller's token (no `service_role`), so
RLS applies; it verifies the token via `/auth/v1/user`, loads the site and subdomains with
the caller's token, and requires `is_org_admin`. The handler validates method, JSON
content type, body size and shape, then calls `syncSiteRoutesForSite` to write or delete
`site:<hostname>` keys derived only from database rows. Hostnames outside
`CLOUDFLARE_SITES_ROOT_DOMAIN` or rows that fail site/organization integrity abort before
any write. Responses are static JSON errors (400/401/403/404/405/413/415/500/502/503) with
`Cache-Control: no-store` and `X-Content-Type-Options: nosniff`, never leaking tokens,
organization ids or Cloudflare details. Local Edge Runtime is disabled in
`supabase/config.toml`, so the function is covered by mocked unit tests and has **not been
deployed or invoked from the dashboard yet** (pending staging/Step 4.4).

**KV rebuild CLI (`scripts/rebuild-site-routes.mjs`)** — operator-only repair tool built
on the shared planner/applier and the shared snapshot loader
(`supabase/functions/_shared/cloudflare/site-route-snapshot.ts`, also used by the drift
check). It reads every `sites` row and every `subdomains` row from Postgres via the
server-side service-role key, lists existing `site:` keys (paginated) in the configured
namespace, validates row shapes, site/organization integrity and the configured root
domain, then plans a `put` for every published site + active subdomain and a `delete` for
every other `site:` key. Keys outside the `site:` prefix are never touched. `pnpm
rebuild:kv` is the default dry-run (reads only, no KV writes); `pnpm rebuild:kv:apply`
requires explicit approval of the exact target Supabase project, Cloudflare account and
KV namespace (production databases are never accessed or modified). Applying is idempotent and
safe to re-run after a partial failure. Output shows only mode, counts and key names — no
values, tokens or keys. Full procedure and rollback in
[docs/RUNBOOKS.md](docs/RUNBOOKS.md).

**KV drift check CLI (`scripts/check-site-routes.mjs` / `pnpm check:kv`)** — read-only
reconciliation check for the `SITES` namespace. It loads the Postgres snapshot (same
shared loader/service-role env as the rebuild CLI), lists existing `site:` key names,
reads active route values with `getKvValue` and compares them with the values rebuilt from
Postgres using `site-route-reconcile.ts` (`checkSiteRoutes`). It reports missing KV
routes (orphan DB rows), mismatched KV values and orphan KV keys; exit code `0` means no
drift, `1` means drift or check failure. It **never writes KV, calls DNS or prints KV
values, tokens, service-role keys or response bodies** — output is mode, counts and
`site:` key names only. Hosted target reads require explicit human approval of the exact
target (production databases are never accessed or modified), and remediation is the
existing `pnpm rebuild:kv` dry-run → approved `pnpm rebuild:kv:apply` flow. Full
procedure in [docs/RUNBOOKS.md](docs/RUNBOOKS.md) §1.

**Worker release pipeline (`.github/workflows/worker-release.yml`)** — releases are
manual (`workflow_dispatch` choosing `worker-staging` or `worker-production`) or triggered
by pushing a `worker-v*` tag (always production). Production releases only run from a
`worker-v*` tag; the `verify` job runs `pnpm check` and both Worker dry-runs with no
Cloudflare credentials. The `deploy` job is bound to the chosen protected GitHub
Environment, which supplies `CLOUDFLARE_API_TOKEN` (secret) and `CLOUDFLARE_ACCOUNT_ID`,
`WORKER_SMOKE_URL`, `WORKER_SMOKE_ROOT_DOMAIN` (variables); it deploys with
`wrangler deploy` (plus `--env staging` for staging) or rolls back with
`wrangler rollback` when `rollback_version_id` is provided, captures the Worker Version ID
with `scripts/worker-version-id.mjs`, records it in the step summary, and runs
`scripts/worker-smoke.mjs`. The smoke script only sends GET requests: it checks
`/__router/health` (200, health JSON, `Cache-Control: no-store`, `nosniff`) and
fail-closed host parsing (reserved `www.<root>` when the smoke URL is under the root,
otherwise the outside-root base host returns 404). Environment protection, required
reviewers and secrets are configured in GitHub, not in tracked files; full setup, release
and rollback steps are in [docs/RUNBOOKS.md](docs/RUNBOOKS.md). **Pending approval:**
creating the staging KV namespace (currently omitted from `[env.staging]`, so Wrangler
prints a binding warning on the staging dry-run), adding GitHub Environments, and running
the first approved release/rollback drill. PR CI never deploys.

**Router Worker** — `workers/router/src/router.ts` contains the pure request handler: it
normalises the `Host` header, accepts only one-level `<label>.<root>` hosts, rejects the
apex, nested labels, invalid DNS labels and reserved infrastructure labels (`app`, `api`,
`www`, `admin`, `mail`, `dashboard`, `status`, `cdn`, `support`, `billing`), returns a JSON
health response on `/__router/health`, and a `404` for everything else. It fails closed
with `503` if `SITES_ROOT_DOMAIN` is missing or invalid, allows only `GET`/`HEAD`, sets
`Cache-Control: no-store`, and never echoes the request host. With the `SITES` KV binding it
reads `site:<hostname>`; a valid active route returns a clearly marked placeholder until R2
content serving exists (Phase 5), while missing or malformed routes return `404`. Unit
tests (`tests/unit/worker/`) run in Node against real `Request`/`Response` objects and an
in-memory KV; `pnpm worker:dry-run` proves the bundle builds. The Worker is deployed; see
below for the live resources.

The live edge is `subdomain-workers` on the `livocal.tech` zone:

- route `*.livocal.tech/*` (only proxied traffic; DNS-only records such as the Resend
  CNAMEs under `send.`/`rsend.` bypass the Worker);
- KV namespace `SITES` (`26478f2dbf904bc0ab15cd358b68e206`) bound as `SITES`;
- var `SITES_ROOT_DOMAIN=livocal.tech`; `workers_dev = false`, so there is no public
  `workers.dev` endpoint;
- the existing proxied `*`/apex/`www` A records were reused — **no new DNS record was
  created**, because a proxied wildcard already routes traffic to the edge;
- verified live: `/__router/health` → `200 {"ok":true,"service":"router","status":"ok"}`,
  unknown/reserved hosts → `404`, a KV write → `200` placeholder, KV delete → `404`;
- the apex (`livocal.tech`) is not matched by the wildcard route and still returns `522`
  from the previous origin until the dashboard is deployed.

The wildcard DNS plan and the one-level subdomain SSL limitation are documented in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#10-cloudflare-base-phase-3). Release and
rollback procedures are in [docs/RUNBOOKS.md](docs/RUNBOOKS.md).

**Wrangler config** — `wrangler.toml` at the repository root points at
`workers/router/src/index.ts`, pins the production-stack top-level config
(`name = "subdomain-workers"`, `compatibility_date = "2026-12-01"`, `workers_dev = false`,
public `SITES_ROOT_DOMAIN = "livocal.tech"` var, `*.livocal.tech/*` route and KV binding id
— identifiers, not secrets) and defines `[env.staging]` as a separate Worker
(`subdomain-workers-staging`, `workers_dev = true`, `routes = []` so it never inherits the
livocal.tech route, root `staging.livocal.tech`, and no production KV namespace id). It
contains no API token and no account/zone id. `pnpm worker:dry-run` and
`pnpm worker:dry-run:staging` bundle the respective configs locally (`dist-worker/` is
git-ignored). Wrangler is pinned as a devDependency (`4.173.1`).

## Design system

- Dark-first theme built from CSS custom properties in `src/styles/globals.css`
  (`--app-canvas`, `--app-surface`, `--app-ink`, `--app-accent`, `--app-focus`, …) mapped
  into Tailwind v4 theme tokens, so components use semantic classes such as `bg-surface`
  and `text-muted` rather than raw colours.
- A complete light token block exists behind `data-theme="light"` but no switcher ships yet.
- Restrained glassmorphism (`glass-panel`: translucent surface + backdrop blur) only on
  sticky headers, the sidebar and the overlay panel.
- Visible focus: a token-based `:focus-visible` outline, plus a skip link on every page.
- Mobile-first: layouts start at 360px and are verified at that width in Playwright.
- Reduced-motion preferences are honoured.

## Error handling

| Failure                        | Behaviour                                                                                       |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| Missing/invalid env            | `ConfigErrorScreen` listing variable names and rules                                            |
| Service_role key in a `VITE_*` | Refused during validation with a static message (never the key)                                 |
| Unknown route                  | `/404`-style `NotFoundPage` (client-side route, HTTP status stays 200 for the SPA)              |
| Render error                   | Global `ErrorBoundary` with "Try again" + link home; route errors use the router `errorElement` |
| Supabase request error         | Thrown as a descriptive `Error` from the profile helpers (no silent fallback)                   |
| Auth failure                   | Mapped to static messages from `src/features/auth/api.ts`; raw Supabase errors are never shown  |

## CI

`.github/workflows/ci.yml` runs on every push to `main` and every pull request targeting
`main`; a concurrency group per ref cancels superseded runs. It uses **one sequential
`ci` job** (Option A) so the local Supabase stack starts once and is shared by
`pnpm test:e2e`, `pnpm verify:rls` and `pnpm verify:tenancy`.

Steps on `ubuntu-latest` (job timeout 30 minutes):

1. `pnpm/action-setup@v4` (pnpm `12.27.0`, from `packageManager`) before
   `actions/setup-node@v4` with `node-version-file: .nvmrc` and `cache: pnpm` — pnpm has
   to be on `PATH` first for the built-in pnpm cache to resolve the store
2. `pnpm install --frozen-lockfile`
3. `pnpm check` (typecheck, lint, format:check, unit tests, build)
4. `pnpm worker:dry-run` (local Wrangler bundle of the production config — no Cloudflare
   credentials, no deploy; this workflow never deploys the Worker)
5. `supabase/setup-cli@v1` pinned to `3.6.0` (matches `devDependencies.supabase`)
6. `supabase start` (10 minute timeout, captured log printed on failure, then polls the
   REST endpoint on port 54421 until it responds) and `supabase db reset --no-seed` to
   prove the migrations replay from scratch
7. `pnpm exec playwright install --with-deps chromium`
8. `pnpm test:e2e` — `playwright.config.ts` reads the API URL and anon key from
   `supabase status -o env` at config load, so no extra env export step is needed
9. `pnpm verify:rls` against the same running stack
10. `pnpm verify:tenancy` for the tenancy RLS/RBAC checks
11. On failure: uploads `playwright-report/` and `test-results/` (retention 14 days)
12. Cleanup with `supabase stop --no-backup` whenever the stack was started (even after a
    failed test or RLS step)

No secrets are referenced or required — the workflow uses the public local Supabase demo
stack and runs on fork pull requests (`pull_request`, never `pull_request_target`).
Supabase's `start` output is captured to a file and only printed if it fails, keeping
demo keys out of the job log.

Worker releases are separate: `.github/workflows/worker-release.yml` is manual/tag-only,
uses protected GitHub Environments and is documented in
[docs/RUNBOOKS.md](docs/RUNBOOKS.md).

**Branch protection (manual, one-time):** after the first green run, open GitHub →
Settings → Branches → protect `main` → enable "Require status checks to pass before
merging" and select the `ci` check.

## Documentation

- [Architecture overview](docs/ARCHITECTURE.md) — control/build/serving planes, marked by status
- [Roadmap](docs/ROADMAP.md) — completed work, remaining phases, step-by-step plan and gates
- [Progress log](docs/PROGRESS.md) — what each step shipped and what is next
- [Full project report](docs/REPORT.md) — consolidated record of all completed steps, decisions and evidence
- [Runbooks](docs/RUNBOOKS.md) — Worker release/rollback, KV route rebuild/repair, drift check and `sync-site-route` procedures

## Security notes

- `.env*` is git-ignored except `.env.example`; no secrets are committed.
- Only `VITE_`-prefixed values reach the client, and all of them are validated.
- Cloudflare credentials (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
  `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_SITES_ROOT_DOMAIN`, `CLOUDFLARE_SITES_KV_NAMESPACE_ID`)
  are server-side only. They live in `process.env` for Edge Functions/Workers, never in
  `VITE_` variables or `src/`, and are never committed (`.env.example` has empty
  placeholders only). The `sync-site-route` Edge Function uses the anon key plus the
  caller's token, never `service_role`. The operator-only KV rebuild and drift-check CLIs
  (`scripts/rebuild-site-routes.mjs`, `scripts/check-site-routes.mjs`) read
  `SUPABASE_SERVICE_ROLE_KEY` server-side from the git-ignored env file and never print,
  log or commit it. Worker releases use a protected GitHub Environment secret
  (`CLOUDFLARE_API_TOKEN`) and variables (`CLOUDFLARE_ACCOUNT_ID`, `WORKER_SMOKE_URL`,
  `WORKER_SMOKE_ROOT_DOMAIN`); no token or account/zone id is stored in `wrangler.toml`,
  passed on a command line or printed in logs, and pull-request CI runs dry-run only with
  no Cloudflare credentials.
- The browser client only ever uses the **public anon/publishable key**. `service_role`
  (legacy JWT role) and `sb_secret_` keys are rejected by the env schema before startup.
- Tenant isolation is enforced by **Postgres RLS**, verified by `pnpm verify:rls` and
  `pnpm verify:tenancy`; the UI
  filters are convenience only and never a security boundary.
- No `dangerouslySetInnerHTML` anywhere in the codebase.
- Error screens never echo supplied values, and the error boundary never prints raw
  error text to users (details go to the console).
- Components never call `supabase.auth` directly: all auth calls go through
  `src/features/auth/api.ts`; organization/member/invitation calls go through
  `src/features/organizations/api.ts`.
- Passwords, tokens and full session objects are never logged or manually persisted.
- Invitation tokens are secret bearer values: never log them, keep them out of query
  strings (the invite route is `/invitations/:token`), and exclude `/invitations/*` from
  analytics or session-replay tools.
- `platform_admins` has no RLS policies and no privileges for `anon`/`authenticated`;
  never query it from the browser.
- Tenant schema, RBAC, organization/team UI, sites/subdomains, plan-limit enforcement,
  the Router Worker, the server-side KV route sync/rebuild path and the read-only KV
  drift check are BUILT (Steps 2.1-2.4, 3.1-3.2b, 4.1-4.3 and 4.4A). Site content,
  uploads, deployments, custom domains, R2 storage, hosted deployment and billing are
  PLANNED for later phases; dashboard invocation of route sync and the full staging
  serving e2e are pending staging integration.
