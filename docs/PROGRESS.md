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

## Step 1.2 — Supabase control-plane foundation (complete)

**Status: complete locally, pending review.** No hosted Supabase project was created or
touched; everything ran against the Docker-based local stack.

Shipped:

- [x] `supabase/config.toml` with local defaults on non-default ports (`54421` API, `54422`
      DB) and Studio/Storage/Realtime/Analytics/Edge Runtime/SMTP disabled for this step
- [x] Migration `20261214120000_create_profiles.sql`: `public.profiles`, table/column
      comments, `updated_at` trigger, signup trigger, explicit grants, RLS enabled,
      SELECT/UPDATE own-row policies, no INSERT/DELETE policy
- [x] Generated `src/types/database.ts` (committed) + `pnpm supabase:types`
- [x] `src/lib/supabase/client.ts`: lazy memoised `SupabaseClient<Database>` using only the
      public anon key; explicit warning that service_role never belongs in the browser
- [x] `src/features/profile/api.ts`: typed `fetchCurrentProfile` / `updateCurrentProfile`
      plus TanStack Query `queryOptions` (no UI yet)
- [x] Env validation extended with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`,
      including rejection of `service_role` JWTs and `sb_secret_` keys; https required in
      production; configuration error screen names the new variables automatically
- [x] `scripts/verify-rls.mjs` + `pnpm verify:rls` for real isolation checks
- [x] Unit tests extended (39 total, six files)

RLS verification evidence (`pnpm verify:rls`, 13/13 PASS):

```text
PASS  signup trigger created a profile for user A — id match: true
PASS  signup trigger created a profile for user B — id match: true
PASS  signup trigger copied the email into the profile — email match: true
PASS  user A cannot SELECT user B's profile — rows=0
PASS  user A sees exactly one profile row across the table — rows=1
PASS  user A can UPDATE its own profile — full_name=User A
PASS  user A cannot UPDATE user B's profile — rows=0
PASS  user B's profile is unchanged after A's attempt — full_name=null
PASS  user A cannot move its row to another owner — new row violates row-level security policy for table "profiles"
PASS  authenticated INSERT is rejected (no INSERT policy/grant) — permission denied for table profiles
PASS  user A cannot DELETE user B's profile — permission denied for table profiles
PASS  user B's profile still exists after the delete attempt — row present
PASS  anonymous client reads no profile rows — permission denied for table profiles
```

Local-only notes:

- `supabase start` needs Docker. Studio is disabled because its container health check
  timed out on this Windows host; enable it in `supabase/config.toml` if needed.
- `pnpm verify:rls` is not part of `pnpm check` (it needs the local stack and creates
  throwaway users), so CI in Step 1.4 must not run it unless a Supabase service container
  is added.
- No hosted project, no `supabase link`, no `db push`: production schema deployment stays
  **PLANNED** and requires explicit approval.

## Next steps (planned)

- **Step 1.3 — Authentication**: Supabase Auth UI flows, session provider, protected
  `/dashboard`, tenant scoping still enforced in the database.
- **Step 1.4 — CI**: GitHub Actions running `pnpm check` and `pnpm test:e2e`.
- **Later**: hosted Supabase project + `db push` approval gate, tenancy tables
  (organizations, memberships, sites, domains), Edge Functions.

Planned planes (control, build, serving) and their open questions are tracked in
[docs/ARCHITECTURE.md](ARCHITECTURE.md).
