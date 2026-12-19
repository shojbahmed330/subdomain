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
  - `SUPABASE_SERVICE_ROLE_KEY` — service-role key used **only** by the operator-only
    rebuild and drift-check CLIs (`scripts/rebuild-site-routes.mjs`,
    `scripts/check-site-routes.mjs`).
- Local stack only: `pnpm supabase:start`, then read the local URL/service-role key from
  `pnpm exec supabase status -o env` into `.env.local` without echoing it.
- Hosted targets: identify the hosted Supabase project, hosted database time window,
  Cloudflare account and KV namespace before approval. Production databases are never
  accessed or modified. Reads (dry run/check) and writes (apply) against hosted targets —
  including non-production Supabase projects and Cloudflare accounts/KV namespaces —
  require explicit human approval of the exact target; production Cloudflare resources
  require explicit human approval.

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
   account, namespace and Supabase target. Production databases are never accessed or
   modified. Reads (dry run/check) and writes (apply) against hosted targets — including
   non-production Supabase projects and Cloudflare accounts/KV namespaces — require
   explicit human approval of the exact target; production Cloudflare resources require
   explicit human approval.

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

### Drift / orphan check

`pnpm check:kv` is a **read-only** drift check for the `SITES` namespace. It loads the
Postgres snapshot with the service-role key, lists the existing `site:` key names and reads
the values of active route keys to compare them with the values rebuilt from Postgres. It
never writes KV, calls DNS or prints KV values, tokens, service-role keys or response
bodies.

- **Required server-side env:** the same variables as `rebuild:kv`, loaded from `.env.local`
  or the shell and never printed: `CLOUDFLARE_API_TOKEN` (Workers KV Storage read on the
  account), `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`,
  `CLOUDFLARE_SITES_ROOT_DOMAIN`, `CLOUDFLARE_SITES_KV_NAMESPACE_ID`, `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY`.
- **Command:**

  ```bash
  pnpm check:kv
  ```

- **Output:** `Mode: check`, the counts of active routes, missing routes, mismatched values
  and orphan keys, then one line per finding using key names only (`missing <key>`,
  `mismatch <key>`, `orphan <key>`).
- **Findings:**
  - **missing** — a published site with an active subdomain has no `site:<hostname>` KV
    entry (a DB route without a KV entry / orphan DB row).
  - **mismatch** — the KV key exists but its stored value differs from the value rebuilt
    from Postgres (stale KV value).
  - **orphan** — an existing `site:` KV key has no matching published+active DB route
    (disabled, reserved, deleted or absent row).
- **Exit codes:** `0` when no drift is found (`No route drift detected.`); `1` when drift is
  found (`Drift detected: run pnpm rebuild:kv for a dry-run plan, then an approved pnpm rebuild:kv:apply.`)
  or the check fails (`check-site-routes failed: <message>`, naming only variables/rules,
  never values or secrets).
- **Approval:** reading a hosted Supabase project or hosted Cloudflare KV namespace
  requires explicit human approval of the exact target, just like the rebuild dry run.
  Production databases are never accessed or modified. Reads (dry run/check) and writes
  (apply) against hosted targets — including non-production Supabase projects and
  Cloudflare accounts/KV namespaces — require explicit human approval of the exact target;
  production Cloudflare resources require explicit human approval.
- **Remediation:** resolve drift only through the existing flow above — review the
  `pnpm rebuild:kv` dry-run plan, obtain approval for the exact target, run
  `pnpm rebuild:kv:apply`, then re-run `pnpm check:kv` to confirm no drift remains.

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

---

## 3. Router Worker release, rollback and secrets

Source of truth: `wrangler.toml` (environments/bindings), `.github/workflows/worker-release.yml`
(protected release + rollback), `scripts/worker-version-id.mjs` (version capture),
`scripts/worker-smoke.mjs` (post-deploy check) and `docs/REPORT.md` (recorded versions).

### Environments

