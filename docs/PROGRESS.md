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
- [x] `scripts/verify-tenancy-rls.mjs` + `pnpm verify:tenancy` (51 checks); existing
      `pnpm verify:rls` still passes (13 checks)
- [x] `src/types/database.ts` regenerated with `pnpm supabase:types` and committed
- [x] CI workflow runs `pnpm verify:tenancy` after `pnpm verify:rls` against the same
      local stack

Verification evidence (run locally against the local stack; 51/51 PASS):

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

## Step 2.2 — Organizations/team UI, API layer and invitation acceptance (complete)

**Status: complete locally and in CI; plan limits / audit log (Step 2.4) and shell polish
(Step 2.3) remain.** No hosted Supabase project was touched.

Shipped:

- [x] Migration `supabase/migrations/20261215120000_add_accept_invitation_rpc.sql`:
      `accept_invitation(p_token)` (security definer, `search_path = ''`, execute only for
      `authenticated`; validates pending/not-expired/email-match, inserts membership
      `on conflict do nothing`, stamps `accepted_at`, returns organization id, distinct
      errors for not found / already accepted / expired / email mismatch);
      `get_invitation_preview(p_token)` (token-scoped limited fields for the public
      invitation page, granted to anon + authenticated); `list_organization_members(p_org_id)`
      (member-only member list joining profiles, since profiles RLS exposes only the own
      row); `invitations` DELETE policy + grant for owners/admins (revoke);
      `ensure_personal_organization` replaced to trim the slug base after truncation
- [x] `src/types/database.ts` regenerated with the new RPC signatures
- [x] `src/features/organizations/api.ts` — typed API for organizations, members,
      invitations and acceptance, with mapped user-facing errors and TanStack Query
      options
- [x] `src/features/organizations/schemas.ts` — Zod schemas for create organization, invite
      member, update role
- [x] `OrganizationProvider` + `OrganizationContext`: loads memberships when authenticated,
      persists only the active organization id (`livocal:active-org-id`), falls back to the
      personal organization then the first organization, exposes `switchOrganization` and
      `refreshOrganizations`
- [x] `OrganizationSwitcher` in the dashboard sidebar and mobile drawer (role badges,
      keyboard/Escape handling, inline create-organization form with API failure display)
- [x] `TeamPage` at `/dashboard/team` with RBAC-aware controls (owner: all role changes and
      remove; last owner's select/remove disabled; admin: member/admin options for non-owner
      rows, no owner controls; member: read-only + "Only admins can invite members"),
      pending invitations with revoke, invite form + invite link (copy button) built from
      `VITE_DASHBOARD_URL`
- [x] `InvitationPage` at `/invitations/:token` (public): details for anonymous visitors,
      sign-in/sign-up preserving the invitation path via `location.state.from`, accept via
      RPC → refresh + switch + redirect to `/dashboard`, already-member / accepted /
      expired / invalid-token states with link to `/dashboard`; `SignupPage` now honours
      `from` like `LoginPage`
- [x] Dashboard overview shows the active organization + the user's role; navigation adds an
      enabled **Team** link
- [x] Unit tests `tests/unit/organizations/` (schema, API/error mapping, provider, switcher,
      team page, invitation page); e2e `tests/e2e/team.spec.ts` (full invite → accept flow
      with two users + membership assertion; owner/admin/member RBAC views; promote member)
- [x] `scripts/verify-tenancy-rls.mjs` extended with 15 `accept_invitation` / preview /
      member-list checks (the original 51 checks are unchanged)

Verification evidence (final runs recorded in the Step 2.2 completion report):

- `pnpm check` — typecheck, lint (`--max-warnings 0`), Prettier, Vitest (18 files, 176
  tests), build
- `pnpm test:e2e` — 23 Playwright tests pass (19 existing + 4 team tests)
- `pnpm verify:rls` — 13/13 checks pass
- `pnpm verify:tenancy` — 66/66 checks pass (51 original + 15 new)

Design notes / deviations:

- **Extra RPCs in the same migration:** `get_invitation_preview` (RLS hides invitations
  from anonymous visitors; the public invite page needs org name/role/inviter/expiry) and
  `list_organization_members` (profiles RLS only allows reading your own profile; the team
  page needs member emails). Both are tightly scoped (token required; membership required)
  and no existing table/policy/trigger was modified.
