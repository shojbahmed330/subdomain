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

| Plane         | Responsibility                                          | Technology                                                                 | Status                                                                                                                                                        |
| ------------- | ------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard SPA | Operator UI: overview, sites, domains, deploys, billing | React, Vite, TypeScript, Tailwind, React Router, TanStack Query, RHF + Zod | **BUILT**: shell, routing, tokens, env validation, error handling. Screens for sites/domains/deploys/billing are **PLANNED**                                  |
| Control plane | Tenancy, auth, metadata, jobs, RLS, consent/audit       | Supabase (Postgres, Auth, RLS, Storage, Edge Functions)                    | **BUILT**: `profiles` table, signup trigger, RLS policies, generated types, typed browser client. Auth flows, other tables and Edge Functions are **PLANNED** |
| Build plane   | Pull a customer's site, install, build, store artefacts | Cloudflare Workers, Containers, Queues, R2                                 | **PLANNED**                                                                                                                                                   |
| Serving plane | Serve published sites on subdomains and custom domains  | Cloudflare Workers, R2, KV                                                 | **PLANNED**                                                                                                                                                   |
| Edge/DNS      | Wildcard DNS, custom-domain validation, certificates    | Cloudflare                                                                 | **PLANNED**                                                                                                                                                   |
| CI            | Typecheck, lint, format, unit, e2e, build               | GitHub Actions                                                             | **PLANNED** (Step 1.4)                                                                                                                                        |

The dashboard now ships a typed Supabase browser client, but no screen calls it and no
build or serving plane exists yet. The only network traffic this repository can produce is
the browser talking to the local Supabase stack when a developer runs `pnpm verify:rls`.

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
    landing/           public page
    dashboard/         layout, nav model, mobile drawer, overview screen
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
   (TanStack Query) → `RouterProvider`.
5. Routes: `/` landing, `/dashboard` layout + overview, `*` not found.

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

Auth **flows**, session handling and route protection are **PLANNED** (Step 1.3). Tenancy
tables (organizations, memberships, sites, domains, plans) are **NOT BUILT**.

## 6. Planned data flow (PLANNED)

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

## 7. Non-goals for this step

No Edge Functions, Workers, authentication UI, billing, uploads, analytics or demo data, and
no tables beyond `public.profiles`. Anything not marked **BUILT** above is documentation of
intent only.
