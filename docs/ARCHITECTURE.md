# Architecture

Status legend: **BUILT** (in this repository today), **PLANNED** (designed, not
implemented), **NOT BUILT** (no design decision recorded yet).

## 1. Product shape

A multi-tenant SaaS for publishing customer websites. A customer gets a subdomain such
as `<handle>.<sites-root-domain>`; later phases add custom domains, DNS management,
GitHub-driven deploys and billing.

Two hard constraints shape every plane below:

1. **Customer code never runs in the application backend.** Uploaded sites are built and
   served in isolated infrastructure, never in the dashboard's process or database.
2. **Tenant isolation and authorization live in trusted backend/database layers**, not in
   UI checks. Nothing in this repository is an authorization boundary.

## 2. Planes

| Plane         | Responsibility                                          | Technology                                                                 | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------- | ------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard SPA | Operator UI: overview, sites, domains, deploys, billing | React, Vite, TypeScript, Tailwind, React Router, TanStack Query, RHF + Zod | **BUILT**: shell, routing, tokens, env validation, error handling, auth pages, AuthProvider and ProtectedRoute, organization switcher, active-organization context in the shell, permission-aware navigation, organization-scoped overview, team management page, invitation acceptance page, sites list/detail and subdomain reserve/release. Screens for domains/deploys/billing are **PLANNED**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Control plane | Tenancy, auth, metadata, jobs, RLS, consent/audit       | Supabase (Postgres, Auth, RLS, Storage, Edge Functions)                    | **BUILT**: `profiles` table + auth flows (email sign-up/sign-in/sign-out/password reset), tenancy schema (`organizations`, `organization_members`, `invitations`, `platform_admins`) with RLS, DB-enforced RBAC and personal-org trigger, generated types, typed browser client. Tenancy **UI** (org switcher, team management, invitations) is **BUILT** for Steps 2.1-2.2; plans, plan limits (`plans`, `plan_limits`, `check_plan_limit`, `get_plan_limit`) and immutable `audit_logs` with owner/admin read access are **BUILT** for Step 2.4; `sites` + `subdomains` with RLS, plan-limit triggers, integrity checks and audit are **BUILT** for Steps 4.1-4.2; the `sync-site-route` Edge Function (KV route sync) is **BUILT** for Step 4.3 (unit-tested, not deployed); concurrent plan-limit proof and the read-only KV/DB reconciliation check are **BUILT** for Step 4.4A; payments/billing (Phase 11), other tables (domains, deployments) and other Edge Functions are **PLANNED** |
| Build plane   | Pull a customer's site, install, build, store artefacts | Cloudflare Workers, Containers, Queues, R2                                 | **PLANNED**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Serving plane | Serve published sites on subdomains and custom domains  | Cloudflare Workers, R2, KV                                                 | **PARTIAL (Steps 3.2b, 3.3, 4.3, 4.4A)**: Router Worker deployed on `livocal.tech` with a protected release/rollback pipeline (Step 3.3), reads the `SITES` KV binding and serves a placeholder for active routes; KV route contract + server-side sync/rebuild modules and the read-only `pnpm check:kv` drift check built and unit-tested; **PLANNED**: R2 artefact serving (Phase 5), custom domains (Phase 8), full staging serving e2e                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Edge/DNS      | Wildcard DNS, custom-domain validation, certificates    | Cloudflare                                                                 | **BUILT (Steps 3.1–3.3, 4.3, 4.4A)**: server-side env validation, API client (incl. read-only `getKvValue`), Router Worker deployed on `livocal.tech` (`*.livocal.tech/*` route, `SITES` KV binding), staging/production Wrangler environments and protected release workflow in `wrangler.toml` / `.github/workflows/worker-release.yml`; **PLANNED**: R2 artefact serving, certificates/custom domains (Phase 5, 8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| CI            | Typecheck, lint, format, unit tests, build, e2e, RLS    | GitHub Actions                                                             | **BUILT**: `.github/workflows/ci.yml` — one sequential `ci` job on push/PR to `main` with local Supabase stack and Worker dry-run; `.github/workflows/worker-release.yml` — manual/tag-only protected Worker release/rollback (Step 3.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The dashboard talks to Supabase Auth (`/auth/v1`) and PostgREST (`/rest/v1`) on the local
Supabase stack when a user signs in, signs up, resets a password, loads their profile or
manages sites/subdomains. Server-side modules (`supabase/functions/`) call Cloudflare only
from the `sync-site-route` Edge Function source and the operator rebuild/check CLIs; the
deployed Router Worker reads the `SITES` KV binding. No build or serving content plane
exists yet and no hosted Supabase project is configured.

## 3. Repository layout (BUILT)

```text
src/
  app/                 composition root
    App.tsx            error boundary â†’ config provider â†’ query provider â†’ router
    router.tsx         route table (exported for tests) + browser router
    providers.tsx      QueryClientProvider (one client per app instance)
    query-client.ts    documented TanStack Query defaults
    app-config-*.tsx   validated config via React context (useAppConfig)
    RootLayout.tsx     skip link + <Outlet/>
  config/
    env.ts             Zod schema, readEnv(), frozen AppConfig, envResult singleton
    app.ts             product constants (name, tagline)
  features/
    auth/              AuthProvider, ProtectedRoute, auth API boundary, schemas, pages
    organizations/     OrganizationProvider, OrganizationSwitcher, TeamPage, InvitationPage, api, schemas
    sites/             SitesPage, SiteDetailPage, typed sites/subdomains API, schemas
    landing/           public page
    dashboard/         layout, nav model, mobile drawer, account/sign-out, overview screen
    errors/            not-found, route error, configuration error
    profile/           typed data access for the signed-in user's profile
  components/
    ErrorBoundary.tsx  global render-error boundary
    ui/                Button (+ shared button styles), Badge
  lib/                 framework-agnostic helpers (cn) and supabase/ typed browser client
  routes/              path constants
  styles/              Tailwind entry + design tokens
  types/database.ts    generated from the local Supabase schema
supabase/
  config.toml          local stack: ports 54421/54422, auth, disabled services
  migrations/*.sql     five migrations: profiles, tenancy, invitations, plans/limits/audit, sites/subdomains
  functions/_shared/   server-side helpers (never imported by src/):
    env.ts               Zod validation of CLOUDFLARE_* server variables
    cloudflare/client.ts Cloudflare API client (verifyToken, zones, DNS records, KV put/get/delete/list)
    cloudflare/site-route.ts  KV route contract (build/parse/sync/delete, host-under-root)
    cloudflare/kv-store.ts / site-route-sync.ts / site-route-rebuild.ts  KV adapter, per-site sync, rebuild planner/applier
    cloudflare/site-route-snapshot.ts  shared operator Postgres snapshot loader (service-role REST, pagination)
    cloudflare/site-route-reconcile.ts read-only KV/DB drift check (missing/mismatch/orphan, key names only)
    cloudflare/site-route-check-output.ts  check:kv output and exit-code formatter (counts/key names only)
  functions/sync-site-route/  Edge Function HTTP handler, Supabase gateway and Deno serve entry (not deployed)
scripts/check-site-routes.mjs  read-only KV route drift check CLI (pnpm check:kv; exit 0 clean / 1 drift)
scripts/rebuild-site-routes.mjs  operator-only KV rebuild CLI (dry-run default, --apply gate, shared snapshot loader)
scripts/worker-smoke.mjs  post-deploy Worker smoke check (health + host parsing, GET only)
scripts/worker-version-id.mjs  extracts the Worker Version ID from captured deploy output
scripts/verify-rls.mjs RLS isolation proof (needs the local stack)
scripts/verify-tenancy-rls.mjs  tenancy RLS/RBAC/plan/site/audit/concurrency proof (136 checks, needs the local stack)
.github/workflows/worker-release.yml  protected manual/tag-only Worker release + rollback
wrangler.toml          Workers config: production route/KV + isolated [env.staging]
workers/router/        deployed Router Worker source + smoke-check/release-log helpers
docs/RUNBOOKS.md       Worker release/rollback, KV rebuild/repair and sync-site-route runbooks
tests/{unit,e2e}/
```

