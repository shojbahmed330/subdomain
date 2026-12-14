# Subdomain

Multi-tenant SaaS for publishing customer websites on their own subdomains
(`<handle>.<sites-root-domain>`), built with React + Vite + TypeScript.

> **Naming note** — the product brief describes this platform as `livocal.app`; this
> repository is named **Subdomain**. No domain is hardcoded anywhere: the customer-site
> root domain and the dashboard origin both come from validated environment
> configuration, so renaming the product or moving domains is a config change only.

## Status: Phase 1, Step 1.2

Steps 1.1 (app foundation) and 1.2 (Supabase control-plane foundation) are complete.
This is still **not a product**:

- **Control plane (1.2):** `supabase/` with a local config, one migration
  (`public.profiles`), an auth trigger, strict RLS policies, generated database types,
  a typed browser client and profile data-access helpers. **Built and verified locally.**
- **Authentication (1.3):** no sign-in UI, no session provider, no protected routes.
  **PLANNED.**
- **No demo data, charts, counters or success messages** — nothing is faked.
- A full local Supabase stack is required for database work; see
  [Supabase local development](#supabase-local-development).

⚠️ **The `/dashboard` route is not protected.** Until Step 1.3 lands, this build must
not be deployed publicly as a working product. See `src/app/router.tsx` for the inline
warning on the route table.

Planned but unbuilt navigation items (Sites, Domains, Deploys, Billing) render as
disabled text labelled **Coming soon**; they are not links and cannot be navigated to.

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

| Script                 | What it does                                                |
| ---------------------- | ----------------------------------------------------------- |
| `pnpm dev`             | Vite dev server on port 5173 (strict port)                  |
| `pnpm build`           | Production build to `dist/` (`typecheck` is separate)       |
| `pnpm preview`         | Serve the production build locally                          |
| `pnpm typecheck`       | `tsc --noEmit` over app, tests and tooling configs          |
| `pnpm lint`            | ESLint with `--max-warnings 0`                              |
| `pnpm format`          | Prettier write                                              |
| `pnpm format:check`    | Prettier check (used by CI)                                 |
| `pnpm test`            | Vitest unit/integration tests (jsdom + Testing Library)     |
| `pnpm test:e2e`        | Playwright browser tests (starts its own dev server)        |
| `pnpm supabase:start`  | Start the local Supabase stack (Docker)                     |
| `pnpm supabase:stop`   | Stop the local stack                                        |
| `pnpm supabase:status` | Show local URLs and keys                                    |
| `pnpm supabase:reset`  | Re-apply all migrations to a clean local database           |
| `pnpm supabase:types`  | Regenerate `src/types/database.ts` and format it            |
| `pnpm verify:rls`      | Prove profile RLS isolation against the running local stack |
| `pnpm check`           | `typecheck` → `lint` → `format:check` → `test` → `build`    |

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
  features/      feature slices: landing/, dashboard/, errors/, profile/ (typed data access)
  lib/           helpers (cn) and supabase/ (typed browser client)
  routes/        route path constants
  styles/        Tailwind entry point and design tokens
  types/         database.ts generated from the local schema
supabase/
  config.toml    local stack configuration (ports, auth, disabled services)
  migrations/    SQL migrations applied by the CLI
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
Supabase defaults (API `54421`, database `54422`) so this stack can run next to another
Supabase project on the same machine. Studio, Storage, Realtime, Analytics, Edge Functions
and the local SMTP sink are disabled in `supabase/config.toml` — this step only needs
Postgres, Auth and PostgREST.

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

After changing the schema, regenerate the committed types:

```bash
pnpm supabase:types     # supabase gen types typescript --schema public → src/types/database.ts
```

Prove isolation against the running stack (creates two throwaway users):

```bash
pnpm verify:rls
```

The browser client is `src/lib/supabase/client.ts` — a lazy, memoised
`SupabaseClient<Database>` built only from `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`. Typed data access for the signed-in user lives in
`src/features/profile/api.ts`; no UI consumes it yet.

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

## Documentation

- [Architecture overview](docs/ARCHITECTURE.md) — control/build/serving planes, marked by status
- [Progress log](docs/PROGRESS.md) — what each step shipped and what is next

## Security notes

- `.env*` is git-ignored except `.env.example`; no secrets are committed.
- Only `VITE_`-prefixed values reach the client, and all of them are validated.
- The browser client only ever uses the **public anon/publishable key**. `service_role`
  (legacy JWT role) and `sb_secret_` keys are rejected by the env schema before startup.
- Tenant isolation is enforced by **Postgres RLS**, verified by `pnpm verify:rls`; the UI
  filters are convenience only and never a security boundary.
- No `dangerouslySetInnerHTML` anywhere in the codebase.
- Error screens never echo supplied values, and the error boundary never prints raw
  error text to users (details go to the console).
- Authentication and route protection are still **PLANNED** (Step 1.3): until then the
  dashboard is public and must not be deployed as a working product.
