# Progress

## Phase 1 — Foundation

### Step 1.1 — Application foundation (this repository)

**Status: complete, pending human review.**
**Date: 2026-12-14** · Node `24.15.0` · pnpm `12.27.0`

Shipped:

- [x] Vite + React + TypeScript SPA, pnpm, Node pinned in `.nvmrc` + `engines`, `packageManager`
- [x] TypeScript strict (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`,
      `noUnusedLocals/Parameters`, `noFallthroughCasesInSwitch`) with `@/*` → `src/*`
- [x] Folder split: `src/app`, `src/features`, `src/components/ui`, `src/lib`, `src/config`,
      `src/routes`, `tests/e2e` (no placeholder modules for future phases)
- [x] React Router: `/` landing, `/dashboard` layout route, `*` 404, router `errorElement`
- [x] TanStack Query provider with documented defaults (`src/app/query-client.ts`)
- [x] Global error boundary with a recovery action (`src/components/ErrorBoundary.tsx`)
- [x] React Hook Form + Zod installed; Zod currently used only for environment validation
- [x] Zod env validation (`VITE_APP_ENV`, `VITE_SITES_ROOT_DOMAIN`, `VITE_DASHBOARD_URL`),
      frozen `AppConfig`, configuration error screen naming variables (never values)
- [x] ESLint rule forbidding `import.meta.env` outside `src/config/env.ts`
- [x] Dark-first token theme, restrained glassmorphism, visible focus, skip link,
      mobile-first layout verified at 360px
- [x] Dashboard sidebar (desktop) + keyboard-accessible drawer (mobile); unbuilt sections
      are disabled text labelled "Coming soon"
- [x] Vitest + React Testing Library: 26 tests across 5 files
- [x] Playwright: 8 tests (landing, dashboard desktop, dashboard mobile drawer keyboard,
      404, 360px overflow checks)
- [x] README, architecture notes, this log

Deliberately **not** built in this step:

- No Supabase project, schemas, tables, migrations, RLS policies (Step 1.2)
- No authentication or route protection (Step 1.3) — `/dashboard` is public on purpose
- No API calls, Edge Functions, Workers or queues
- No CI workflow (Step 1.4)
- No demo data, charts, counters, uploads or success messages
- No theme switcher (light tokens exist but are unused)
- No code splitting; the current single bundle is ~446 kB raw / ~137 kB gzip

### Verification evidence (commands actually run)

| Command                                        | Result                                                        |
| ---------------------------------------------- | ------------------------------------------------------------- |
| `pnpm install`                                 | exit 0                                                        |
| `pnpm typecheck`                               | exit 0, no diagnostics                                        |
| `pnpm lint` (`--max-warnings 0`)               | exit 0, 0 errors, 0 warnings, 38 files linted                 |
| `pnpm format:check`                            | "All matched files use Prettier code style!"                  |
| `pnpm test`                                    | 5 files / 26 tests passed                                     |
| `pnpm build`                                   | exit 0, `dist/index.html` 0.80 kB, CSS 19.78 kB, JS 446.52 kB |
| `pnpm test:e2e`                                | 8 tests passed (Chromium, dev server on 127.0.0.1:4173)       |
| `pnpm check`                                   | exit 0 (typecheck → lint → format:check → test → build)       |
| `git clone` → `pnpm install --frozen-lockfile` | exit 0, 247 packages, lockfile up to date                     |
| `pnpm check` inside the clean clone            | exit 0, 26 tests passed, build succeeded                      |

### Known limitations

- SPA routing means unknown URLs return HTTP 200 with the 404 screen. A host-level 404
  (static host rewrite rules) is a deployment concern for a later step.
- The bundle is not split; React Router v8 + TanStack Query push the initial payload up.
- Gateway-level security headers (CSP, HSTS) are not set here — they belong to the
  hosting configuration when the app is first deployed.
- `pnpm build` does not run `tsc`; `pnpm check` and CI must run `typecheck` too.

## Next steps

- **Step 1.2 — Supabase + database**: control-plane project, migrations, RLS, generated
  types, data-access layer behind TanStack Query. Requires an explicit approval gate.
- **Step 1.3 — Authentication**: Supabase Auth, session provider, protected `/dashboard`,
  tenant scoping enforced in the database.
- **Step 1.4 — CI**: GitHub Actions running `pnpm check` and `pnpm test:e2e`.

Planned planes (control, build, serving) and their open questions are tracked in
[docs/ARCHITECTURE.md](ARCHITECTURE.md).