### Dependency direction

`app` â†’ `features` â†’ `components`/`lib` â†’ `config`. `config/env.ts` is the only module
allowed to read `import.meta.env` (enforced by `no-restricted-syntax` in `eslint.config.js`).
Paths use the `@/` alias mapped to `src/`.

### Why a context instead of a global import

`envResult` is validated at module load but may be invalid. The entry point decides what
to render (app vs. configuration error screen) and passes the frozen `AppConfig` into
`AppConfigProvider`. Components therefore cannot observe a half-valid config and cannot
branch on failure.

## 4. Runtime flow (BUILT)

1. `index.html` loads `src/main.tsx`.
2. `readEnv(import.meta.env)` validates the five `VITE_*` variables with Zod.
3. On failure: `ConfigErrorScreen` lists variable names and the failed rule (never values).
4. On success: `App` mounts `ErrorBoundary` â†’ `AppConfigProvider` â†’ `AppProviders`
   (`QueryClientProvider` â†’ `AuthProvider`) â†’ `RouterProvider`.
5. Routes: `/` landing, `/login`, `/signup`, `/forgot-password`, `/reset-password`,
   `/auth/callback`; `/dashboard` wrapped in `ProtectedRoute`; `*` not found.

### Auth flow (BUILT)

```text
AuthProvider (session in memory, subscribes to onAuthStateChange)
      â”‚ exposes: user, session, isLoading, signIn, signUp, signOut, resetPassword
      â–¼
ProtectedRoute â”€â”€ isLoading â†’ <AuthLoading/> (no flash of /login)
      â”œâ”€ user === null â†’ <Navigate to="/login" state={{ from: location }} />
      â””â”€ user exists   â†’ <DashboardLayout/> â†’ DashboardAccount (email + Sign out)
```

- **API boundary:** `src/features/auth/api.ts` is the only module that calls
  `supabase.auth` (`signUp`, `signInWithPassword`, `signOut`, `resetPasswordForEmail`,
  `updateUser`, `getSession`, `onAuthStateChange`, `exchangeCodeForSession`). Supabase
  errors are mapped to static messages so raw provider text never reaches the UI.
- **Validation:** `schemas.ts` defines `signInSchema`, `signUpSchema`,
  `resetPasswordSchema`, `updatePasswordSchema` (Zod, used with `zodResolver`).
- **Redirect URLs:** every `emailRedirectTo` / `redirectTo` is built from
  `VITE_DASHBOARD_URL` (`/auth/callback`, `/auth/callback?next=/reset-password`). The
  `next` parameter and `location.state.from` are validated as in-app paths, preventing
  open redirects.
- **Callback:** `/auth/callback` exchanges the PKCE `code`, waits for the provider to
  expose the user, then navigates to `next` (default `/dashboard`). Invalid or expired
  links render an error page linking to `/login`.
- **Reset password:** `/reset-password` requires an active recovery session; without one
  it redirects to `/forgot-password`. Success signs out and returns to `/login` with a
  confirmation message. Forgot-password shows a generic confirmation for every non-network
  outcome (no account enumeration).
- **Sign-out:** clears the session and performs a full navigation to `/`; any later visit
  to `/dashboard` is redirected to `/login`.
- **Local email:** confirmation is disabled in `supabase/config.toml` (local only);
  recovery emails are captured by Mailpit on port 54424.
- **Roles / RBAC / organizations:** **PLANNED** for Phase 2. Today every authenticated
  user is a plain user who can read and update only their own `public.profiles` row.

Rejected input never reaches the UI: the config error screen is the only surface that
exposes validation messages, and those messages are static strings chosen by developers.

## 5. Control plane: profiles and RLS (BUILT)

One migration, `supabase/migrations/20261214120000_create_profiles.sql`, defines the first
control-plane object.

```text
auth.users (1) â”€â”€cascade deleteâ”€â”€ (1) public.profiles
                                      id uuid pk, email, full_name, avatar_url,
                                      created_at, updated_at
                                      RLS: SELECT / UPDATE where auth.uid() = id
```

- **Creation:** `AFTER INSERT ON auth.users` runs `public.handle_new_user()`
  (`security definer`, `set search_path = ''`, `on conflict (id) do nothing`), inserting
  `id` and `email`. Signup therefore cannot fail because of RLS.
- **Privileges:** `revoke all from anon`; `grant select, update to authenticated`.
  `service_role` keeps its default privileges and is used only by trusted tooling, never by
  the browser. Users get no INSERT or DELETE grant.
- **Policies:** `profiles_select_own` and `profiles_update_own`, both `to authenticated`
  with `using ((select auth.uid()) = id)`. UPDATE adds `with check ((select auth.uid()) = id)`
  so a row cannot be re-owned. There is deliberately **no INSERT and no DELETE policy**:
  rows are created by the trigger and removed by the cascade.
- **updated_at:** `set_updated_at()` BEFORE UPDATE trigger, `security invoker`.
- **Verification:** `pnpm verify:rls` signs up two real users through the local Auth API and
  asserts read/update isolation, blocked ownership transfer, blocked INSERT/DELETE and
  anonymous denial. 13/13 checks pass (evidence in `docs/PROGRESS.md`).
- **Types and client:** `src/types/database.ts` is generated
  (`pnpm supabase:types`) and committed; `src/lib/supabase/client.ts` memoises
  `SupabaseClient<Database>` from validated public config; `src/features/profile/api.ts`
  is the typed access layer (no UI yet).

Auth flows (email sign-up / sign-in / sign-out / password reset) are **BUILT** in the
dashboard and run against Supabase Auth. Tenancy schema, RLS and RBAC are **BUILT** in
`20261215090000_create_tenancy.sql` (section 6); the tenancy UI (organization switcher,
team management, invitations) is **PLANNED** for Steps 2.2-2.3, and tables such as sites,
domains and plans are **NOT BUILT**.

## 6. Tenancy: organizations, RBAC, invitations and team UI (BUILT)

Migration `supabase/migrations/20261215090000_create_tenancy.sql`. Every table in this and
later phases that belongs to a tenant carries `organization_id`.

```text
organizations (1) â”€â”€< organization_members >â”€â”€ (1) auth.users
       â”‚                      role: owner | admin | member
       â”œâ”€â”€< invitations (email, role admin|member, token, expires_at, accepted_at)
       â””â”€â”€ platform_admins (user_id â†’ auth.users; no RLS policies, service_role only)
```

**Tables**

- `organizations`: `id`, `name`, `slug` (unique, URL-safe check constraint), `is_personal`,
  timestamps (`set_updated_at` trigger).
- `organization_members`: unique `(organization_id, user_id)`, `role` CHECK
  `('owner','admin','member')`, indexes on `user_id` and `organization_id`,
  `set_updated_at` trigger.
