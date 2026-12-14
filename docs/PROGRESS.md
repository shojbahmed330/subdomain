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

## Step 1.3 — Authentication (complete)

**Status: complete locally, pending review.** Everything ran against the Docker-based local
Supabase stack; no hosted project was created or touched.

Shipped:

- [x] `src/features/auth/api.ts` — the only module calling `supabase.auth`:
      `signUp`, `signIn`, `signOut`, `resetPassword`, `updatePassword`, `getSession`,
      `onAuthStateChange`, `exchangeCodeForSession`; all errors mapped to static messages
      (invalid credentials, email in use, email not confirmed, network, unknown)
- [x] `src/features/auth/schemas.ts` — Zod `signInSchema`, `signUpSchema`,
      `resetPasswordSchema`, `updatePasswordSchema` (+ inferred types), used with
      `zodResolver`
- [x] `AuthProvider` (inside `QueryClientProvider`, outside the router) exposing `user`,
      `session`, `isLoading`, `signIn`, `signUp`, `signOut`, `resetPassword`; session kept
      in memory, never logged or manually persisted
- [x] `ProtectedRoute` wrapping `/dashboard`: loading state, redirect to `/login` with
      `location.state.from` preserved, validated as an in-app path
- [x] Pages with React Hook Form + Zod: `/login`, `/signup` (handles "check your email"
      when confirmation is required), `/forgot-password` (generic response, no account
      enumeration), `/reset-password` (requires recovery session, else redirects to
      `/forgot-password`), `/auth/callback` (PKCE `exchangeCodeForSession`, safe `next`)
- [x] Dashboard layout shows the signed-in email and a Sign out button (sidebar + mobile
      drawer); sign-out clears the session and full-navigates to `/`
- [x] Landing page has Sign in / Get started links; dashboard warning texts updated
- [x] Supabase local config: redirect allow-list (`localhost:5173`, `127.0.0.1:5173`,
      `127.0.0.1:4173`), local Mailpit SMTP sink enabled on `54424`, local sign-up rate
      limits raised for repeated e2e runs; email confirmation stays **disabled locally**
- [x] UI primitives `Alert` and `TextField`; unit tests for schemas, API, provider guard,
      pages and callback; e2e `auth.spec.ts`; existing e2e specs authenticated

Verification evidence (final run recorded in the Step 1.3 completion report):

- `pnpm check` — typecheck, lint (`--max-warnings 0`), Prettier, Vitest and build pass
- `pnpm test:e2e` — 19 Playwright tests pass (auth sign-up/sign-in/sign-out/wrong password,
  forgot password, reset guard, invalid callback, protected route, 360px flows, dashboard,
  landing, 404)
- E2E sign-up test reads `profiles` through the public API after UI sign-up and asserts
  exactly one row with the new email (trigger + RLS)
- `pnpm verify:rls` — 13/13 checks still pass

Deviations / decisions:

- **Local email confirmation is disabled** (`[auth.email] enable_confirmations = false` in
  `supabase/config.toml`) rather than driving Mailpit clicks. Sign-up therefore redirects
  straight to `/dashboard` locally; the sign-up page still handles the confirmation-required
  branch for hosted projects. Mailpit is enabled on `http://127.0.0.1:54424` for
  password-reset emails.
- **Sign-out performs a full navigation** (`location.replace('/')`) instead of a client-side
  `navigate`. A client-side navigation raced `ProtectedRoute`'s redirect to `/login` once
  the session cleared; the full navigation also resets Router and Query state.
- **No new dependencies** except `@hookform/resolvers` (offical RHF resolver package).

## Step 1.4 — Continuous integration (complete)

**Status: workflow added and verified locally; the GitHub Actions run is recorded at the end
of this section once it completed.**

Shipped:

- [x] `.github/workflows/ci.yml` — triggers on push to `main` and `pull_request` targeting
      `main`, `permissions: contents: read`, concurrency group per ref with
      `cancel-in-progress`, single sequential `ci` job with a 30 minute timeout
- [x] Steps: `actions/checkout@v4` → `pnpm/action-setup@v4` (pnpm `12.27.0`, matching
      `packageManager`) → `actions/setup-node@v4` (`node-version-file: .nvmrc`,
      `cache: pnpm`) → `pnpm install --frozen-lockfile` → `pnpm check`