| Environment | Wrangler target                        | Worker / trigger                                                 | Root var               | KV binding                                   | Notes                                                                                               |
| ----------- | -------------------------------------- | ---------------------------------------------------------------- | ---------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| production  | top-level `wrangler.toml` (no `--env`) | `subdomain-workers` on `*.livocal.tech/*` (`livocal.tech` zone)  | `livocal.tech`         | `SITES` = `26478f2dbf904bc0ab15cd358b68e206` | Live production Worker; untouched until an approved release                                         |
| staging     | `--env staging` (`[env.staging]`)      | `subdomain-workers-staging`, `workers_dev = true`, `routes = []` | `staging.livocal.tech` | none yet — **approval gate**                 | `routes = []` overrides inherited top-level routes so staging can never take `livocal.tech` traffic |

- The staging KV namespace does not exist yet. Only after explicit approval, create it with
  `wrangler kv namespace create SITES --env staging` (or the dashboard) and add its **own**
  id as `[[env.staging.kv_namespaces]]` with `binding = "SITES"` in `wrangler.toml`.
  Never reuse the production namespace id. Until then the staging dry-run/deploy prints a
  Wrangler warning that top-level `kv_namespaces` is not inherited; that is expected and
  the staging Worker runs without a KV binding (scaffold behaviour).
- A public staging hostname under `staging.livocal.tech` needs its own wildcard DNS/route
  and is a separate approval gate. Until then staging is reachable only on its
  `workers.dev` URL.
- No account id, zone id or API token is stored in `wrangler.toml`. Zone routing uses the
  public `zone_name = "livocal.tech"`.

### One-time GitHub Environment setup (manual, not in git)

Create two GitHub Environments: `worker-staging` and `worker-production`.

| Setting                             | `worker-staging`                                                                      | `worker-production`                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Required reviewers                  | Recommended                                                                           | **Required** (deploy job waits for approval)                           |
| Deployment branches/tags            | Any branch                                                                            | Tags matching `worker-v*` (workflow also enforces this guard)          |
| Secret `CLOUDFLARE_API_TOKEN`       | Scoped token for the account (Workers Scripts edit; KV edit only when binding exists) | Separate/equally scoped token                                          |
| Variable `CLOUDFLARE_ACCOUNT_ID`    | Cloudflare account id                                                                 | Cloudflare account id                                                  |
| Variable `WORKER_SMOKE_URL`         | `https://subdomain-workers-staging.<account-subdomain>.workers.dev`                   | A routed host origin under the root, e.g. `https://smoke.livocal.tech` |
| Variable `WORKER_SMOKE_ROOT_DOMAIN` | `staging.livocal.tech`                                                                | `livocal.tech`                                                         |

- `.github/workflows/worker-release.yml` runs only on `workflow_dispatch` or a pushed
  `worker-v*` tag; it has no pull-request trigger. `verify` runs `pnpm check` and both
  dry-runs without any credentials. `deploy` is bound to the chosen protected environment.
- Pull-request CI (`.github/workflows/ci.yml`) runs `pnpm worker:dry-run` only — no
  secrets, no Cloudflare calls, never a deploy.
- Never paste the token into chat, an issue, a commit or `wrangler.toml`.

### Release procedure

1. Confirm `main` is green (CI `ci` check) and you are releasing an approved commit.
2. Start the workflow — **this requires explicit deploy approval**:
   - **Production:** `git tag worker-vYYYY.MM.DD && git push origin worker-vYYYY.MM.DD`
     (any `worker-v*` tag), or Actions → _Worker release_ → _Run workflow_ → choose
     `worker-production` from the `worker-v*` tag ref.
   - **Staging:** Actions → _Worker release_ → _Run workflow_ → `worker-staging` from the
     chosen branch/tag (usually `main`).
3. Approve the paused `deploy` job in the protected GitHub Environment after checking the
   ref, commit SHA and that `verify` passed.
