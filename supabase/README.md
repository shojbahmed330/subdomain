# Supabase (control plane)

Local-only scaffolding for the Subdomain control plane. Nothing here points at a hosted
project: there is no `supabase link` and no `db push` in this step.

- `config.toml` — local stack on ports **54421** (API), **54422** (database) and **54424**
  (Mailpit), offset from the Supabase defaults so it can coexist with another local
  project. Studio, Storage, Realtime, Analytics and Edge Runtime are disabled. Auth has a
  redirect allow-list for the dev server and the Playwright port, email confirmation is
  disabled locally, and local rate limits are raised for repeated e2e runs.
- `migrations/` — additive SQL migrations. The first creates `public.profiles`, the second
  the tenancy tables, the third invitation RPCs, the fourth plans/limits/audit, and the fifth
  sites/subdomains.
- Auth redirect URLs built by the app (`<VITE_DASHBOARD_URL>/auth/callback` and
  `…?next=/reset-password`) must stay allow-listed here for local development, and in
  _Authentication → URL Configuration_ for a hosted project.
- `.temp/` and `.branches/` are ignored local CLI state.

Commands:

```bash
pnpm supabase:start    # apply migrations to a fresh local database
pnpm supabase:status   # local URLs + anon key for .env.local
pnpm supabase:reset    # wipe and re-apply migrations
pnpm supabase:types    # regenerate src/types/database.ts
pnpm verify:rls        # prove RLS isolation with two throwaway users
pnpm supabase:stop
```

Security rules:

- Only the public anon/publishable key may leave the database environment. The
  `service_role` key and `sb_secret_*` keys are rejected by `src/config/env.ts`.
- Any new table must enable RLS in the same migration and come with a policy for every
  role that needs access. No `using (true)` policies.
- Migrations must stay idempotent enough to replay on a local database
  (`create table if not exists`, `create or replace`, `drop policy if exists`, …).