- `invitations`: `role` CHECK `('admin','member')` (owner cannot be invited), 64-char hex
  `token` default `encode(extensions.gen_random_bytes(32),'hex')`, `expires_at` default
  `now() + 7 days`, partial unique index on `(organization_id, lower(email))` where
  `accepted_at is null`, index on `lower(email)` (token is indexed by its UNIQUE
  constraint).
- `platform_admins`: `user_id` PK, `granted_at`. Privileges revoked from `anon` and
  `authenticated`, RLS enabled with **no policies** â†’ only `service_role`/`postgres` can
  read or write.

**Personal organization on signup**

`public.handle_new_user()` (existing `on_auth_user_created` trigger) now inserts the
profile row and then calls `public.ensure_personal_organization(user_id, email,
full_name)` inside an exception block:

- It is idempotent: if the user already has an `is_personal` organization, it returns it
  and creates nothing.
- Name is the full name, else the email local part, else "Personal". Slug is the
  name-derived base plus the first 8 hex characters of the user id; on a slug collision it
  retries with a random 6-hex suffix (up to 5 attempts). The partial unique constraint /
  `on conflict (slug) do nothing` makes retries safe.
- Creates the organization and an `owner` membership row (`on conflict do nothing`).
- Any failure is caught and logged with `RAISE WARNING` (Postgres/Supabase logs); signup
  still succeeds with the profile row.

**Membership helpers and RLS**

- `public.is_org_member(org_id)` and `public.is_org_admin(org_id)`: `security definer`,
  `stable`, `search_path = ''`, execute granted to `authenticated` (revoked from
  `public`/`anon`). Policies call these helpers so `organization_members` can reference
  itself without recursion.
- `organizations`: SELECT for members; INSERT for any authenticated user with
  `is_personal = false` (the `AFTER INSERT` trigger `handle_new_organization` adds the
  creator as `owner`); UPDATE for owners/admins; no DELETE policy. Because of the trigger,
  clients should `INSERT` without `RETURNING` and then `SELECT` the row.
- `organization_members`: SELECT for members of the same organization; INSERT/UPDATE/DELETE
  for owners/admins.
- `invitations`: SELECT for owners/admins or when `lower(email)` equals the caller's JWT
  email; INSERT for owners/admins with `invited_by = auth.uid()`; UPDATE for owners/admins
  (revoke) or the invitee while `accepted_at is null` (accept).
- `platform_admins`: no policy, no grants.

**RBAC enforced in Postgres (trigger `organization_members_integrity`)**

- Only existing owners can insert a row with role `owner` (or bootstrap the first owner of
  an owner-less organization), promote anyone to `owner`, update/delete an owner row, or
  grant ownership.
- `organization_id` and `user_id` cannot be changed on an existing membership.
- The last owner of an organization can be neither demoted nor deleted (`23514`). Cascade
  deletes from `organizations` or `auth.users` are allowed because the parent row is already
  gone when the trigger runs.
- Members have no UPDATE/DELETE policy at all, so a member cannot change any role â€”
  self-promotion attempts affect zero rows.
- `invitations_enforce_update` trigger: an invitee may only set `accepted_at`; every other
  column (including `role`) is immutable for non-admins, closing self-upgrade through
  acceptance.
- Trusted SQL / `service_role` sessions (`auth.uid() is null`) bypass the actor checks but
  still keep the last-owner invariant.

**Verification:** `pnpm verify:tenancy` (66 checks) and `pnpm verify:rls` (13 checks) run
against the local stack and in CI.

### Step 2.2 â€” organization/team frontend, API layer and invitation acceptance (BUILT)

Migration `20261215120000_add_accept_invitation_rpc.sql`:

- `public.accept_invitation(p_token text) returns uuid`: security definer, `search_path = ''`,
  execute only for `authenticated`. Looks up the invitation by token, then raises distinct
  errors for not found, already accepted, expired, or email mismatch (compares
  `lower(email)` with the caller's JWT `email` claim). Inserts
  `organization_members (organization_id, user_id, role)` with `on conflict do nothing`,
  stamps `accepted_at = now()`, and returns the organization id. The membership insert runs
  as the function owner, so the invitee does not need INSERT privileges on members.
- `public.get_invitation_preview(p_token text)`: stable security-definer read granted to
  `anon` and `authenticated`. Requires the 256-bit random token and returns only
  organization name, role, inviter email, expiry/`is_expired`, `accepted_at`, and
  `is_member` for the caller â€” never the invitee email or other tokens. Needed because
  RLS intentionally hides invitation rows from anonymous visitors and non-admin users.
- `public.list_organization_members(p_org_id uuid)`: security definer; raises `42501`
  unless the caller is a member of that organization, then returns member rows joined with
  `profiles` (email, full_name) â€” `profiles` RLS still restricts direct reads to the own
  profile.
- New `invitations` DELETE policy for organization owners/admins (and DELETE grant), so
  "Revoke" deletes the pending invitation row. Existing policies are untouched.
- `ensure_personal_organization` replaced (`create or replace`) to trim the slug base after
  truncation; a local-part whose 25th character was `-` previously produced a `--` slug
  that failed the slug CHECK and left the new user without a personal organization (signup
  still succeeded and a warning was logged).

Frontend (all calls go through `src/features/organizations/api.ts`, typed browser client
only, no service_role):

- **API layer:** `listMyOrganizations` (memberships joined with organizations, personal
  first), `getOrganization`, `createOrganization` (client-generated URL-safe slug with
  random suffix + retry on `23505`, INSERT without RETURNING then SELECT),
  `listMembers`, `updateMemberRole`, `removeMember`, `createInvitation` (returns the token
  once for the invite link), `listInvitations` (never selects tokens), `revokeInvitation`,
  `acceptInvitation`, `getInvitationPreview`, `buildInvitationUrl` (from
  `VITE_DASHBOARD_URL`). Results are a typed `{ ok, data } | { ok, error }` union;
  PostgREST/trigger/RPC errors map to static user-facing messages (owner-only triggers,
  last-owner, invitation RPC errors, `42501` RLS â†’ "You do not have permissionâ€¦",
  network, unknown). Query helpers wrap the same functions for TanStack Query.
- **OrganizationProvider:** mounted in `AppProviders` inside `AuthProvider` (so it is
  available to the dashboard and the public invitation page, and only fetches when a user
  is signed in). Reconciles the active organization from the stored id â†’
  personal organization â†’ first organization, keeps a ref of the latest list so
  `refreshOrganizations()` followed by `switchOrganization(newId)` (invitation accept)
  works synchronously, and persists only the active id under `livocal:active-org-id`.
- **OrganizationSwitcher:** disclosure popover in the sidebar and mobile drawer with role
  badges, `aria-expanded`/`aria-controls`, Escape-to-close with focus restore, and an
  inline "Create organization" form (React Hook Form + Zod).
- **TeamPage (`/dashboard/team`):** members with role badges and controls based on the
  viewer's role â€” owners get `member`/`admin`/`owner` selects and remove (disabled for the
  last owner); admins get `member`/`admin` selects and remove only for non-owner rows;
  members get a read-only list and "Only admins can invite members". Owners/admins see
  the invite form, the generated invite link with copy button, and pending invitations
  with revoke. Errors from triggers are shown as mapped messages.
