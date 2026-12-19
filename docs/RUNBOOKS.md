# Runbooks

Operational procedures for the Subdomain control plane and edge. Every runbook is
fail-closed, server-side only, prints no secrets and performs no Cloudflare DNS mutation.

---

## 1. KV route rebuild / repair (`SITES` namespace)

### When to use it

- KV is empty (fresh environment) or suspected to have drifted from Postgres.
- A site/subdomain status changed without its route being synced (e.g. after a failed sync
  request or a manual database change).
- After restoring Postgres or KV, to converge `site:<hostname>` keys to the database.

Postgres is the source of truth. The tool computes:

- **puts** — one `site:<hostname>` record for every **published** site whose subdomain is
  **active**; values are rebuilt from the current rows (so stale values are overwritten).
- **deletes** — every existing key under the `site:` prefix that is no longer in that set
  (orphans, reserved/disabled routes, deleted rows).
- Keys outside the `site:` prefix (if any ever exist) are never touched.

No SQL is executed. The script reads Postgres over REST and calls the Cloudflare KV REST
API: list keys, then (only with `--apply`) put/delete values. There are no DNS calls.

### Safety properties

- `pnpm rebuild:kv` is a **dry run by default**: it reads DB rows and lists KV key names,
  but sends no KV writes.
- `pnpm rebuild:kv:apply` is the explicit write gate. It requires human approval of the
  exact target Supabase project/URL, Cloudflare account, and KV namespace.
- The planner validates every row shape, duplicate site ids, missing sites, site/organization
  mismatches and that every hostname is one level under `CLOUDFLARE_SITES_ROOT_DOMAIN`
  **before** the first KV write. An inconsistent snapshot aborts with no writes.
- Output prints only mode, counts and `site:` key names. It never prints row values, KV
  values, tokens, service-role keys or hashes.
- Applying is idempotent; if a run fails midway, fixing the transient cause and re-running
  converges.

### Prerequisites

- Node `24.15.0` via `nvm use` / `fnm use`, then `pnpm install --frozen-lockfile`.
- A git-ignored `.env.local` containing the server-side variables (never commit or paste
  them anywhere):
  - `CLOUDFLARE_API_TOKEN` — scoped token with Workers KV Storage edit on the account.
  - `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`.
  - `CLOUDFLARE_SITES_ROOT_DOMAIN` — e.g. `livocal.tech`.
  - `CLOUDFLARE_SITES_KV_NAMESPACE_ID` — must match the `SITES` binding in `wrangler.toml`
    (`26478f2dbf904bc0ab15cd358b68e206`).
  - `SUPABASE_URL` — control-plane project URL (local stack: `http://127.0.0.1:54421`).
  - `SUPABASE_SERVICE_ROLE_KEY` — service-role key used **only** by this operator script.
- Local stack only: `pnpm supabase:start`, then read the local URL/service-role key from
  `pnpm exec supabase status -o env` into `.env.local` without echoing it.
- Hosted targets: the hosted Supabase project, hosted database time window, Cloudflare
  account and KV namespace require explicit human approval before a dry run (reads) or
  apply (writes). Production databases are off-limits without approval.

### Procedure

1. **Confirm the target without printing secrets.**
   - Check `CLOUDFLARE_SITES_KV_NAMESPACE_ID` equals the namespace bound to the deployed
     Worker (`wrangler.toml` → KV binding `SITES`).
   - Check `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_SITES_ROOT_DOMAIN` and `SUPABASE_URL`
     point at the intended environment.
   - Note the plan and blob counts in the dry-run output.

2. **Dry run** (always safe; reads DB + lists KV):

   ```bash
   pnpm rebuild:kv
   ```

   Expected shape:

   ```text
   Mode: dry-run
   Plan: <N> put(s), <M> delete(s)
     + site:<hostname>
     - site:<orphan-hostname>
   Dry run only: no KV writes. Re-run with --apply after approval to apply.
   ```

   `<N>` equals the number of published+active subdomains; `<M>` should be the number of
   orphan keys to remove. Puts are planned for every active route because the planner
   rewrites values from Postgres rather than diffing existing values. Review the list of
   deletes before applying; unexpected deletes mean the snapshot or target is wrong.