- [x] Supabase in CI: `supabase/setup-cli@v1` pinned to `3.6.0` (matches
      `devDependencies.supabase`), `supabase start` with a 10 minute timeout, a 60 second
      REST health poll, `supabase db reset --no-seed` to prove migrations replay, and
      `supabase stop --no-backup` in an always-running cleanup step
- [x] `pnpm exec playwright install --with-deps chromium`, then `pnpm test:e2e` and
      `pnpm verify:rls` against the same stack
- [x] Playwright report (`playwright-report/`, `test-results/`) uploaded with
      `if: failure()`, retention 14 days
- [x] No secrets in the workflow; it uses only the public local stack and is fork-safe
- [x] README "CI" section + manual branch-protection instructions, ARCHITECTURE "CI
      pipeline" section, AGENTS rule that CI must pass before merging

Design decision: **one sequential `ci` job (Option A)** rather than separate `check` and
`e2e` jobs, because the Supabase stack startup (~1-2 minutes plus image pulls) is paid once
and shared by e2e and the RLS verification. The downside — a unit-test failure delays the
Supabase startup by the length of `pnpm check` — is acceptable at this size.

Local verification of the exact CI sequence:

| Command                          | Result                                             |
| -------------------------------- | -------------------------------------------------- |
| `pnpm install --frozen-lockfile` | exit 0, lockfile up to date                        |
| `pnpm check`                     | exit 0, 106 unit tests, build succeeded            |
| `supabase start`                 | exit 0, REST API HTTP 200 on the first health poll |
| `supabase db reset --no-seed`    | exit 0, migration re-applied to a clean database   |
| `pnpm test:e2e`                  | exit 0, 19 passed                                  |
| `pnpm verify:rls`                | exit 0, 13/13 checks passed                        |
| `supabase stop --no-backup`      | exit 0                                             |

GitHub Actions evidence (run 1, commit `2bddc9e`, workflow file addition):