4. The job runs `pnpm exec wrangler deploy --message "release <ref> (<sha>)"` with
   `--env staging` for staging, using `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
   from the environment as process environment variables (never command-line arguments).
5. The Worker Version ID is extracted from captured deploy output with
   `node scripts/worker-version-id.mjs <log>` (Wrangler's `Current Version ID:` line),
   written to the job log and GitHub step summary, and echoed in the job summary. Record
   it in the release notes / `docs/REPORT.md`.
6. The smoke step runs `node scripts/worker-smoke.mjs` with `WORKER_SMOKE_URL` and
   `WORKER_SMOKE_ROOT_DOMAIN`:
   - `GET /__router/health` → `200`, exact health JSON, `Cache-Control: no-store`,
     `X-Content-Type-Options: nosniff`.
   - Host parsing fails closed: when the smoke URL host is one level under the root,
     `https://www.<root>/` must return `404`; otherwise (workers.dev staging URL) the
     outside-root base host must return `404` for non-health paths.
   - Failure messages are static and never print response bodies, headers or secrets.
   - If the smoke step fails, treat the release as failed and roll back (below).
7. Record the version id and CI/workflow run link in the completion report.

Local dry-runs (no credentials, no network): `pnpm worker:dry-run` and
`pnpm worker:dry-run:staging`.

### Rollback procedure

Rollback switches 100% of traffic to an existing Worker Version. It does **not** revert KV
contents, KV bindings, routes, vars or secrets; if a release changed configuration, fix
forward or revert `wrangler.toml` and redeploy after the rollback.

**Option A — workflow (preferred, approval-gated):**

1. Actions → _Worker release_ → _Run workflow_.
2. Choose the protected environment (`worker-staging` or `worker-production`) and set
   `rollback_version_id` to the previously recorded version UUID (the run summary records
   it).
3. Approve the paused deploy job. It runs
   `pnpm exec wrangler rollback --yes --message "rollback <ref> (<sha>)" [--env staging] <version-id>`
   and then the same smoke test.

**Option B — manual operator command** (only with approval; use a git-ignored env file or
shell env, never put the token in the command line):

```bash
# List recent deployments/versions first (ids are not secrets):
pnpm exec wrangler deployments list
pnpm exec wrangler versions list

# Production rollback (top-level config):
pnpm exec wrangler rollback --yes --message "rollback: <reason>" <version-id>

# Staging rollback:
pnpm exec wrangler rollback --yes --message "rollback: <reason>" --env staging <version-id>

# Verify after rollback:
node scripts/worker-smoke.mjs --url <WORKER_SMOKE_URL> --root-domain <root>
```

Rollback does not require a DNS change; no new DNS record is ever created during release
or rollback.

### Secrets, rotation and local notes

- The Router Worker currently has **no runtime secrets**: only the public
  `SITES_ROOT_DOMAIN` var (in `wrangler.toml`) and the `SITES` KV namespace identifier.
  Future runtime secrets (if any) are set with
  `pnpm exec wrangler secret put <NAME>` (production) or
  `pnpm exec wrangler secret put <NAME> --env staging` (staging) from a masked prompt or
  `--secrets-file` (never in `[vars]`, `VITE_*` or git), and are never echoed in logs.
- The deploy credential is the GitHub Environment secret `CLOUDFLARE_API_TOKEN`; account
  identity is the environment variable `CLOUDFLARE_ACCOUNT_ID`. Both environments should
  use least-privilege, environment-appropriate tokens. Do not enable debug logging
  (`ACTIONS_STEP_DEBUG`) on release jobs.
- **Rotation:** create a replacement scoped token in Cloudflare, update the
  `CLOUDFLARE_API_TOKEN` secret in both GitHub Environments, update the git-ignored
  `.env.local` (local operators), verify with a dry-run/approved release, then revoke the
  old token. Rotate immediately if a token ever lands in a tracked file, chat or log; never
  paste tokens in chat.
- `wrangler dev` loads `.env.local` values as local-only bindings for local testing; the
  release workflow has no `.env.local` checkout and never uploads `.env.local` contents.
