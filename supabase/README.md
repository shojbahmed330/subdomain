# Supabase (control plane)

Local-only scaffolding for the Subdomain control plane. Nothing here points at a hosted
project: there is no `supabase link` and no `db push` in this step.

- `config.toml` — local stack on ports **54421** (API) and **54422** (database), offset from
  the Supabase defaults so it can coexist with another local project. Studio, Storage,
  Realtime, Analytics, Edge Runtime and the SMTP sink are disabled for Step 1.2.
- `migrations/` — additive SQL migrations. The first creates `public.profiles`, the
  `auth.users` insert trigger, the `updated_at` trigger and strict RLS policies.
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