3. **Approval gate.** Obtain explicit approval for `--apply` against the confirmed
   account, namespace and Supabase target. Never apply to production without approval.

4. **Apply:**

   ```bash
   pnpm rebuild:kv:apply
   ```

   Writes every planned put, then deletes every planned orphan, then prints:

   ```text
   Mode: apply
   Plan: <N> put(s), <M> delete(s)
   ...
   Applied: <N> written, <M> deleted.
   ```

5. **Verify.**
   - Re-run `pnpm rebuild:kv`; deletes should now be `0` (puts will still list the active
     routes because they are rewritten on apply).
   - Request an active hostname through the deployed Worker (`https://<hostname>/`): HTTP
     `200` with the clearly marked placeholder until Phase 5 R2 serving; a disabled/unknown
     host returns `404`; `/__router/health` returns the health JSON.
   - No DNS change is expected or needed.

### Failure, rollback and recovery

- **Partial apply failure:** fix the transient cause (network/timeout/API permission) and
  re-run `pnpm rebuild:kv:apply`. Because values are derived from Postgres and deletes are
  idempotent, re-running converges.
- **Bad snapshot/root mismatch:** the script aborts before writing. Fix the bad rows or
  environment configuration; do not bypass the validation.
- **Route rollback (disable a site/subdomain):** change the database status (e.g. release
  a subdomain / soft-delete a site via the app or trusted operator SQL approval), then
  re-run the dry-run and apply. The route becomes a planned delete and the Worker returns
  `404` after deletion.
- **Emergency namespace rollback:** the Worker reads KV per request, so deleting the
  affected keys (or the namespace after approval) immediately makes those hosts return
  `404`; redeploying the previous Worker version restores the prior binding. Restore KV
  from Postgres with this runbook afterwards.

---

## 2. `sync-site-route` Edge Function (built; deployment pending approval)

Source: `supabase/functions/sync-site-route/`. Request: `POST /functions/v1/sync-site-route`
with JSON `{ "siteId": "<uuid>" }`, `Authorization: Bearer <user access token>`,
`apikey: <public anon key>` and `Content-Type: application/json`.

### Server environment

- Supabase provides `SUPABASE_URL` and `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`)
  to deployed functions automatically.
- Set Cloudflare secrets with `supabase secrets set` (never in `VITE_*` or committed):
  `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`,
  `CLOUDFLARE_SITES_ROOT_DOMAIN`, `CLOUDFLARE_SITES_KV_NAMESPACE_ID`.
- `DASHBOARD_URL` is the exact allowed browser origin for CORS; empty/invalid rejects
  cross-origin browser calls.
- The function uses the anon key plus the caller's token only — no `service_role`. RLS
  scopes site/subdomain reads and `is_org_admin` enforces owner/admin RBAC; hostnames
  outside the configured root and cross-site rows abort before any KV write.
- Missing/invalid server configuration returns a static `500` and logs only variable names
  (never values).

### Local status and next steps

- Local Edge Runtime is disabled in `supabase/config.toml`, so the function is not served
  by the local stack. It is unit-tested with mocked Supabase/Cloudflare fetch dependencies
  (`tests/unit/cloudflare/sync-handler.test.ts`, `sync-gateway.test.ts`,
  `kv-store.test.ts`).
- Deploying `sync-site-route` and wiring the dashboard to call it after site/subdomain
  mutations (with idempotent retry on `502`/`503`) is pending explicit hosting approval and
  staging integration (Step 4.4). Until then, live KV is populated only through an approved
  `pnpm rebuild:kv:apply`.
- Responses are static errors with `Cache-Control: no-store` and
  `X-Content-Type-Options: nosniff`; `200` returns
  `{ "ok": true, "synced": [{ "hostname": "...", "action": "written" | "deleted" }] }`.
  Retries are safe (`502`/`503` responses say so).
