# Subdomain

Multi-tenant SaaS for publishing customer websites on their own subdomains
(`<handle>.<sites-root-domain>`), built with React + Vite + TypeScript.

> **Naming note** — the product brief describes this platform as `livocal.app`; this
> repository is named **Subdomain**. No domain is hardcoded anywhere: the customer-site
> root domain and the dashboard origin both come from validated environment
> configuration, so renaming the product or moving domains is a config change only.

## Status: Phase 1, Step 1.1 (foundation only)

This is a **foundation shell**, not a product. It contains routing, providers, design
tokens, configuration validation, error handling and tests. It deliberately contains:

- **No database, no Supabase files, no migrations** — those arrive in Step 1.2.
- **No API calls and no server code** — nothing here talks to a backend.
- **No demo data, charts, counters or success messages** — nothing is faked.
- **No authentication** — sign-in and tenant scoping arrive in **Step 1.3**.

⚠️ **The `/dashboard` route is not protected.** Until Step 1.3 lands, this build must
not be deployed publicly as a working product. See `src/app/router.tsx` for the inline
warning on the route table.

Planned but unbuilt navigation items (Sites, Domains, Deploys, Billing) render as
disabled text labelled **Coming soon**; they are not links and cannot be navigated to.

## Requirements

| Tool | Version   | Where it is pinned                  |
| ---- | --------- | ----------------------------------- |
| Node | `24.15.0` | `.nvmrc` and `package.json#engines` |
| pnpm | `12.27.0` | `package.json#packageManager`       |

```bash
nvm use            # or: fnm use
corepack enable    # makes the pinned pnpm available
pnpm install
```

## Quick start

```bash
cp .env.example .env.local   # Windows PowerShell: Copy-Item .env.example .env.local
pnpm dev                     # http://localhost:5173
```

`.env.local` is git-ignored. If the environment is missing or invalid, the app renders a
**configuration error screen** that names each failing variable (never its value)
instead of showing a blank page.

## Scripts

| Script              | What it does                                                          |
| ------------------- | --------------------------------------------------------------------- |
| `pnpm dev`          | Vite dev server on port 5173 (strict port)                            |
| `pnpm build`        | Type-check-free production build to `dist/` (`typecheck` is separate) |
| `pnpm preview`      | Serve the production build locally                                    |
| `pnpm typecheck`    | `tsc --noEmit` over app, tests and tooling configs                    |
| `pnpm lint`         | ESLint with `--max-warnings 0`                                        |
| `pnpm format`       | Prettier write                                                        |
| `pnpm format:check` | Prettier check (used by CI)                                           |
| `pnpm test`         | Vitest unit/integration tests (jsdom + Testing Library)               |
| `pnpm test:e2e`     | Playwright browser tests (starts its own dev server)                  |
| `pnpm check`        | `typecheck` → `lint` → `format:check` → `test` → `build`              |

`pnpm test:e2e` needs browsers once: `pnpm exec playwright install chromium`.

## Environment variables

Every `VITE_*` value is **inlined into the public browser bundle**. Treat them as public.
Never put a secret, token, service-role key or private credential in a `VITE_` variable;
privileged values belong on the server (Step 1.2 and later).

| Variable                 | Required | Rule                                                                              |
| ------------------------ | -------- | --------------------------------------------------------------------------------- |
| `VITE_APP_ENV`           | yes      | one of `development`, `staging`, `production`                                     |
| `VITE_SITES_ROOT_DOMAIN` | yes      | bare hostname, e.g. `sites.example.com` — no protocol, port, path or trailing dot |
| `VITE_DASHBOARD_URL`     | yes      | absolute `http(s)` URL; **https is mandatory when `VITE_APP_ENV=production`**     |

Validation lives in `src/config/env.ts` (Zod) and produces a frozen `AppConfig`:

```ts
readonly environment: 'development' | 'staging' | 'production';
readonly sitesRootDomain: string; // normalised to lower case
readonly dashboardUrl: string;
```

`import.meta.env` may only be read inside `src/config/env.ts`; an ESLint rule blocks it
everywhere else. Components read configuration through `useAppConfig()`.

## Folder structure

```text
src/
  app/        providers (TanStack Query), app-level config context, router, app shells
  components/ cross-feature components (ErrorBoundary) and ui/ primitives (Button, Badge)
  config/     Zod-validated environment (env.ts) and product constants (app.ts)
  features/   feature slices: landing/, dashboard/, errors/
  lib/        small framework-agnostic helpers (cn)
  routes/     route path constants
  styles/     Tailwind entry point and design tokens
tests/
  unit/       Vitest + React Testing Library
  e2e/        Playwright
```

Layout conventions: `src/app` owns application composition, `src/features/<feature>`
owns screens, `src/components/ui` owns reusable primitives. No placeholder modules are
created for future phases.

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

| Failure             | Behaviour                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------- |
| Missing/invalid env | `ConfigErrorScreen` listing variable names and rules                                            |
| Unknown route       | `/404`-style `NotFoundPage` (client-side route, HTTP status stays 200 for the SPA)              |
| Render error        | Global `ErrorBoundary` with "Try again" + link home; route errors use the router `errorElement` |

## Documentation

- [Architecture overview](docs/ARCHITECTURE.md) — control/build/serving planes, marked by status
- [Progress log](docs/PROGRESS.md) — what Step 1.1 shipped and what is next

## Security notes

- `.env*` is git-ignored except `.env.example`; no secrets are committed.
- Only `VITE_`-prefixed values reach the client, and all of them are validated.
- No `dangerouslySetInnerHTML` anywhere in the codebase.
- Error screens never echo supplied values, and the error boundary never prints raw
  error text to users (details go to the console).
- There is no authorization in this step because there is no data and no auth yet —
  tenant isolation must be enforced in the database later, never only in the UI.
