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

| Plane         | Responsibility                                          | Technology                                                                 | Status                                                                                                                       |
| ------------- | ------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Dashboard SPA | Operator UI: overview, sites, domains, deploys, billing | React, Vite, TypeScript, Tailwind, React Router, TanStack Query, RHF + Zod | **BUILT**: shell, routing, tokens, env validation, error handling. Screens for sites/domains/deploys/billing are **PLANNED** |
| Control plane | Tenancy, auth, metadata, jobs, RLS, consent/audit       | Supabase (Postgres, Auth, RLS, Storage, Edge Functions)                    | **PLANNED** (Step 1.2 / 1.3). No Supabase files, tables or migrations exist yet                                              |
| Build plane   | Pull a customer's site, install, build, store artefacts | Cloudflare Workers, Containers, Queues, R2                                 | **PLANNED**                                                                                                                  |
| Serving plane | Serve published sites on subdomains and custom domains  | Cloudflare Workers, R2, KV                                                 | **PLANNED**                                                                                                                  |
| Edge/DNS      | Wildcard DNS, custom-domain validation, certificates    | Cloudflare                                                                 | **PLANNED**                                                                                                                  |
| CI            | Typecheck, lint, format, unit, e2e, build               | GitHub Actions                                                             | **PLANNED** (Step 1.4)                                                                                                       |

No plane consumes another yet: this build makes **no network requests of any kind**.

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
  components/
    ErrorBoundary.tsx  global render-error boundary
    ui/                Button (+ shared button styles), Badge
  lib/                 framework-agnostic helpers
  routes/              path constants
  styles/              Tailwind entry + design tokens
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
2. `readEnv(import.meta.env)` validates the three `VITE_*` variables with Zod.
3. On failure: `ConfigErrorScreen` lists variable names and the failed rule (never values).
4. On success: `App` mounts `ErrorBoundary` → `AppConfigProvider` → `AppProviders`
   (TanStack Query) → `RouterProvider`.
5. Routes: `/` landing, `/dashboard` layout + overview, `*` not found.

Rejected input never reaches the UI: the config error screen is the only surface that
exposes validation messages, and those messages are static strings chosen by developers.

## 5. Planned data flow (PLANNED)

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

## 6. Non-goals for this step

No database, migrations, RLS policies, Edge Functions, Workers, authentication, billing,
uploads, analytics or demo data. Anything not marked **BUILT** above is documentation of
intent only.
