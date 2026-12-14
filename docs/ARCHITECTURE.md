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

| Plane         | Responsibility                                          | Technology                                                                 | Status                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------- | ------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard SPA | Operator UI: overview, sites, domains, deploys, billing | React, Vite, TypeScript, Tailwind, React Router, TanStack Query, RHF + Zod | **BUILT**: shell, routing, tokens, env validation, error handling, auth pages, AuthProvider and ProtectedRoute. Screens for sites/domains/deploys/billing are **PLANNED**                                                                                                                                                                                                                                                                   |
| Control plane | Tenancy, auth, metadata, jobs, RLS, consent/audit       | Supabase (Postgres, Auth, RLS, Storage, Edge Functions)                    | **BUILT**: `profiles` table + auth flows (email sign-up/sign-in/sign-out/password reset), tenancy schema (`organizations`, `organization_members`, `invitations`, `platform_admins`) with RLS, DB-enforced RBAC and personal-org trigger, generated types, typed browser client. Tenancy **UI** (org switcher, team, invitations) is **PLANNED** for Steps 2.2-2.3; other tables (sites, domains, plans) and Edge Functions are **PLANNED** |
| Build plane   | Pull a customer's site, install, build, store artefacts | Cloudflare Workers, Containers, Queues, R2                                 | **PLANNED**                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Serving plane | Serve published sites on subdomains and custom domains  | Cloudflare Workers, R2, KV                                                 | **PLANNED**                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Edge/DNS      | Wildcard DNS, custom-domain validation, certificates    | Cloudflare                                                                 | **PLANNED**                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| CI            | Typecheck, lint, format, unit tests, build, e2e, RLS    | GitHub Actions                                                             | **BUILT**: `.github/workflows/ci.yml` — one sequential `ci` job on push/PR to `main`; local Supabase stack provisioned on the runner                                                                                                                                                                                                                                                                                                        |

The dashboard talks to Supabase Auth (`/auth/v1`) and PostgREST (`/rest/v1`) on the local
Supabase stack when a user signs in, signs up, resets a password or loads their profile. No
build or serving plane exists yet, and no hosted Supabase project is configured.

## 3. Repository layout (BUILT)

```text
src/
  app/                 composition root
    App.tsx            error boundary → config provider → query provider → router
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
  migrations/*.sql     schema, triggers and RLS policies
scripts/verify-rls.mjs RLS isolation proof (needs the local stack)
tests/{unit,e2e}/
```

### Dependency direction

`app` → `features` → `components`/`lib` → `config`. `config/env.ts` is the only module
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
4. On success: `App` mounts `ErrorBoundary` → `AppConfigProvider` → `AppProviders`
   (`QueryClientProvider` → `AuthProvider`) → `RouterProvider`.
5. Routes: `/` landing, `/login`, `/signup`, `/forgot-password`, `/reset-password`,
   `/auth/callback`; `/dashboard` wrapped in `ProtectedRoute`; `*` not found.

### Auth flow (BUILT)

```text
AuthProvider (session in memory, subscribes to onAuthStateChange)
      │ exposes: user, session, isLoading, signIn, signUp, signOut, resetPassword
      ▼
ProtectedRoute ── isLoading → <AuthLoading/> (no flash of /login)
      ├─ user === null → <Navigate to="/login" state={{ from: location }} />
      └─ user exists   → <DashboardLayout/> → DashboardAccount (email + Sign out)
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
auth.users (1) ──cascade delete── (1) public.profiles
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

## 6. Tenancy: organizations, RBAC and invitations (BUILT: schema + RLS; UI PLANNED)

Migration `supabase/migrations/20261215090000_create_tenancy.sql`. Every table in this and
later phases that belongs to a tenant carries `organization_id`.

```text
organizations (1) ──< organization_members >── (1) auth.users
       │                      role: owner | admin | member
       ├──< invitations (email, role admin|member, token, expires_at, accepted_at)
       └── platform_admins (user_id → auth.users; no RLS policies, service_role only)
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
  `authenticated`, RLS enabled with **no policies** → only `service_role`/`postgres` can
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
- Members have no UPDATE/DELETE policy at all, so a member cannot change any role —
  self-promotion attempts affect zero rows.
- `invitations_enforce_update` trigger: an invitee may only set `accepted_at`; every other
  column (including `role`) is immutable for non-admins, closing self-upgrade through
  acceptance.
- Trusted SQL / `service_role` sessions (`auth.uid() is null`) bypass the actor checks but
  still keep the last-owner invariant.

**Verification:** `pnpm verify:tenancy` (49 checks) and `pnpm verify:rls` (13 checks) run
against the local stack and in CI.

**Known gaps (Step 2.1 scope):** accepting an invitation marks `accepted_at` but does not
create the membership row — the accept flow in Step 2.3 must create the membership
server-side (Edge Function / service role) or via a future trigger. Deleting a user cascades
memberships but leaves an orphaned personal organization (handled in a later account-deletion
step). Organization deletion is service_role/cascade only.

## 7. Planned data flow (PLANNED)

```text
Dashboard SPA ──HTTPS──▶ Supabase Auth ──JWT──▶ Postgres (RLS per tenant)
      │                                        │
      │                                        └─▶ jobs table / queue
      ▼
Edge Function (control plane) ──enqueue──▶ Build plane (isolated container)
                                                │
                                                └─▶ artefacts in R2 ──▶ Serving plane (Worker + KV)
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

## 8. CI pipeline (BUILT)

`.github/workflows/ci.yml` runs on `ubuntu-latest` for every push to `main` and every pull
request targeting `main`. One sequential `ci` job keeps the pipeline simple and lets the
same local Supabase stack serve both the Playwright suite and the RLS checks.

```text
checkout → pnpm (12.27.0) → node (.nvmrc, cache: pnpm) → pnpm install --frozen-lockfile
        → pnpm check (typecheck, lint, format, unit, build)
        → supabase/setup-cli 3.6.0 → supabase start (+ REST health poll) → db reset --no-seed
        → playwright install chromium → pnpm test:e2e → pnpm verify:rls → pnpm verify:tenancy
        → upload playwright-report on failure → supabase stop --no-backup (always)
```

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

## 9. Non-goals for this step

No Edge Functions, Workers, billing, uploads, analytics, demo data, or tables beyond
`public.profiles`, `public.organizations`, `public.organization_members`,
`public.invitations` and `public.platform_admins`. No tenancy UI in Step 2.1 (no
organization switcher, team management or invitation screens). Authentication UI exists
for email/password only (no OAuth, MFA or magic links). Anything not marked **BUILT** above
is documentation of intent only.