- **InvitationPage (`/invitations/:token`, public):** token in the path (excluded from
  analytics by convention; documented in README). Uses `get_invitation_preview` to show
  details and states: anonymous â†’ sign-in/sign-up links that carry the invitation path in
  router state (`from`); authenticated pending â†’ "Accept invitation" (RPC â†’
  refresh + switch + redirect to `/dashboard`); already a member â†’ "Open organization";
  accepted / expired / unavailable â†’ message + link to `/dashboard`. Accepted invitation
  links are plaintext in the URL path only for the invitee who received them; tokens are
  never logged.
- **Auth redirect preservation:** `SignupPage` now honours `location.state.from` (like
  `LoginPage`), and the login/signup cross links carry it forward, so accepting an invite
  works through the existing auth flow.
- **RBAC UI rule:** controls are hidden/limited to avoid impossible actions, but the
  database triggers from Step 2.1 remain the enforcement; UI never assumes bypass.

### Step 2.3 — Dashboard shell context and permission-aware navigation (BUILT)

- **Shell context:** `ActiveOrganizationSummary` (active organization name + "Your role"
  badge) is rendered under the `OrganizationSwitcher` in both the desktop sidebar and the
  mobile drawer. It shows a neutral "Loading organization…" placeholder while loading, a
  retryable error alert when `OrganizationProvider` fails, and a zero-organization note
  with a pointer to the switcher's create form — never a fabricated organization.
