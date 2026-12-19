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
- `functions/_shared/` — server-side-only helpers (validated env, Cloudflare API client,
  shared `site:<hostname>` KV contract, sync/rebuild logic). `functions/sync-site-route/`
  — HTTP handler, Supabase gateway and Deno `serve` entry for the server-side KV route sync
  endpoint. Edge Runtime is disabled in `config.toml` locally; the function is tested with
  mocked fetch dependencies and is not deployed yet. Server-side secrets belong in the
  git-ignored `.env.local` / `supabase secrets set`; `src/` must never import this folder.
  The operator-only KV rebuild and drift-check CLIs (`pnpm rebuild:kv`, dry-run by
  default, and read-only `pnpm check:kv`) are the only scripts that read
  `SUPABASE_SERVICE_ROLE_KEY` (server-side, never printed).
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
pnpm rebuild:kv        # dry-run KV route rebuild from Postgres (reads only)
pnpm supabase:stop
```

Security rules:

- Only the public anon/publishable key may leave the database environment for browser or
  Edge Function use. The `service_role` key and `sb_secret_*` keys are rejected by
  `src/config/env.ts`; the Edge Function uses the anon key plus the caller's token (RLS +
  `is_org_admin`). The service-role key is read only by the server-side operator rebuild
  and drift-check scripts from the git-ignored environment and must never be committed or
  printed.
- Any new table must enable RLS in the same migration and come with a policy for every
  role that needs access. No `using (true)` policies.
- Migrations must stay idempotent enough to replay on a local database
  (`create table if not exists`, `create or replace`, `drop policy if exists`, …).