- Run: [49364110778](https://github.com/shojbahmed330/subdomain/actions/runs/49364110778)
  — `CI`, event `push`, conclusion **success**, 2m1s
- Job `ci`: **success** (checkout → pnpm/node → frozen install → `pnpm check` → Supabase CLI
  3.6.0 → stack start + health poll → `db reset --no-seed` → Chromium install →
  `pnpm test:e2e` (19 passed) → `pnpm verify:rls` → artifact upload skipped on success →
  `supabase stop --no-backup`)
- Non-blocking annotation: the pinned actions (`actions/checkout@v4`,
  `actions/setup-node@v4`, `pnpm/action-setup@v4`, `supabase/setup-cli@v1`) still target the
  Node 20 runtime, which GitHub now forces onto Node 24. The run is green; moving to the
  next action majors can be done when they are available for all four.

## Step 2.1 — Tenancy schema, RLS and RBAC (complete)

**Status: schema + RLS + RBAC complete locally and in CI; tenancy UI is PLANNED for
Steps 2.2-2.3.** No hosted Supabase project was touched.

Shipped:

- [x] Migration `supabase/migrations/20261215090000_create_tenancy.sql` (profiles migration
      untouched) creating `public.organizations`, `public.organization_members`,
      `public.invitations`, `public.platform_admins` — all with table/column comments,
      CHECK constraints, indexes, `updated_at` triggers reusing `set_updated_at()`
- [x] Explicit grants (revoke from anon/authenticated, grant minimal privileges);
      `platform_admins` revoked from `public`, `anon` and `authenticated`, RLS enabled with
      no policies (service_role/postgres only)
- [x] `public.is_org_member(org_id)` / `public.is_org_admin(org_id)` security-definer
      helpers (`search_path = ''`, execute only for `authenticated`) used by the policies so
      `organization_members` policies do not recurse
- [x] `handle_new_user()` extended: profile row (unchanged) + idempotent personal
      organization + owner membership via `ensure_personal_organization()`; failures are
      logged with `RAISE WARNING` and never fail signup; execute revoked from
      public/anon/authenticated
- [x] `handle_new_organization()` AFTER INSERT trigger: creator of a team organization
      becomes its owner automatically
- [x] RBAC enforced in Postgres: `organization_members_integrity` trigger (only owners
      change ownership; admins cannot promote themselves or touch owners; last owner cannot
      be demoted or removed; membership identity columns immutable) and
      `invitations_enforce_update` trigger (invitee may only set `accepted_at`, so the
      invited role cannot be upgraded)
- [x] Invitation tokens: 64-char hex from `extensions.gen_random_bytes(32)`; partial unique
      index on `(organization_id, lower(email))` where `accepted_at is null`
- [x] `scripts/verify-tenancy-rls.mjs` + `pnpm verify:tenancy` (49 checks); existing
      `pnpm verify:rls` still passes (13 checks)
- [x] `src/types/database.ts` regenerated with `pnpm supabase:types` and committed
- [x] CI workflow runs `pnpm verify:tenancy` after `pnpm verify:rls` against the same
      local stack

Verification evidence (run locally against the local stack; 49/49 PASS):

```text
PASS  user A has exactly one organization right after signup — rows=1
PASS  user A is the owner of their personal organization — rows=1
PASS  signup trigger creates exactly one personal organization per user — before=1 after=1 ownerRows=1
PASS  personal organization provisioning is idempotent on re-run
PASS  user A cannot SELECT/UPDATE user B's organization (rows=0)
PASS  user A cannot SELECT organization_members of user B's organization — rows=0
PASS  user A cannot INSERT a membership into user B's organization
PASS  a member cannot UPDATE their own role to 'owner' — rows=0
PASS  an admin cannot promote themselves to owner — Only an organization owner can change ownership roles
PASS  the last owner cannot demote themselves — An organization must keep at least one owner
PASS  the last owner cannot delete their own membership — An organization must keep at least one owner
PASS  an owner can step down when another owner remains — role=admin
PASS  user A can SELECT their own invitation, user B cannot see user A's invitation — A=1 B=0 C=0
PASS  invitee C can SELECT the invitation addressed to their email — rows=1
PASS  invitee cannot change the role on their invitation
PASS  authenticated user cannot SELECT from platform_admins — permission denied for table platform_admins
PASS  anonymous client cannot SELECT from platform_admins — permission denied for table platform_admins
```

Design notes:

- **Slug strategy:** display name → slug base (lowercase, hyphens, max 24 chars) + 8 hex
  characters of the user id; on a slug collision retry with a random 6-hex suffix, up to 5
  attempts. `on conflict (slug) do nothing` + `returning id` detects the collision.
- **Last-owner rule is enforced by a database trigger, not application code** — stronger
  than the application-level check the brief allowed. Only cascade deletes from
  `organizations` or `auth.users` may remove the last owner row.
- **`INSERT` without `RETURNING`:** PostgREST `INSERT ... RETURNING` on `organizations`
  fails the SELECT policy because the owner membership is added by an `AFTER INSERT`
  trigger; clients should insert and then select the row (documented in README).
- **Team-organization INSERT** is restricted to `is_personal = false` so only the signup
  trigger creates personal organizations.
- **Invitation hardening:** `invited_by` must equal the acting user; the invitee update
  policy only allows accepting a pending invitation and the trigger freezes every other
  column (otherwise an invited member could rewrite `role` to `admin` while accepting).

Known gaps / open questions:

- Accepting an invitation sets `accepted_at` but does not create the membership row; the
  Step 2.3 accept flow must create it server-side (Edge Function/service_role) or via a
  future trigger.
- Deleting a user cascades memberships but leaves an orphaned personal organization;
  account deletion is out of scope for this step.
- Organization deletion has no policy (service_role/cascade only).
- No TypeScript data-access helpers for organizations were added (no UI in this step), so
  no new unit tests; existing 106 unit tests and 19 e2e tests are unchanged.

## Next steps (planned)

- **Step 2.2/2.3 — Tenancy app layer + UI**: typed organization helpers, organization
  context/switcher, team management and invitation flows (accept must provision membership
  server-side), tenant-scoped screens.
- **Later**: sites/domains tables with `organization_id`, hosted Supabase project +
  `db push` under an explicit approval gate; build/serving planes; billing.

Planned planes (control, build, serving) and their open questions are tracked in
[docs/ARCHITECTURE.md](ARCHITECTURE.md).