- **Overview page:** `/dashboard` renders only real data that exists today — the active
  organization name and viewer role — plus a clearly marked static placeholder ("Your
  websites, subdomains, and deployments will appear here"), a shortcut link to the built
  Team page ("Manage members") and disabled "Coming soon" rows for Sites/Domains/Deploys/
  Billing. No counts, charts or simulated metrics exist anywhere on the page. The earlier
  "Active configuration" block was removed so the overview stays strictly
  organization-scoped.
- **Permission-aware navigation:** Overview and Team remain live links for every role;
  members see Team too and the Team page renders read-only for them. Disabled items stay
  inert text labelled "Coming soon". The shell itself renders no admin-only actions
  (invite/role/remove controls only exist on the Team page, gated by the viewer's role).
- **Context propagation and cache safety:** every component reads the active organization
  through `useOrganization()` — nothing re-fetches the organization list outside
  `OrganizationProvider`. Active selection is persisted per user
  (`livocal:active-org-id:<userId>`); the legacy unscoped key is deleted on load. A
  successful `switchOrganization` clears TanStack Query caches whose keys start with
  `['organizations']` (member/invitation queries are keyed by organization id) so data from
  the previous organization is never shown as current, and the Team page mounts its
  content keyed by organization id so local state (created invite link, errors, form
  values) resets on switch.
- **Switch failure and empty states:** `switchOrganization(orgId)` returns `false`, keeps
  the previous active organization selected and records a mapped error when the id is not
  among the user's organizations; `refreshOrganizations()` clears or surfaces the error.
  Routes that need an organization (`/dashboard/team`) show a loading status, an error
  alert with retry, or a zero-organization note instead of a blank page.
- **Invitation integration:** after accepting an invitation the page refreshes
  organizations, switches to the joined organization and navigates to `/dashboard`; an
  already-member visitor gets "You are already a member" with "Open organization", which
  reuses the same refresh → switch → navigate flow so the joined organization is active
  on the dashboard. Sign-in/sign-up return paths for anonymous visitors are unchanged.

### Step 2.4 — Plans, plan limits and audit logging (BUILT; billing PLANNED for Phase 11)

Migration `20261215130000_add_plans_limits_audit.sql`:

- **`plans` / `plan_limits`:** seeded idempotently with placeholder tiers
  `free`/`starter`/`pro`/`business` (`sort_order` 1-4, USD prices in cents) and limits
  `subdomains`, `websites`, `storage_mb`, `deployments_per_month`, `custom_domains`
  (-1 = unlimited). Values are placeholders, configurable in the tables and never
  hardcoded in application code. RLS enabled with a public SELECT policy; SELECT granted
  to `anon` and `authenticated`; no write grants/policies (only `service_role` can
  modify).
- **Organization plan columns:** `organizations.plan_id` (text, NOT NULL, default `free`,
  FK → `plans.id`), `plan_started_at` (default `now()`), `plan_expires_at` (nullable).
  Existing organizations are backfilled to `free` by the column default. The
  `organizations_protect_plan` BEFORE INSERT/UPDATE trigger blocks authenticated users
  from assigning a paid plan on insert or changing `plan_id`/`plan_started_at`/
  `plan_expires_at` (only `service_role`, trusted SQL or a future billing RPC may change
  them). `handle_new_organization` / `ensure_personal_organization` are unaffected and new
  organizations receive `free` from the column default.
- **`audit_logs`:** immutable table (`id`, `organization_id` cascade, `actor_user_id`
  set-null on user delete, `action`, `target_type`, `target_id`, `metadata` jsonb,
  `created_at`; indexes on `(organization_id, created_at desc)` and
  `(organization_id, action)`). RLS enabled: SELECT policy `is_org_admin(organization_id)`
  for `authenticated`; SELECT granted to `authenticated` only; no INSERT/UPDATE/DELETE
  grants or policies (service_role can delete for retention).
- **Audit recording:** `public.record_audit_log(org, actor, action, target_type, target_id,
metadata)` security definer (`search_path = ''`, execute revoked from
  `public`/`anon`/`authenticated`). It wraps the insert in `BEGIN … EXCEPTION WHEN OTHERS
THEN RAISE WARNING` so a failed audit write never rolls back the main operation.
  Security-definer AFTER triggers call it for:
  - `organization.created` — AFTER INSERT organizations (actor = `auth.uid()`; during
    signup `ensure_personal_organization` sets `app.audit_actor_user_id` to the new user;
    service_role inserts give actor NULL; metadata `{is_personal, plan_id}`);
  - `member.invited` — AFTER INSERT invitations (actor = `invited_by`, metadata `{role}`);
  - `invitation.accepted` — AFTER UPDATE invitations when `accepted_at` goes null → set
    (actor = `auth.uid()` = accepting user, metadata `{role}`);
  - `invitation.revoked` — AFTER DELETE invitations (actor = `auth.uid()` if available,
    metadata `{role}`; skipped when the parent organization is being deleted);
  - `member.role_changed` — AFTER UPDATE organization_members when role changes (actor =
    acting user, metadata `{from, to}`);
  - `member.removed` — AFTER DELETE organization_members (actor = acting user, metadata
    `{role}`);
  - `plan.changed` — AFTER UPDATE organizations when `plan_id` changes (actor NULL for
    system/billing unless `app.audit_actor_user_id` is set, metadata `{from, to}`).
    Metadata never includes invitation tokens, invitee/other emails, passwords or secrets
    (verified across all rows by the verification script).
- **Plan limit contract:** `get_plan_limit(p_org_id, p_limit_key)` returns the integer
  limit for the organization's current plan (-1 = unlimited); it raises `42501` when an
  authenticated caller is not a member of the organization (service_role / trusted SQL is
  allowed), raises when the organization has no plan and raises a clear configuration
  error for an unknown `limit_key`. `check_plan_limit(p_org_id, p_limit_key,
p_current_count)` returns `true` when the limit is -1 or `p_current_count < limit`,
  otherwise `false`; it delegates to `get_plan_limit` for the same security/error rules
  and rejects NULL counts. Both are security definer (`search_path = ''`); execute is
  granted to `authenticated` and `service_role`, revoked from `public`/`anon`.
- **Not enforced yet:** no subdomain/website/deployment/custom-domain tables exist, so no
  insert path calls `check_plan_limit` yet. Phase 11 (payments/billing) will add plan
  upgrade/downgrade flows and `change_plan` RPC; no Stripe/bKash/Nagad or payment code
  exists in this step.

**Verification:** `pnpm verify:tenancy` (107 checks; 41 new plan/limit/audit checks
including a live audit-failure resilience probe with a temporary CHECK constraint) and
`pnpm verify:rls` (13 checks).

**Known gaps (after Step 2.4):** plan limits are a foundation only and are not enforced
on any insert path yet; there is no UI for plans, billing or the audit log; plan changes
are possible only through trusted SQL/service_role (no `change_plan` RPC yet); audit
retention/deletion is service_role only; deleting a user cascades memberships but leaves an
orphaned personal organization (later account-deletion step). Organization deletion has no
policy (service_role/cascade only). Person-to-person transfer of ownership only happens by
promoting another member to `owner` from the Team page. Invitation preview reveals the
organization name and inviter email to anyone holding the 256-bit token (by design).
The personal-organization slug fix only affects new signups; users created before the fix
in a local database without a personal organization keep their (empty) state until they
create an organization.

## 7. Sites and subdomains (Phase 4, Steps 4.1–4.2) (BUILT; content/serving PLANNED)

Migration `supabase/migrations/20261215140000_add_sites_subdomains.sql`:

- **`sites`:** `id`, `organization_id` (cascade), `name` (1-80), `slug` (lowercase 1-24,
  no `--`), `status` (`draft`/`published`/`suspended`/`deleted`), `created_by`
  (defaults to `auth.uid()`, immutable), timestamps. Unique `(organization_id, slug)`.
  Clients have SELECT/INSERT/UPDATE but no DELETE; soft delete is `status = deleted`.
- **`subdomains`:** `site_id` + `organization_id` (cascade), `label` (one DNS label,
  no `--`, reserved infrastructure labels rejected), `root_domain` (bare lowercase),
  generated `hostname = label || '.' || root_domain` (globally unique), `is_primary`
  (at most one per site), `status` (`reserved`/`active`/`disabled`), `created_by`,
  timestamps. Created disabled rows are rejected.
- **RLS:** members read their organization's rows; owners/admins insert/update. Policies
  use `is_org_member`/`is_org_admin`. No client DELETE grants/policies.
- **Plan limits:** `BEFORE INSERT` triggers take a per-organization advisory lock, count
  non-deleted sites (`websites` key) or non-disabled subdomains (`subdomains` key), and call
  `public.check_plan_limit(...)`. The free plan therefore allows one website and one
  subdomain; releasing a subdomain frees its slot.
- **Integrity triggers:** site `organization_id`/`created_by` and subdomain
  `site_id`/`organization_id`/`created_by` are immutable; subdomain organization must match
  its site; deleted sites and disabled subdomains cannot be created.
- **Audit:** `site.created`, `site.updated`, `site.deleted`, `subdomain.created`,
  `subdomain.updated`, `subdomain.released` through the existing security-definer
  `record_audit_log`, metadata limited to status/primary flags.
- **Verification:** `pnpm verify:tenancy` had 133 checks at Step 4.1, including
  cross-tenant site and subdomain isolation, creator spoofing, invalid/reserved/nested
  labels, duplicate hostnames, free-plan limits for both tables, quota release, soft delete
  and audit rows; Step 4.4A adds three concurrency checks for **136** total.

Dashboard (`src/features/sites/`):

- `/dashboard/sites` — organization-scoped list + create form (owners/admins); members
  read-only; no fake counts.
- `/dashboard/sites/:siteId` — site details, subdomain list, reserve/release actions; the
  preview uses `VITE_SITES_ROOT_DOMAIN`; errors map plan-limit/conflict/RLS/invalid cases.
- Navigation now links Sites; Domains/Deploys/Billing remain inert “Coming soon”.
- e2e `tests/e2e/sites.spec.ts` covers create → reserve → reload persistence → free-plan
  limit → list. Unit tests cover schemas, slug generation and the typed API layer.

Not built: site content/upload, R2, builds, deployments, custom domains, per-subdomain
serving and DNS — later phases.

### Step 4.3 — KV route contract, Router lookup and server-side sync/rebuild (built)

- `supabase/functions/_shared/cloudflare/site-route.ts` defines the shared contract:
  key `site:<lower-case-hostname>`, record `{ organizationId, siteId, hostname,
status: 'active', artifactPrefix|null, updatedAt }`. `buildSiteRoute` returns a record
  only for a published site + active subdomain, validates UUIDs/hostname, and normalizes
  case/trailing dots; `parseSiteRoute` fails closed on malformed/non-active values;
  `syncSiteRoute` idempotently writes or deletes; `deleteSiteRoute` removes a key.
- The Router Worker reads the `SITES` KV binding (`KVNamespace`-compatible `get(key)`),
  returns `404` for missing/malformed routes and a clearly marked “route is active”
  placeholder for a valid route. With no binding it keeps the Step 3.2a scaffold response.
  KV read failures return `503`, never another tenant's content.
- `wrangler.toml` binds `SITES` to KV namespace `26478f2dbf904bc0ab15cd358b68e206`
  (identifier, not a secret). Verified live: KV write → `200` placeholder, KV delete →
  `404`.
- Tests: 19 site-route tests (build/parse/serialize/key/sync/delete, idempotency) and
  Router KV lookup tests with an in-memory KV; `pnpm worker:dry-run` passes.
- `supabase/functions/_shared/cloudflare/client.ts` adds KV REST methods `putKvValue`,
  `deleteKvValue` and paginated `listKvKeys` (cursor loop with repeated-cursor and page-cap
  failure, validates response shape, redacts the token in errors); `kv-store.ts` adapts
  them to the `SiteRouteKvWrite` contract.
- `site-route-sync.ts` (`syncSiteRoutesForSite`) verifies every subdomain belongs to the
  site/organization and is one-level under the configured root domain before writing;
  `site-route-rebuild.ts` (`planSiteRouteRebuild` / `applySiteRouteRebuildPlan` /
  `runSiteRouteRebuild`) plans deterministic puts for published+active pairs and deletes
  for orphan `site:` keys, touching nothing outside the `site:` prefix.
- `supabase/functions/sync-site-route/`: HTTP handler (`handler.ts`), Supabase gateway
  (`gateway.ts`, anon key + caller token only: `/auth/v1/user` verification, RLS-scoped
  site/subdomain loads, `is_org_admin` check) and Deno entry (`index.ts`). Validates
  method, JSON content type, 4 KB body limit and exact `{ siteId }` shape; Bearer token
  required; rejects hostnames outside the root and integrity violations before any KV
  write; static error messages, `Cache-Control: no-store`, `X-Content-Type-Options:
nosniff`; CORS only for the exact `DASHBOARD_URL` origin. Server env adds required
  `CLOUDFLARE_SITES_KV_NAMESPACE_ID`; missing config logs variable names only and returns
  static 500.
- `scripts/rebuild-site-routes.mjs` + `pnpm rebuild:kv` (dry-run default) /
  `pnpm rebuild:kv:apply` (explicit approval gate): paginated service-role REST snapshot of
  `sites`/`subdomains`, KV `site:` key listing, fail-closed validation, prints only mode,
  counts and key names. Runbook: [RUNBOOKS.md](RUNBOOKS.md).
- Tests (Node): `kv-store.test.ts` (4), `site-route-rebuild.test.ts` (11),
  `sync-handler.test.ts` (16 incl. root-domain rejection, CORS, auth, body limits, error
  mapping), `sync-gateway.test.ts` (10 incl. timeout, malformed responses, RBAC), plus
  expanded Cloudflare client tests for KV put/delete/list pagination/malformed/repeated
  cursor/limit validation. Full unit suite was 31 files / 370 tests at Step 4.3 (34 files /
  399 tests after the Step 3.3 Worker release tests; 36 files / 436 tests after Step 4.4A;
  37 files / 443 tests after the Step 4.4A deferred-minor hardening). No real network calls.

Not yet done / gated: `sync-site-route` has not been deployed to a hosted Supabase
project and the dashboard does not call it after site/subdomain mutations; local Edge
Runtime is disabled in `supabase/config.toml`, so end-to-end HTTP invocation is pending
staging integration (Step 4.4). Live KV stays empty until an approved
`pnpm rebuild:kv:apply`. R2 artefact serving is Phase 5.

### Step 4.4A — Local concurrency proof and reconciliation check (done; staging e2e pending)

- **Concurrent plan limits:** `scripts/verify-tenancy-rls.mjs` adds three checks
  (133 → 136): two concurrent `sites` inserts in one fresh free-plan organization yield
  exactly one success and one `Plan limit reached for websites` error; two concurrent
  `subdomains` inserts behave the same for `subdomains`; concurrent site inserts into two
  different organizations both succeed. This proves the per-organization advisory lock in
  the existing `enforce_site_plan_limit` / `enforce_subdomain_plan_limit` triggers and
  required no migration. `pnpm verify:tenancy` passes 136/136.
- **Read-only client method:** `CloudflareClient.getKvValue(namespaceId, key)` GETs a raw
  KV value — HTTP 200 returns text (empty string is valid), 404 returns `null`, other
  errors/timeouts/network failures throw typed errors with the token redacted; 8 new tests
  in `tests/unit/cloudflare/client.test.ts` (25 tests in that file), including a stalled
  body-read timeout and `Accept: text/plain` assertion.
- **Shared snapshot loader:** `supabase/functions/_shared/cloudflare/site-route-snapshot.ts`
  exports `readSupabaseOperatorConfig` and `loadSiteRouteSnapshot` (keyset pagination, row
  validation, static errors, 10 s timeout); both `scripts/rebuild-site-routes.mjs` and
  `scripts/check-site-routes.mjs` use it. 23 tests (default fetch, page-limit overflow,
  exact timeout and network failures).
- **Reconciliation module:** `supabase/functions/_shared/cloudflare/site-route-reconcile.ts`
  exports `checkSiteRoutes` (reuses `planSiteRouteRebuild`; returns `activeRoutes`,
  `missingKeys`, `mismatchedKeys`, `orphanKeys`, `checkedValues`, `drift`; reads only
  desired active route keys with bounded concurrency 8 while preserving deterministic order;
  reports key names/counts only, never values; ignores keys outside the `site:` prefix).
  11 tests (canonical fixtures derived with `buildSiteRoute`/`serializeSiteRoute`, custom
  prefix forwarding, bounded concurrency).
- **Drift-check output formatter:** `site-route-check-output.ts` builds the exact clean/drift
  stdout lines and exit codes (`0`/`1`), covered by
  `tests/unit/cloudflare/site-route-check-output.test.ts` (2 tests).
- **Read-only CLI + runbook:** `scripts/check-site-routes.mjs` + `pnpm check:kv` loads the
  Postgres snapshot, lists `site:` keys, compares route values via `getKvValue`, prints
  `Mode: check`, active routes, missing/mismatched/orphan counts and key names only, exits
  `0` when clean / `1` on drift or failure, and never writes KV or calls DNS.
  `docs/RUNBOOKS.md` §1 documents the "Drift / orphan check" (read-only nature, required
  env, findings, exit codes, hosted read approval, remediation via the existing dry-run →
  approved apply flow). `AGENTS.md` records the same rules; `.superpowers` (git-ignored
  SDD scratch) is added to `.prettierignore`.
- **Tests and counts:** full unit suite 37 files / 443 tests (36 / 436 after Step 4.4A;
  34 / 399 before); the deferred-minor hardening added 7 tests (body-read timeout +
  redaction assertion in `client.test.ts` (25 tests), default-fetch/page-limit/timeout tests
  in `site-route-snapshot.test.ts` (23), bounded-concurrency/prefix/canonical-fixture tests
  in `site-route-reconcile.test.ts` (11), and `site-route-check-output.test.ts` (2) pinning
  clean/drift CLI output + exit codes).
  27 Playwright tests, 13/13 profile RLS, 136/136 tenancy; `pnpm worker:dry-run` and
  `pnpm worker:dry-run:staging` pass; `node scripts/check-site-routes.mjs --help` exits 0.
  All tests are local/mocked; no hosted or production resource was touched and no live
  `pnpm check:kv` was run.
- **Not run (gated):** the full staging serving e2e (create org/site/subdomain → publish
  fixture → request hostname → correct content; switch tenant → no leakage) is blocked on
  approval-gated hosted staging (`sync-site-route` deploy + dashboard invocation) and
  Phase 5 R2 content serving.

## 8. Planned data flow (PLANNED)

```text
Dashboard SPA â”€â”€HTTPSâ”€â”€â–¶ Supabase Auth â”€â”€JWTâ”€â”€â–¶ Postgres (RLS per tenant)
      â”‚                                        â”‚
      â”‚                                        â””â”€â–¶ jobs table / queue
      â–¼
Edge Function (control plane) â”€â”€enqueueâ”€â”€â–¶ Build plane (isolated container)
                                                â”‚
                                                â””â”€â–¶ artefacts in R2 â”€â”€â–¶ Serving plane (Worker + KV)
```

Open questions recorded for later steps (not decided here):

- Which queue backend (pg-boss vs. Cloudflare Queues) owns build jobs.
- How build isolation is enforced (container-per-build vs. sandboxed worker) and what the
  blast radius of a malicious repository is.
- Whether custom-domain TLS is Cloudflare-managed or customer-provided.
- Where deployment artefacts are versioned and how rollbacks are expressed.
- How Phase 2 organizations and roles map onto RLS helpers (`auth.uid()` plus membership
  lookups) without weakening the per-user profile policies.
- Hosted Supabase redirect URLs and email templates for production (an approval gate).

## 9. CI pipeline (BUILT)

`.github/workflows/ci.yml` runs on `ubuntu-latest` for every push to `main` and every pull
request targeting `main`. One sequential `ci` job keeps the pipeline simple and lets the
same local Supabase stack serve both the Playwright suite and the RLS checks.

```text
checkout → pnpm (12.27.0) → node (.nvmrc, cache: pnpm) → pnpm install --frozen-lockfile
        → pnpm check (typecheck, lint, format, unit, build)
        → pnpm worker:dry-run (production config, no Cloudflare credentials, no deploy)
        → supabase/setup-cli 3.6.0 → supabase start (+ REST health poll) → db reset --no-seed
        → playwright install chromium → pnpm test:e2e → pnpm verify:rls → pnpm verify:tenancy
        → upload playwright-report on failure → supabase stop --no-backup (always)
```

`worker-release.yml` is separate: manual dispatch or `worker-v*` tag only, no pull-request
trigger, deploy job bound to protected GitHub Environments (`worker-staging` /
`worker-production`) with post-deploy smoke and rollback support; see
[RUNBOOKS.md](RUNBOOKS.md) §3.

- **No secrets:** the workflow only talks to the local Docker stack, so it also runs on
  pull requests from forks (`pull_request`, never `pull_request_target`).
- **Versions are pinned by the repository, not by the workflow:** Node comes from
  `.nvmrc`, pnpm from `packageManager`, the Supabase CLI version matches
  `devDependencies.supabase`.
- **Reliability:** `supabase start` has a 10 minute timeout, its output is captured and
  printed only on failure (keeping demo keys out of logs), and a 60 second REST health
  poll guards against a prematurely "ready" stack.
- **Failure behaviour:** any failing step fails the job; the Playwright report and test
  results are uploaded with `if: failure()`, and containers are stopped with `if: always()`.
- **Branch protection** is a manual one-time setting on GitHub (`ci` check required on
  `main`); it is not configured by code.

## 10. Cloudflare Base (Phase 3)

### Step 3.1 — Server-side foundation (BUILT)

**Status at Step 3.1: scaffolding only.** This step created no Cloudflare resources (DNS
records, Workers, routes, R2 buckets, KV namespaces). Later approved steps added the Router
Worker route and `SITES` KV binding (Step 3.2b), the protected release workflow (Step 3.3)
and the KV sync/rebuild source (Step 4.3). No request is ever made to the real Cloudflare
API in code paths executed by tests or CI.

**Server-side credentials (never in the browser):**

- `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`,
  `CLOUDFLARE_SITES_ROOT_DOMAIN` and `CLOUDFLARE_SITES_KV_NAMESPACE_ID` live only in
  server-side environment variables (the KV id was added in Step 4.3).
- `supabase/functions/_shared/env.ts` validates them with Zod from `process.env` (never
  `import.meta.env`), returns a frozen typed config (`CloudflareServerConfig`) via
  `loadServerEnv()` / `readServerEnv()`, and throws `ServerEnvValidationError` naming each
  failing variable and rule without echoing values.
  - token: non-empty, no whitespace, must not start with `Bearer `;
  - account/zone ids: non-empty, no whitespace (Cloudflare ids are normally 32-char hex);
  - sites root domain: bare lowercase hostname (no protocol, port, path or trailing dot);
  - KV namespace id: non-empty id, no whitespace.
- Step 4.3 additionally reads `DASHBOARD_URL` (CORS origin for `sync-site-route`) in the
  function entry; the operator rebuild and drift-check CLIs read `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` from the server-side git-ignored environment only. These are
  never `VITE_` variables and never read by `src/`.
- These values are never `VITE_` variables and are never read by `src/config/env.ts` or
  any client code. For deployed Edge Functions they are set with `supabase secrets set`;
  locally they belong in a git-ignored env file. `.env.example` holds empty placeholders
  only. The Worker release workflow reads `CLOUDFLARE_API_TOKEN` (protected GitHub
  Environment secret) and `CLOUDFLARE_ACCOUNT_ID` (environment variable) at deploy time;
  neither is stored in `wrangler.toml` or printed in logs.
- **Import boundary:** ESLint `no-restricted-imports` blocks `src/**` from importing
  `supabase/functions/**`, and `tests/unit/cloudflare/import-boundary.test.ts` scans `src/`
  for any such import or raw reference.

**Cloudflare API client (`supabase/functions/_shared/cloudflare/client.ts`):**

- Framework-agnostic (no Supabase imports) so it can be reused from Workers later.
- `CloudflareClient` / `createCloudflareClient(config)` with methods `verifyToken`
  (`GET /user/tokens/verify`), `getZone` (`GET /zones/{zone_id}`), `listDnsRecords`
  (`GET /zones/{zone_id}/dns_records`), `createDnsRecord`
  (`POST /zones/{zone_id}/dns_records`), `updateDnsRecord`
  (`PATCH /zones/{zone_id}/dns_records/{record_id}`), `deleteDnsRecord`
  (`DELETE /zones/{zone_id}/dns_records/{record_id}`), Step 4.3 KV methods
  `putKvValue` (`PUT .../storage/kv/namespaces/{id}/values/{key}`), `deleteKvValue`
  (`DELETE .../values/{key}`) and `listKvKeys` (`GET .../keys`, cursor-paginated), and
  the Step 4.4A read-only `getKvValue` (`GET .../values/{key}`; 404 → `null`, raw text
  otherwise).
- Base URL `https://api.cloudflare.com/client/v4`; sends `Authorization: Bearer <token>`
  and `Content-Type: application/json`; parses the Cloudflare envelope
  `{ success, errors, messages, result }`.
- Typed errors: `CloudflareApiError` (HTTP status, error codes, sanitized messages, never
  the token) and `CloudflareRequestError` (`kind: 'timeout' | 'network'`). Requests use an
  `AbortController` with a configurable timeout (default 10 s). The token is never logged
  and is redacted from error text if Cloudflare ever echoes it.
- Unit tests mock `fetch` (no real network): request URLs/headers/bodies, success
  parsing, error envelope mapping, token redaction/absence from messages and stack traces,
  AbortController timeout, network failure.

**Wrangler config (`wrangler.toml` at repository root, current state):**

- Single root config: top-level = production `subdomain-workers` for the `livocal.tech`
  zone (public `SITES_ROOT_DOMAIN` var, `*.livocal.tech/*` route, `SITES` KV binding, no
  `workers_dev`), plus `[env.staging]` for the isolated staging Worker
  (`subdomain-workers-staging`, `workers_dev = true`, `routes = []`,
  `SITES_ROOT_DOMAIN = "staging.livocal.tech"`, no production KV id).
- No `account_id`, `zone_id`, API token or secret is committed
  (`CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` come from the protected GitHub
  Environment at release time or local git-ignored env). Wrangler is pinned as
  devDependency `4.173.1`; `pnpm worker:dry-run` / `pnpm worker:dry-run:staging` bundle to
  git-ignored `dist-worker/`. `.wrangler/` local cache is git-ignored.

**Wildcard DNS and routing plan (route deployed; existing proxied wildcard reused):**

- Wildcard DNS record: `*` `AAAA` `100::` **proxied** for the sites root domain
  (`livocal.tech`), plus explicit `A`/`AAAA`/`CNAME` records for `app`, `api` and `www`
  pointing at their respective endpoints. `100::` is Cloudflare's discard prefix used as a
  placeholder origin when the Worker intercepts the request; it is not a real server. In
  practice the zone's pre-existing proxied `*`/apex/`www` A records were reused in Step
  3.2b and no new DNS record was created.
- Worker route plan: `*.livocal.tech/*` → **Router Worker** (Step 3.2), which resolves the
  subdomain to a site and serves content from R2/KV or proxies to the origin.
- **No DNS API call per new subdomain:** because the wildcard record already routes every
  one-level subdomain through the Worker, creating a new customer subdomain needs only a
  database change plus a KV update (Step 4.3) — never a Cloudflare DNS mutation.
- **One-level subdomain limit:** Cloudflare's Free Universal SSL covers the apex
  (`livocal.tech`) and single-level wildcard (`*.livocal.tech`) only. Deeper names such as
  `a.b.livocal.tech` are not covered by that certificate and would need a separate
  certificate (e.g. Advanced Certificate Manager / Total TLS) — unsupported by the
  wildcard-only plan and rejected in future validation.
- Because the explicit `app`/`api`/`www` records are also one level under the root, they
  are covered by the same Universal SSL certificate.

### Steps 3.2a/3.2b — Router Worker source and deployment (BUILT and DEPLOYED)

**Status: source, tests, local dry-run and deployment are complete.** The Worker is live on
the `livocal.tech` zone; the only DNS records are the pre-existing proxied `*`/apex/`www` A
records (no new record was created).

- `workers/router/src/router.ts` — pure request handler with `parseSiteHost` and
  `handleRouterRequest`: normalises the `Host` header (case, port, trailing dot), accepts
  only one-level `<label>.<root>` hosts, rejects apex/outside-root/nested/invalid/reserved
  labels, rejects `xn--` punycode labels, fails closed with `503` when `SITES_ROOT_DOMAIN`
  is missing/invalid, allows only `GET`/`HEAD` (`405` otherwise), serves
  `/__router/health` JSON `{"ok":true,"service":"router","status":"ok"}`, looks up
  `site:<hostname>` in the `SITES` KV binding and serves a clearly marked placeholder for a
  valid active route (`404` for missing/malformed routes, `503` on KV errors). Every
  response sets `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` and never
  echoes the request host.
- `workers/router/src/index.ts` — Worker default `fetch` export delegating with
  `env.SITES_ROOT_DOMAIN` and `env.SITES`.
- `wrangler.toml` — `name = "subdomain-workers"`, `main = "workers/router/src/index.ts"`,
  `compatibility_date = "2026-12-01"`, `workers_dev = false`, `[vars]
SITES_ROOT_DOMAIN = "livocal.tech"`, route `*.livocal.tech/*` on `zone_name =
"livocal.tech"`, KV binding `SITES = 26478f2dbf904bc0ab15cd358b68e206`. No token or
  account/zone id is committed. Wrangler is pinned as devDependency `4.173.1`;
  `pnpm worker:dry-run` bundles to git-ignored `dist-worker/`; `pnpm-workspace.yaml`
  records the approved `esbuild`/`workerd` build scripts.
- `tests/unit/worker/router.test.ts` + `tests/unit/worker/site-route.test.ts` — 38 tests in
  the Node environment against real `Request`/`Response` and an in-memory KV (host parsing,
  reserved labels, nested subdomains, health, placeholder, 404/405/503, HEAD, Worker default
  export, route record contract/sync/delete).
- Live verification (deployed version): health `200`, unknown/reserved hosts `404`, KV
  write → `200` placeholder, KV delete → `404`; the apex is not routed and still returns
  `522` from the previous origin.

Known gaps: R2 artefact serving (Phase 5), the protected release workflow's first approved
staging release/rollback drill (pipeline built in Step 3.3; staging KV namespace and GitHub
Environments pending approval), and deploying/invoking the Step 4.3 `sync-site-route` Edge
Function from the dashboard (source and mocked unit tests exist; staging integration
pending). The wildcard DNS record already existed and is proxied, so no `*` AAAA `100::`
record was needed; `app`/`api`/`www` records were not created because the router reserves
those labels and the apex host is not yet deployed.

### Step 3.3 — Worker release pipeline and environment separation (BUILT; approved release pending)

- `wrangler.toml`: top-level production config plus `[env.staging]`
  (`subdomain-workers-staging`, `workers_dev = true`, explicit `routes = []` overriding
  inherited top-level routes, `SITES_ROOT_DOMAIN = "staging.livocal.tech"`, no production
  KV namespace id). The staging KV namespace is an approval gate (omitted until created).
- `.github/workflows/worker-release.yml`: triggers only on `workflow_dispatch` (environment
  choice `worker-staging`/`worker-production`, optional `rollback_version_id`) or a
  `worker-v*` tag push (production). No pull-request trigger. `verify` runs `pnpm check` +
  both dry-runs with no secrets and enforces the production `worker-v*` tag rule. `deploy`
  is bound to the protected environment expression
  (`github.event_name == 'workflow_dispatch' && inputs.environment || 'worker-production'`),
  reads `CLOUDFLARE_API_TOKEN` (secret) and `CLOUDFLARE_ACCOUNT_ID` / `WORKER_SMOKE_URL` /
  `WORKER_SMOKE_ROOT_DOMAIN` (variables) from that environment, deploys with
  `wrangler deploy` (`--env staging` for staging) or rolls back with `wrangler rollback`
  after strict UUID validation, extracts the Worker Version ID from captured output, writes
  it to the job summary, and runs the smoke script. No secret is passed on a command line
  or printed.
- `workers/router/src/smoke-check.ts` + `scripts/worker-smoke.mjs`: GET-only post-deploy
  smoke — health 200 health JSON, `Cache-Control: no-store`, `nosniff`; host parsing fails
  closed (reserved `www.<root>` 404 when base host is under the root, otherwise
  outside-root base host 404 for non-health paths). Static error messages, no response
  bodies or secrets; also proven against local `wrangler dev` during development.
- `workers/router/src/release-log.ts` + `scripts/worker-version-id.mjs`: extracts the last
  valid `Current Version ID:` / `Worker Version ID:` UUID from ANSI/CRLF Wrangler output
  and prints only the lowercase UUID.
- `package.json`: `worker:dry-run:staging` alongside `worker:dry-run`. `.github/workflows/ci.yml`:
  adds `pnpm worker:dry-run` after `pnpm check` (no credentials, never deploys).
- Tests: `tests/unit/worker/smoke-check.test.ts`, `release-log.test.ts`,
  `release-config.test.ts` (asserts production/staging isolation, no account/zone ids or
  tokens in `wrangler.toml`, PR CI dry-run without secrets/deploy, workflow protection
  shape, rollback path). Real network calls are mocked.
- Runbook: `docs/RUNBOOKS.md` §3 covers one-time GitHub Environment setup, release,
  rollback (workflow or manual `wrangler rollback`), secrets and rotation.

Not yet done (gated): creating the staging KV namespace and staging wildcard DNS/route,
configuring the GitHub Environments/reviewers, and running the first approved
release + rollback drill. Production was not redeployed in this step.

## 11. Not built yet (current non-goals)

No R2 bucket, upload/build/deploy/rollback path, custom-domain or TLS automation, payment
or billing integration (Phase 11), site content serving, dashboard invocation/deployment of
the `sync-site-route` Edge Function, an executed staging Worker release/rollback drill or
staging KV namespace, or the full staging create → publish → serve → disable e2e flow
(blocked on Step 4.4B approvals and Phase 5 R2 serving), analytics, demo data, tables beyond
the ten migrations' tables (`profiles`, `organizations`, `organization_members`,
`invitations`, `platform_admins`, `plans`, `plan_limits`, `audit_logs`, `sites`,
`subdomains`), plan/billing UI, audit-log viewer, or hosted Supabase
project/production frontend. Authentication UI covers email/password only (no OAuth, MFA
or magic links). `sync-site-route` exists as source and mocked unit tests only; the
read-only `pnpm check:kv` reconciliation tool exists and is documented, but live KV stays
empty until an approved `pnpm rebuild:kv:apply` or staging wiring, and no live/hosted check
was run (hosted reads require explicit approval; production databases are never accessed or
modified).