- **Invitation revoke uses DELETE:** `invitations` had no DELETE grant/policy; a DELETE
  policy for org owners/admins was added instead of introducing a `revoked_at` column
  (matching the brief's preference for deletion).
- **Slug generation for new team organizations is client-side** (URL-safe base from the
  name + random hex suffix, retried on `23505`) because the schema has no server-side slug
  generator for user-created organizations and Step 2.1 triggers were not to be modified.
- **Slug bug fixed:** `ensure_personal_organization` trimmed hyphens before `left(..., 24)`
  but not after; emails whose local part has `-` at position 25 produced a `--` slug that
  failed the CHECK and (per the "signup must not fail" exception handler) logged a warning
  and skipped the personal organization. `create or replace` in the Step 2.2 migration
  trims again after truncation. Caught by the e2e team test creating such a user.
- **`INSERT` without `RETURNING`** is used for organization creation (owner membership is
  added by the AFTER INSERT trigger), then the row is selected by slug.

Known gaps / open questions:

- Accepting an invitation by a user who is already a member returns the organization id and
  keeps the existing membership (`on conflict do nothing`); the UI detects this via
  `is_member` from the preview and shows "You are already a member" instead of calling the
  RPC.
- Deleting a user leaves an orphaned personal organization (account-deletion step is out of
  scope).
- Invitation preview exposes organization name + inviter email to anyone holding the random
  token (accepted design for public invite links).
- No UI for transferring ownership other than promoting another member to owner; no
  organization deletion UI (service_role/cascade only).
- Local databases created before the slug fix keep any affected users without a personal
  organization; fresh `supabase db reset` creates them correctly.

## Step 2.3 — Dashboard shell context and permission-aware UI (complete)

**Status: complete locally and in CI; Step 2.4 (plan limits/audit log) remains.** No
database changes in this step.

Shipped:

- [x] `ActiveOrganizationSummary` rendered under the switcher in the desktop sidebar and
      the mobile drawer: active organization name + "Your role" badge, neutral loading
      placeholder, retryable error alert, zero-organization note (no fake org names)
- [x] Organization-switch error handling: `switchOrganization(orgId)` now returns a boolean;
      switching to an unknown/unavailable organization records a mapped error and keeps the
      previous active organization selected; a successful switch clears the error and drops
      cached organization-scoped TanStack Query data (`['organizations', ...]`)
- [x] Per-user storage scoping: active organization id persisted under
      `livocal:active-org-id:<userId>`; the legacy unscoped `livocal:active-org-id` key is
      removed on load so selections cannot leak between users on a shared device
- [x] `DashboardOverview` rewritten as an organization-scoped page: active organization
      name + viewer role, a clearly marked static placeholder ("no workspace data exists
      yet", "nothing on this page is simulated data"), shortcut link to the Team page
      ("Manage members"), and disabled "Coming soon" rows for Sites/Domains/Deploys/Billing.
      Removed the old "Active configuration" block and phase note; no counts or metrics
- [x] `TeamPage` split into a route wrapper (loading / error + retry / zero-organization
      states) and a `TeamContent` keyed by organization id so local UI state (errors,
      created invite link, form) resets when the active organization changes
- [x] `OrganizationSwitcher`: shows "No organizations yet." when the list is empty; the
      create-organization form remains available
- [x] Permission-aware navigation unchanged in intent: Overview and Team are live links for
      all roles; members see Team read-only; disabled items stay inert; the shell renders no
      admin-only controls
- [x] Unit tests: `tests/unit/dashboard/DashboardOverview.test.tsx`,
      `tests/unit/dashboard/DashboardLayout.test.tsx`, expanded organization provider,
      switcher and team page tests (per-user storage, legacy key removal, switch failure,
      cache clearing, loading/error/zero-org states, stateful switcher display update)
- [x] e2e `tests/e2e/dashboard-context.spec.ts`: personal org name + owner role in shell
      and overview; create second org via switcher, shell/overview update, reload
      persistence, switch back; already-member invitation "Open organization" lands on
      `/dashboard` with the joined org active
- [x] Invitation page integration verified end-to-end (accept flow from Step 2.2 still
      covered in `team.spec.ts`; "Open organization" covered in the new spec)

Verification evidence (final runs recorded in the Step 2.3 completion report):

- `pnpm check` — typecheck, lint (`--max-warnings 0`), Prettier, Vitest (20 files, 193
  tests), build
- `pnpm test:e2e` — 26 Playwright tests pass (23 existing + 3 new)
- `pnpm verify:rls` — 13/13 pass; `pnpm verify:tenancy` — 66/66 pass (no database changes)

Design notes / deviations:

- **Per-user persistence key** changed from the Step 2.2 unscoped key to
  `livocal:active-org-id:<userId>` to satisfy the shared-device security requirement; the
  old key is deleted when the provider loads.
- **Switch failure semantics:** switching is synchronous against the in-memory list, so
  "failure" is an id not present in the loaded organizations; the provider exposes a mapped
  error and keeps the previous selection instead of throwing.
- **Overview link label "Manage members"** instead of "Manage team" so the existing e2e
  locator `getByRole('link', { name: 'Team' })` (substring match) still targets the sidebar
  Team link uniquely.
- **Overview simplified:** the previous "Active configuration" and "Phase 1 foundation"
  sections were removed to satisfy "may display only" org context, placeholder and links to
  built routes; environment info remains in the sidebar footer.

Known gaps / open questions:

- No optimistic UI for switching (not needed — switching is local state); a stale switcher
  list with a removed organization shows the mapped error until the user retries refresh.
- Deleting a user still leaves an orphaned personal organization; organization deletion is
  service_role/cascade only (unchanged from Step 2.2).
- Plan limits and audit log were Step 2.4 (completed below).

## Step 2.4 — Plans, plan limits and audit logging (complete)

**Status: complete locally and in CI. Phase 2 (Tenancy) is complete; payments/billing
remain Phase 11 and hosted Supabase deployment needs explicit approval.** No UI changes
in this step; no payment code added.

Shipped:

- [x] Migration `supabase/migrations/20261215130000_add_plans_limits_audit.sql` (earlier
      three migrations untouched): - `public.plans` (text slug PK, name, description, monthly/yearly cents, currency,
      `is_active`, `sort_order`, timestamps, `set_updated_at` trigger) seeded
      idempotently with `free` (0), `starter`, `pro`, `business` sorted 1-4; prices and
      limits are placeholders configurable in the tables - `public.plan_limits` (FK `plan_id` cascade, `limit_key`, `limit_value` with -1 =
      unlimited, composite PK, `set_updated_at` trigger) seeded with:
      free 1/1/100/5/0, starter 3/3/1000/30/1, pro 10/10/5000/200/5, business
      -1/-1/50000/-1/-1 for `subdomains`/`websites`/`storage_mb`/
      `deployments_per_month`/`custom_domains` - RLS on both with SELECT policy `using (true)` for `anon` and `authenticated`;
      SELECT granted to `anon` + `authenticated`; no write grants/policies (service_role
      only) - `organizations` columns `plan_id` (NOT NULL default `free`, FK → `plans.id`),
      `plan_started_at` (NOT NULL default `now()`), `plan_expires_at`; existing rows
      backfilled to `free` by the default; comments added - `organizations_protect_plan` BEFORE INSERT/UPDATE trigger: blocks authenticated
      users from inserting on a paid plan or changing any plan column (`service_role` /
      trusted SQL allowed; raises `42501`) - `public.audit_logs` table (immutable; cascade on organization delete, actor
      set-null on user delete, indexes on `(organization_id, created_at desc)` and
      `(organization_id, action)`); RLS SELECT policy `is_org_admin(organization_id)`;
      SELECT granted to `authenticated`, no client write grants/policies - `public.record_audit_log(...)` security-definer helper (`search_path = ''`, execute
      revoked from public/anon/authenticated) that catches failures with
      `RAISE WARNING` so audit errors never roll back the main operation - Security-definer AFTER triggers recording `organization.created`
      (personal-org signup passes the new user via `app.audit_actor_user_id` in
      `ensure_personal_organization`; service_role inserts get NULL actor),
      `member.invited` (actor `invited_by`, metadata `{role}` only),
      `invitation.accepted` (`accepted_at` null → set, actor accepting user),
      `invitation.revoked` (AFTER DELETE), `member.role_changed` (metadata
      `{from, to}`), `member.removed` (metadata `{role}`), `plan.changed` (system actor
      NULL by default, metadata `{from, to}`) - `public.get_plan_limit(org_id, limit_key)` and
      `public.check_plan_limit(org_id, limit_key, current_count)` security-definer
      functions (`search_path = ''`), execute granted to `authenticated` and
      `service_role`: member-or-service_role check (`42501` for non-members),
      configuration error for unknown limit keys / missing plan, `-1` unlimited,
      `current_count < limit_value` semantics, NULL count rejected
- [x] `src/types/database.ts` regenerated with `pnpm supabase:types`
- [x] `scripts/verify-tenancy-rls.mjs` extended with 41 new plan/limit/audit checks (107
      total, 66 existing unchanged): plans/plan_limits readable by authenticated & anon,
      write attempts denied, backfill/new-org `plan_id = 'free'`, seeded limits for all
      four plans via `get_plan_limit`, `check_plan_limit` boundary/zero-limit/unlimited/
      unknown-key/non-member behavior, `plan_id`/`plan_expires_at` updates and paid-plan
      inserts blocked, all seven audit actions recorded with correct actor/metadata,
      metadata scan for emails/tokens across all rows, member/non-member/admin/owner
      audit-log read rules, direct audit_logs writes denied, and a live audit-failure
      resilience probe using a temporary CHECK constraint (invitation still created, the
      failure logged as a Postgres warning, audit logging resumes after the constraint is
      dropped)
- [x] Unit tests unchanged (193 tests); no TS API helpers/UI added (optional in brief)
- [x] Documentation: README (fourth migration + status), ARCHITECTURE (Step 2.4,
      limits/audit contract), AGENTS (limits-before-insert + audit rules), REPORT

Verification evidence (final runs recorded in the Step 2.4 completion report):

- `pnpm check` — typecheck, lint (`--max-warnings 0`), Prettier, Vitest (20 files, 193
  tests), build
- `pnpm test:e2e` — 26 Playwright tests pass (unchanged)
- `pnpm verify:rls` — 13/13 pass
- `pnpm verify:tenancy` — 107/107 pass (66 original + 41 new)
- CI green on pushed commit (4 migrations replayed by `supabase db reset --no-seed`)

Design notes / deviations:

- **Plan protection covers INSERT as well as UPDATE:** authenticated users cannot create
  an organization with `plan_id = 'business'` either (the brief only mentioned updates;
  without this, the column default could be bypassed on insert).
- **`plans` prices are placeholders too:** the brief fixed only the free price at 0; the
  starter/pro/business monthly/yearly cents (900/9000, 2900/29000, 9900/99000 USD) are
  placeholder values stored in the table and documented as configurable.
- **`get_plan_limit` and `check_plan_limit` execute is also granted to `service_role`**
  so future Edge Functions/billing can call them; `anon` has no execute privilege, and
  authenticated non-members are rejected inside the function (`42501`).
- **Invitation acceptance audit is an AFTER UPDATE trigger on `invitations`** (watching
  `accepted_at` null → non-null) rather than code inside the RPC; this also covers the
  existing direct-update path and keeps the RPC untouched.
- **Audit metadata deliberately excludes organization names/slugs, invitee emails and
  tokens**; only safe structured fields are stored (`{role}`, `{from,to}`,
  `{is_personal, plan_id}`).
- **`plan.changed` uses a NULL actor** for system/SQL-driven changes; a future billing RPC
  can set `app.audit_actor_user_id` to attribute the change.
- **`update public.organizations set plan_id = 'free' where plan_id is null`** is included
  as an explicit idempotent backfill after adding the column.

Known gaps / open questions:

- **Limit enforcement is not wired anywhere yet:** no subdomain/website/deployment tables
  exist; future migrations must call `check_plan_limit(...)` before inserting.
- **No plan change RPC / upgrade UI / billing integration** (Phase 11; no Stripe, bKash or
  Nagad code).
- **No audit-log viewer UI**; owners/admins can read via API/RLS only.
- Audit entries are immutable for clients; retention/deletion is service_role only.
- Local Supabase stack stopped after verification; run `pnpm supabase:start` for tests.

## Step 3.1 — Cloudflare server-side foundation (complete)

**Status: complete locally and in CI. No actual Cloudflare resources were created (no
DNS records, Workers, routes, R2 buckets or KV namespaces) and no real Cloudflare API
request is made in tests or CI.** No database, frontend or dependency changes.

Shipped:

- [x] `.env.example`: commented server-side placeholders (clearly marked "SERVER-SIDE
      ONLY — never prefix with VITE_") for `CLOUDFLARE_API_TOKEN`,
      `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_SITES_ROOT_DOMAIN`
- [x] `supabase/functions/_shared/env.ts`: Zod validation of the four Cloudflare
      variables from `process.env` (never `import.meta.env`), frozen
      `CloudflareServerConfig` returned by `loadServerEnv()` / `readServerEnv()`,
      `ServerEnvValidationError` naming variables/rules without values. Rules: token
      non-empty/no whitespace/no `Bearer ` prefix; account/zone ids non-empty/no
      whitespace (32-char hex recommended); sites root domain bare lowercase hostname
- [x] `supabase/functions/_shared/cloudflare/client.ts`: framework-agnostic
      `CloudflareClient` + `createCloudflareClient(config)` with `verifyToken`, `getZone`,
      `listDnsRecords`, `createDnsRecord`, `updateDnsRecord`, `deleteDnsRecord`; base URL
      `https://api.cloudflare.com/client/v4`; Bearer + JSON headers; Cloudflare envelope
      parsing; typed `CloudflareApiError` (status, error codes, sanitized messages) and
      `CloudflareRequestError` (`kind: 'timeout' | 'network'`); AbortController timeout
      default 10 s; token never logged and redacted from error text if echoed
- [x] `wrangler.toml` at repository root (documented choice: no Worker source exists yet;
      Step 3.2 may keep it or split under `workers/`) with only
      `name = "subdomain-workers"` and `compatibility_date = "2026-12-01"`; no
      `account_id`, `zone_id`, routes or bindings; `.wrangler/` added to `.gitignore`;
      wrangler devDependency and `cf:verify` script deliberately not added
- [x] Import boundary: ESLint `no-restricted-imports` in the `src/**` block blocks imports
      from `supabase/functions/**`; verified with a temporary probe file; plus
      `tests/unit/cloudflare/import-boundary.test.ts` filesystem scan of `src/`
- [x] Unit tests `tests/unit/cloudflare/` (3 files, 27 tests): server env validation
      (valid, frozen config, process.env default, missing/whitespace/Bearer tokens,
      malformed domains, missing/whitespace ids, no value echo), Cloudflare client with
      mocked `fetch` (verifyToken/getZone/listDnsRecords/create/update/delete request
      shape and headers, error envelope codes/messages, token redaction and absence from
      message/stack, timeout abort, network error, unreadable response), and import
      boundary scan
- [x] `tsconfig.json` includes `supabase/functions`; ESLint gives Node globals to
      `supabase/functions/**/*.ts` (server-side `process.env` allowed there, still blocked
      in `src/`)
- [x] Docs: README (server-side vars, `supabase secrets set`, wrangler location, manual
      verification, no real resources yet), ARCHITECTURE "10. Cloudflare Base (Phase 3)"
      (wildcard DNS plan, Worker route plan, no-DNS-call-per-subdomain rule, one-level SSL
      limitation, server-side credential rule), AGENTS rules, `.env.example`

Verification evidence (final runs recorded in the Step 3.1 completion report):

- `pnpm check` — typecheck, lint (`--max-warnings 0`), Prettier, Vitest (23 files, 220
  tests: 193 existing + 27 new), build
- `pnpm test:e2e` — 26 Playwright tests pass (unchanged, no UI changes)
- `pnpm verify:rls` — 13/13 pass; `pnpm verify:tenancy` — 107/107 pass (no DB changes)
- CI green on pushed commit

Design notes / deviations:

- **`wrangler.toml` at repository root** (over a `workers/` directory) because this step
  adds no Worker source; it only pins the worker name and compatibility date.
- **Account/zone ids are validated as non-empty, whitespace-free strings** (the brief
  allowed "32-char hex or non-empty string"); 32-char hex is the Cloudflare convention and
  is documented, but not enforced strictly.
- **A token beginning with `Bearer ` is rejected by the whitespace rule first** (space
  between Bearer and token) and additionally by an explicit `Bearer ` prefix check; both
  messages name only the variable/rule and never echo the token.
- **Server env module exports both `readServerEnv(source)` (result union) and
  `loadServerEnv(source = process.env)` (throws `ServerEnvValidationError` returning the
  frozen config)** so callers/Edge Functions can choose fail-fast or non-throwing parsing
  and tests can pass explicit env records.
- **The client redacts the API token from any Cloudflare error message** before including
  it in `CloudflareApiError`, so even a server echoing the token cannot leak it.
- **Import boundary implemented twice:** ESLint `no-restricted-imports` (primary,
  documented) plus a filesystem-scan unit test as an explicit CI guard.
- **No `wrangler` devDependency, no `cf:verify` script, no Edge Function endpoints** —
  deferred to Steps 3.2/3.3 per the brief.

Known gaps / open questions:

- Cloudflare API client is scaffolded and unit-tested only; nothing calls the real API
  yet, and there is no Edge Function endpoint or Worker source.
- No DNS records (`*` AAAA `100::` proxied, `app`, `api`, `www`), Worker routes, R2
  buckets, KV namespaces or certificates exist — Steps 3.2–3.3 and 4.3.
- Wrangler CLI/devDependency is not installed yet (Step 3.2 when the first Worker is
  created).
- Cloudflare credentials are only documented (`.env.example` placeholders); no real secret
  values are configured anywhere in the repo or local `.env` files.

## Step 3.2a — Router Worker scaffold (complete)

**Status: complete locally and in CI. No Cloudflare resource was created or deployed
(no DNS records, Worker route, Worker deployment, R2 bucket or KV namespace) and no real
Cloudflare API call was made.**

Shipped:

- [x] `workers/router/src/router.ts` — pure host parser and request handler:
      one-level `<label>.<root>` only, apex/outside-root/nested/invalid/reserved/punycode
      rejection, `SITES_ROOT_DOMAIN` fail-closed `503`, `GET`/`HEAD` only, health JSON,
      placeholder for valid subdomains, `404` for unknown/reserved without echoing host
- [x] `workers/router/src/index.ts` — Worker default `fetch` export
- [x] `tests/unit/worker/router.test.ts` — 15 tests (Node environment, real
      `Request`/`Response`)
- [x] `wrangler` `4.173.1` devDependency, `worker:dry-run` script, `wrangler.toml` main
      entry, `dist-worker/` ignored, `pnpm-workspace.yaml` build-script approvals
- [x] `tsconfig.json` includes `workers/`; ESLint ignores `dist-worker/`

Design notes:

- **Root `wrangler.toml` + `workers/router/src/`** keeps one account-level config for now;
  Step 3.2b/3.3 may split if multiple Workers need separate configs.
- **Reserved labels** are a server-side constant (`admin`, `api`, `app`, `billing`, `cdn`,
  `dashboard`, `mail`, `status`, `support`, `www`); the list can be overridden in tests.
- **No KV/R2 binding yet** — valid subdomains get a clearly marked scaffold response; the
  real lookup arrives in Steps 4.3/5.3.
- **`SITES_ROOT_DOMAIN`** is the Worker var name; no real value is committed. Step 3.2b
  must provision it per environment.
- **Wrangler `4.173.1`** added as devDependency; its `esbuild`/`workerd` postinstalls are
  approved in `pnpm-workspace.yaml`. Wrangler printed a non-blocking recommendation for
  the new `cf` CLI; not adopted in this step.

Known gaps / next: Step 3.2b applies staging wildcard DNS + route + deploy behind explicit
approval; Step 3.3 adds the release pipeline.

## Step 3.2b — Router Worker deploy and route (complete)

**Status: deployed on the `livocal.tech` zone with explicit approval; live smoke verified.
No new DNS record was created (the zone already had proxied `*`/apex/`www` A records).**

Shipped:

- [x] `wrangler.toml` — `name = "subdomain-workers"`, `workers_dev = false`, `[vars]
SITES_ROOT_DOMAIN = "livocal.tech"`, route `*.livocal.tech/*` (`zone_name =
livocal.tech`), KV binding `SITES = 26478f2dbf904bc0ab15cd358b68e206`; no account/zone
      id or token committed
- [x] `pnpm exec wrangler deploy` → version `bf087419-db8e-46ea-b00d-67adc13e1e61`; health
      response updated to `{"ok":true,"service":"router","status":"ok"}` in a second deploy
      (`41a5a21b-0bc0-470f-be38-ff6e579c47bf`)
- [x] KV namespace `SITES` created and bound; live round-trip: KV put → `200` placeholder,
      KV delete → `404`
- [x] Verified live: health `200`, unknown host `404`, reserved hosts `404`, apex
      `livocal.tech` not routed (still `522` from the old origin)
- [x] 38 Worker tests pass; `pnpm check` green; docs updated

Design notes:

- **DNS reused, not created:** the pre-existing proxied `*.livocal.tech` A record sends
  traffic to the edge; the Worker route intercepts it before the (currently dead) origin.
  `app`/`api`/`www` are reserved in the Worker and need no record yet.
- **`workers_dev = false`:** no public `workers.dev` endpoint; only zoned traffic is served.
- **`Cache-Control: no-store`** on every response; no stale routing can be cached.
- **DNS-only records** (Resend/DMARC/DKIM under `smartward.livocal.tech`) are unproxied and
  bypass the Worker entirely.

Known gaps / next: R2 artefact serving (Phase 5); server-side KV write path; release
pipeline (delivered in Step 3.3 below).

## Step 3.3 — Worker release pipeline and environment separation (built; approved release pending)

**Status: release workflow, environment separation, smoke script, version capture,
rollback path, tests and runbook are built. No staging Worker was deployed, no GitHub
Environment was configured and no Worker was redeployed during this step; production stays
untouched until an approved release.**

Shipped:

- [x] `wrangler.toml` — top-level stays the production `subdomain-workers` config
      (`livocal.tech` route, `SITES` KV binding) and adds `[env.staging]`:
      `subdomain-workers-staging`, `workers_dev = true`, explicit `routes = []` (overrides
      Wrangler-inherited top-level routes so staging cannot take `livocal.tech` traffic),
      `SITES_ROOT_DOMAIN = "staging.livocal.tech"` and no production KV namespace id. No
      account/zone id or token is in the file. Staging KV namespace creation is an approval
      gate, so the staging dry-run prints Wrangler's expected binding warning.
- [x] `.github/workflows/worker-release.yml` — no pull-request trigger; runs on
      `workflow_dispatch` (protected environment choice `worker-staging` /
      `worker-production`, optional `rollback_version_id`) or `worker-v*` tag push
      (production). `verify` runs `pnpm check` + both dry-runs with no secrets and enforces
      that production releases come from a `worker-v*` tag. `deploy` is bound to the chosen
      protected GitHub Environment (expression evaluated from dispatch input or default
      `worker-production`), reads `CLOUDFLARE_API_TOKEN` (secret) and
      `CLOUDFLARE_ACCOUNT_ID` / `WORKER_SMOKE_URL` / `WORKER_SMOKE_ROOT_DOMAIN` (variables),
      deploys with `wrangler deploy` (`--env staging` for staging) or rolls back with
      `wrangler rollback` after UUID validation (rollback skips deploy), captures and
      records the Worker Version ID in the step summary, then runs the smoke script.
- [x] `.github/workflows/ci.yml` — adds `pnpm worker:dry-run` after `pnpm check`; PR CI
      still uses no Cloudflare credentials, makes no API calls and never deploys.
- [x] `package.json` — `worker:dry-run:staging`
      (`wrangler deploy --dry-run --outdir dist-worker --env staging`).
- [x] `workers/router/src/smoke-check.ts` + `scripts/worker-smoke.mjs` — GET-only
      post-deploy smoke: `/__router/health` must return 200 with exact health JSON,
      `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`; host parsing must
      fail closed (`www.<root>` reserved host 404 when the base URL host is one level under
      the root, otherwise the outside-root base host must 404 for non-health paths).
      Rejects invalid base URLs, embedded credentials, invalid root domains and out-of-range
      timeouts before any request; static error messages never echo bodies or response data.
      Also verified end-to-end against local `wrangler dev` (`PASS health`, `PASS
host-parsing`, exit 0).
- [x] `workers/router/src/release-log.ts` + `scripts/worker-version-id.mjs` — extracts the
      last valid `Current Version ID:` / `Worker Version ID:` UUID from captured Wrangler
      output (handles ANSI escapes and CRLF) and prints only the lowercase UUID; static
      errors when missing/invalid.
- [x] Tests: `tests/unit/worker/smoke-check.test.ts` (16), `release-log.test.ts` (7),
      `release-config.test.ts` (6 — production/staging isolation, `routes = []` override,
      no account/zone id/token in `wrangler.toml`, dry-run scripts, PR CI dry-run without
      secrets/deploy, workflow trigger/environment/rollback/version-capture/smoke shape).
      Worker unit suite **75 tests** in 5 files; full suite **399 tests** in 34 files.
- [x] `docs/RUNBOOKS.md` §3 — environments table, one-time GitHub Environment setup
      (reviewers, secrets/variables), release procedure, rollback (workflow + manual
      `wrangler rollback`), secrets and rotation.
- [x] Docs updated (`README`, `AGENTS`, `docs/ARCHITECTURE`, `docs/PROGRESS`,
      `docs/REPORT`, `docs/ROADMAP`, `docs/RUNBOOKS`).

Design notes:

- **Staging cannot shadow production:** Wrangler environments inherit top-level `routes`,
  so `[env.staging]` sets `routes = []` explicitly; a unit test locks this in. Staging also
  never references the production KV namespace id.
- **Protected environments over tracked secrets:** account id, smoke URL/root and the API
  token live in GitHub Environment configuration; `wrangler.toml` only contains public
  values (worker name, route, public root var and KV namespace identifier).
- **Secrets never on the command line or in logs:** the token/account id are passed to the
  deploy step as environment variables; Wrangler output is captured to a temp file and only
  the version UUID is extracted/printed; failure messages are static.
- **Rollback is traffic-only:** `wrangler rollback` switches 100% of traffic to a recorded
  version; it does not revert KV, bindings, routes or secrets, so config changes need a
  forward fix/redeploy after the rollback. Documented in the runbook.

Known gaps / next (approval-gated):

- The staging KV namespace is not created yet; staging wildcard DNS/route under
  `staging.livocal.tech` is not created; GitHub Environments (`worker-staging`,
  `worker-production`) and their required reviewers/secrets/variables are manual setup.
- No approved release or rollback drill has been run through the workflow yet; production
  is untouched since Step 3.2b.
- R2 artefact serving is Phase 5; Edge Function deployment/staging wiring is Step 4.4.

## Step 4.1 — Sites and subdomains schema, RLS and plan limits (complete)

**Status: complete locally and in CI. No site content, upload or serving path exists yet.**
No real Cloudflare resource was created.

Shipped:

- [x] Migration `supabase/migrations/20261215140000_add_sites_subdomains.sql`:
      `public.sites` (organization, name, slug, status, created_by, timestamps; unique
      organization+slug) and `public.subdomains` (site/organization, label, root_domain,
      generated unique hostname, primary flag, status, created_by, timestamps)
- [x] RLS: members SELECT; owners/admins INSERT/UPDATE; no client DELETE; helper policies use
      `is_org_member` / `is_org_admin`
- [x] `enforce_site_integrity` / `enforce_subdomain_integrity`: immutable
      organization/creator/site references, site-organization match, no deleted-site or
      disabled-subdomain inserts
- [x] Plan-limit triggers `enforce_site_plan_limit` (websites key) and
      `enforce_subdomain_plan_limit` (subdomains key) take a per-organization advisory lock,
      count active rows and call `check_plan_limit`; disabled subdomains and deleted sites
      free their slots
- [x] Audit triggers record `site.created`, `site.updated`, `site.deleted`,
      `subdomain.created`, `subdomain.updated`, `subdomain.released` with minimal metadata
- [x] `src/types/database.ts` regenerated; `scripts/verify-tenancy-rls.mjs` extended to
      **133 checks** (cross-tenant sites/subdomains, creator spoofing, reserved/nested
      labels, duplicate hostnames, free-plan limits, quota release, soft delete, audit)

Design notes:

- **Plan key is `websites`, not `sites`:** the seeded `plan_limits` already uses
  `websites` (free 1 / starter 3 / pro 10 / business -1); the site trigger calls that key.
- **Subdomains are one-level only:** `label` + `root_domain` generate `hostname`; the DB
  rejects nested labels, `--`, punycode and the reserved infrastructure labels
  (`api`, `app`, `www`, `admin`, …). The API/UI also validate before insert.
- **No per-subdomain DNS call:** reserving a subdomain writes database metadata only. KV
  and Worker serving are Step 4.3/5.3.
- **Soft delete:** clients update `status`; no DELETE grant/policy. The site trigger count
  excludes `deleted`, so a soft-deleted site frees the slot.
- **Concurrency:** the advisory lock serializes inserts per organization before counting,
  preventing concurrent over-limit inserts.

Known gaps: no site content/upload/R2/build/deploy/custom-domain/serving path; KV and the
Router Worker lookup are next (4.3), followed by content ingestion (Phase 5).

## Step 4.2 — Sites and subdomains API + UI (complete)

Shipped:

- [x] `src/features/sites/schemas.ts` — site name/slug and subdomain label validation,
      reserved labels, slug generator
- [x] `src/features/sites/api.ts` — typed `listSites`, `getSite`, `createSite`, `updateSite`,
      `listSiteSubdomains`, `createSubdomain`, `releaseSubdomain`; mapped error codes
      (`limit_reached`, `conflict`, `not_allowed`, `invalid`, `network`, `unknown`);
      organization-scoped query keys/options
- [x] `SitesPage` at `/dashboard/sites` — organization-scoped list, create form for
      owners/admins, member read-only note, loading/error/empty states, no fake counts
- [x] `SiteDetailPage` at `/dashboard/sites/:siteId` — site details, subdomain list,
      reserve form with live hostname preview using `VITE_SITES_ROOT_DOMAIN`, release
      action, member read-only state
- [x] Navigation enables Sites; Domains/Deploys/Billing remain inert “Coming soon”;
      overview adds a “Manage sites” shortcut and removes Sites from the future list
- [x] Unit tests `tests/unit/sites/` (38 tests: schemas/slug generation + API/error
      mapping); e2e `tests/e2e/sites.spec.ts` (create → reserve → reload → plan limit →
      list); dashboard/routing tests updated for the new nav
- [x] Docs updated

Verification evidence (final runs recorded in the Step 4.2 completion report):

- `pnpm check` — typecheck, lint, Prettier, Vitest (26 files / 273 tests), build
- `pnpm test:e2e` — 27 Playwright tests pass (26 existing + 1 sites test)
- `pnpm verify:rls` — 13/13; `pnpm verify:tenancy` — 133/133

Design notes / deviations:

- **Two-step create flow:** a site is created first, then a subdomain is reserved on the
  site detail page. This avoids a partial site+subdomain transaction and keeps the UI and
  API straightforward; a future RPC can make it atomic if needed.
- **`created_by` defaults to `auth.uid()`** and is immutable; RLS rejects spoofed values.
- **Plan-limit errors are mapped to static copy**, never raw Postgres text.

Known gaps: no rename/archive UI yet (API supports `updateSite`); no site content or
deployments; KV/serving and uploads are later steps.

## Step 4.3 — KV route contract, Router lookup and server-side sync/rebuild (built; edge deploy pending)

**Status: contract, Worker lookup, real KV namespace `SITES`
(`26478f2dbf904bc0ab15cd358b68e206`), binding and live Worker round-trip verified. The
server-side sync endpoint and KV rebuild CLI/runbook are built and unit-tested; the Edge
Function is not deployed and the dashboard does not invoke it yet (staging/Step 4.4).**

Shipped:

- [x] `supabase/functions/_shared/cloudflare/site-route.ts` — `site:<hostname>` key,
      `SiteRouteRecord`/`SiteRouteInput`, `buildSiteRoute` (published+active only, UUID and
      hostname validation, normalization), `parseSiteRoute` (fail closed), `serialize`,
      `syncSiteRoute` (idempotent write/delete), `deleteSiteRoute`,
      `isSiteHostUnderRoot` (one-level root validation)
- [x] `supabase/functions/_shared/env.ts` — required `CLOUDFLARE_SITES_KV_NAMESPACE_ID`
      added to the validated server config; `.env.example` placeholders extended
- [x] Cloudflare client — `putKvValue`, `deleteKvValue`, cursor-paginated `listKvKeys`
      (repeated-cursor/page-cap/shape failure, limit 10–1000 validation, token redaction),
      plus raw text body support; KV store adapter `kv-store.ts`
- [x] `site-route-sync.ts` (`syncSiteRoutesForSite`) rejects cross-site/organization rows
      and hostnames outside the configured root before any KV write;
      `site-route-rebuild.ts` (`planSiteRouteRebuild`, `applySiteRouteRebuildPlan`,
      `runSiteRouteRebuild`) plans deterministic puts/deletes for `site:` keys only
- [x] `supabase/functions/sync-site-route/` — `handler.ts` (POST `{siteId}`, Bearer token,
      strict content-type/body-size/JSON-shape checks, static errors, `no-store`,
      `nosniff`, exact-origin CORS), `gateway.ts` (anon key + caller token only, RLS-scoped
      site/subdomain reads, `is_org_admin` RBAC, response shape validation, timeout),
      `index.ts` (Deno entry; logs variable names only on config error)
- [x] Router Worker reads the `SITES` KV binding; missing/malformed routes return `404`, a
      valid route returns the clearly marked “route is active” placeholder, KV errors
      return `503`, and no binding keeps the Step 3.2a scaffold response
- [x] KV namespace `SITES` created and bound in `wrangler.toml`; live verification through
      the deployed Worker: put → `200` placeholder, delete → `404`
- [x] `scripts/rebuild-site-routes.mjs` + `pnpm rebuild:kv` (dry-run default) /
      `pnpm rebuild:kv:apply` (explicit approval gate); paginated service-role REST
      snapshot, fail-closed validation, prints only mode/counts/key names; runbook in
      `docs/RUNBOOKS.md`
- [x] Tests: 19 site-route tests, 4 Router KV tests, KV store, rebuild planner/runner,
      sync handler, sync gateway, and expanded Cloudflare client tests (KV put/delete/list,
      pagination, malformed responses, limit validation, token redaction); full unit suite
      was 31 files / 370 tests at Step 4.3 (34 files / 399 after Step 3.3 Worker release
      tests); full Worker suite was 38 tests at this step; all network calls mocked
- [x] Docs updated (`README`, `AGENTS`, `docs/ARCHITECTURE`, `docs/PROGRESS`,
      `docs/REPORT`, `docs/ROADMAP`, `docs/RUNBOOKS`, `supabase/README`)

Design notes:

- **No `service_role` in the Edge Function:** `sync-site-route` uses the public anon key
  plus the caller's access token, so RLS and `is_org_admin` are the authorization boundary.
  Only the operator-only rebuild and drift-check CLIs read `SUPABASE_SERVICE_ROLE_KEY`
  server-side from the git-ignored env; they never print it.
- **Fail closed before writing:** both the sync path and the planner validate row shapes,
  site/organization integrity and that every hostname is one level under
  `CLOUDFLARE_SITES_ROOT_DOMAIN`; any mismatch aborts before the first KV call. Keys
  outside the `site:` prefix are never touched.
- **No DNS API call:** routes are derived from Postgres rows; the wildcard route and
  existing DNS were reused. `src/` never imports `supabase/functions/**`.
- **Local Edge Runtime disabled:** `supabase/config.toml` keeps `[edge_runtime] enabled =
false` (Windows container flakiness); the function is tested with mocked dependencies.

Known gaps / next:

- `sync-site-route` is not deployed to a hosted Supabase project and the dashboard does not
  call it after site/subdomain mutations yet; live KV stays empty until an approved
  `pnpm rebuild:kv:apply`. End-to-end HTTP invocation and retry wiring belong to staging
  integration (Step 4.4).
- R2 artefact serving is Phase 5.

## Step 4.4 — Serving integration and limit audit (partial: local proof + reconciliation done; staging e2e pending)

**Status: Step 4.4A local work is complete and verified locally. Step 4.4 overall is
PARTIAL — the full staging serving e2e (create org/site/subdomain → publish fixture →
request hostname → correct content; switch tenant → no leakage) is NOT RUN and remains
gated on approved hosted staging/`sync-site-route` deployment and Phase 5 R2 content
serving. No production or hosted resource was touched and no live `pnpm check:kv` /
`pnpm rebuild:kv` was run against real KV.**

Shipped (Step 4.4A):

- [x] **Task 1 — concurrent plan-limit proof (`cb01e3b`):**
      `scripts/verify-tenancy-rls.mjs` adds three checks (133 → 136): two concurrent
      `sites` inserts in one fresh free-plan organization yield exactly one success and
      one `Plan limit reached for websites` rejection; two concurrent `subdomains` inserts
      behave the same for `subdomains`; concurrent site inserts into two different
      organizations both succeed (the advisory lock is per organization). No migration was
      needed — the existing `enforce_site_plan_limit` / `enforce_subdomain_plan_limit`
      triggers already take the per-organization advisory lock.
- [x] **Task 2 — read-only `CloudflareClient.getKvValue` (`42a0f03`):**
      `getKvValue(namespaceId, key)` performs `GET .../values/{key}`: HTTP 200 returns raw
      value text (empty string is a valid value), 404 returns `null`, other API errors and
      timeouts/network failures throw typed errors with the token redacted, and blank
      namespace/empty key are rejected before any request. 7 new mocked tests in
      `tests/unit/cloudflare/client.test.ts` (24 tests at Step 4.4A; 25 after deferred-minor
      hardening, which shares fetch/timeout/error helpers and covers body-read timeouts).
      No value or token is logged.
- [x] **Task 3 — shared operator snapshot loader (`f3a35e7`):**
      `supabase/functions/_shared/cloudflare/site-route-snapshot.ts` exports
      `readSupabaseOperatorConfig` and `loadSiteRouteSnapshot` (keyset pagination, row
      shape validation, static errors, 10 s timeout, service-role env from the server-side
      git-ignored env). `scripts/rebuild-site-routes.mjs` now uses the shared loader with
      unchanged CLI output/behaviour. 21 new mocked tests; no network calls.
- [x] **Task 4 — read-only reconciliation module (`74666cc`):**
      `supabase/functions/_shared/cloudflare/site-route-reconcile.ts` exports
      `checkSiteRoutes`, which reuses `planSiteRouteRebuild` and reports `activeRoutes`,
      `missingKeys`, `mismatchedKeys`, `orphanKeys`, `checkedValues` and `drift`. It reads
      only desired active route keys, ignores keys outside the `site:` prefix, and returns
      key names/counts only — never KV values. 9 new mocked tests.
- [x] **Task 5 — read-only drift check CLI + runbook (`c12006e`):**
      `scripts/check-site-routes.mjs` + `pnpm check:kv` loads the Postgres snapshot, lists
      existing `site:` key names, compares active route values via `getKvValue`, and prints
      `Mode: check`, active routes, missing (orphan DB rows), mismatched values, orphan
      keys and one line per finding using key names only. Exit code `0` when clean
      (`No route drift detected.`), `1` on drift or failure; never writes KV, calls DNS
      or prints values/tokens/service-role key/response bodies. `docs/RUNBOOKS.md` §1 adds
      the "Drift / orphan check" subsection (read-only nature, required env, finding
      meanings, exit codes, hosted read approval, remediation via `pnpm rebuild:kv` dry
      run → approved `apply`). `scripts/rebuild-site-routes.mjs` and the new CLI share the
      snapshot loader.
- [x] **Housekeeping and docs:** `.superpowers` (git-ignored SDD scratch) added to
      `.prettierignore` so `format:check` stays stable; `docs/RUNBOOKS.md` §1 wording
      strengthened — production databases are never accessed or modified. Reads (dry
      run/check) and writes (apply) against hosted targets — including non-production
      Supabase projects and Cloudflare accounts/KV namespaces — require explicit human
      approval of the exact target; production Cloudflare resources require explicit human
      approval. `README`, `AGENTS`, `docs/ARCHITECTURE`, `docs/REPORT`, `docs/ROADMAP`
      and the remaining-roadmap plan checkboxes updated; plan-limit concurrency rule
      recorded in `AGENTS.md`.

Verification evidence (local Supabase stack running; final local results are recorded in
the `docs/REPORT.md` verification snapshot and green CI run `50550227736`):

- `pnpm check` — typecheck, lint (`--max-warnings 0`), Prettier (`format:check`), Vitest
  **37 files / 443 tests** (36 / 436 at Step 4.4A completion + 7 deferred-hardening
  tests), build succeeded
- `pnpm test:e2e` — **27 Playwright tests** passed, 0 skipped
- `pnpm verify:rls` — **13/13** profile RLS checks passed
- `pnpm verify:tenancy` — **136/136** tenancy checks passed (133 existing + 3 concurrency)
- `pnpm worker:dry-run` — exit 0 (Worker unchanged); `pnpm worker:dry-run:staging` — exit
  0 (expected Wrangler staging binding warning)
- `node scripts/check-site-routes.mjs --help` — exit 0, usage text; live `pnpm check:kv`
  deliberately **NOT RUN** (hosted reads need approval; unit coverage is mocked)

Design notes:

- **Read-only by construction:** the drift check only lists keys and calls `getKvValue`
  (GET); it never calls put/delete or DNS. The reconcile module reuses the rebuild
  planner, so drift classification shares the same validation and canonical serialization
  as the repair path and keys outside `site:` are never read or deleted.
- **One snapshot loader for both CLIs:** env validation, keyset pagination, timeouts and
  static error messages live in `site-route-snapshot.ts`, so `rebuild:kv` and `check:kv`
  cannot drift in how they read Postgres or handle errors.
- **Concurrency proof against real local Postgres:** same-organization concurrent inserts
  serialize on the advisory lock (one success, one limit rejection); different
  organizations are independent and both succeed.
- **No secrets in output:** all new modules and the CLI print static errors and key
  names/counts only; tests assert the service-role key, KV values and response bodies never
  appear in errors/output.
- **Prettier ignores `.superpowers`:** the SDD scratch directory is git-ignored via its own
  nested `.gitignore`; adding `.superpowers` to `.prettierignore` keeps repo-wide
  `format:check` from scanning untracked scratch files.

Known gaps / next (gated):

- **Full staging serving e2e NOT RUN:** create org/site/subdomain → publish fixture →
  request hostname → correct content; switch tenant → no leakage. Requires Step 4.4B
  approvals (hosted Supabase staging project, staging Cloudflare KV namespace/route,
  GitHub Environments, deploy `sync-site-route` and wire dashboard invocation with
  idempotent retry on `502`/`503`) and Phase 5 R2 content serving before real content can
  be served.
- **Live reconciliation evidence pending:** run `pnpm rebuild:kv` dry-run and
  `pnpm check:kv` against staging (non-production; explicit approval of exact target) and
  document the evidence after staging is provisioned. Live KV stays empty until an approved
  `pnpm rebuild:kv:apply` or staging wiring. Production databases are never accessed or
  modified.

## Step 4.4A deferred-minor hardening (complete)

All deferred minors from the Step 4.4A reviews were resolved in a follow-up hardening pass:

- **Client (`client.ts`):** shared `fetchWithTimeout` + error helpers remove the duplicated
  fetch/timeout/envelope mapping; the timeout now stays active through body reads, so a
  stalled KV value body maps to `CloudflareRequestError('timeout')`; unreadable non-2xx
  message assertions and `Accept: text/plain` are pinned in tests.
- **Snapshot loader (`site-route-snapshot.ts`):** explicit fetch outcome removes the
  throw/undefined conflation; tests cover omitted `fetchImpl` (global fetch), `MAX_PAGES`
  overflow fail-closed and the exact 10 s timeout.
- **Reconciliation (`site-route-reconcile.ts`):** KV reads run with bounded concurrency 8
  while preserving deterministic key order; tests derive canonical expected values from
  `buildSiteRoute`/`serializeSiteRoute`, cover custom `prefix` forwarding and assert the
  concurrency cap.
- **Drift-check output (`site-route-check-output.ts`):** exact clean/drift stdout lines and
  exit codes (`0`/`1`) are unit-tested (2 tests) and reused by `scripts/check-site-routes.mjs`.
- **Tenancy script (`verify-tenancy-rls.mjs`):** concurrency checks now report precondition
  error details and share a `createOrgWithOwner` helper (still 136/136 checks).
- **Docs:** README `rebuild:kv:apply` approval wording names the Supabase project, Cloudflare
  account and KV namespace. Totals after hardening: **37 files / 443 tests** (Cloudflare 10
  files / 137 tests); 136/136 tenancy, 27 e2e, 13/13 RLS.

## Next steps (planned)

- **Step 4.4 — Serving integration and limit audit (partial — local done, staging gated):**
  local concurrency proof (136 tenancy checks) and read-only reconciliation check/runbook
  (`pnpm check:kv`) are done. Remaining, approval-gated: host staging (Supabase project,
  Cloudflare staging KV namespace/route, GitHub Environments), deploy `sync-site-route`
  and wire the dashboard with idempotent retry, then after Phase 5 R2 serving run the full
  create → publish → serve → disable staging e2e and record live reconciliation evidence.
- **Phase 5+**: content ingestion/R2, build plane, deployments, custom domains, dashboard
  completion, hardening, billing (Phase 11) and launch.
- **Approval-gated operations**: create the staging KV namespace/staging route, configure
  GitHub Environments and run the first approved Worker release/rollback drill; add
  hosted Cloudflare/Supabase resources beyond the approved Step 3.2b resources and local
  stack.

Planned planes (control, build, serving) and their open questions are tracked in
[docs/ARCHITECTURE.md](ARCHITECTURE.md).
