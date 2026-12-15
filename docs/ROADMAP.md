# Roadmap — Subdomain (livocal.app)

**Date:** 2026-12-15
**Repository:** `https://github.com/shojbahmed330/subdomain` (branch `main`)
**Baseline commit:** `fe10941` — `feat(cloudflare): add server-side cloudflare client, env validation and wrangler scaffold`
**Baseline status:** CI green (`49423379279`), 220 unit tests, 26 e2e tests, 107 tenancy checks, 13 RLS checks.

This is the single forward-looking plan for the product. It records what is already built,
what remains, the order the remaining work should happen in, and the acceptance gate for
each step. It is a planning document, not a claim that any unbuilt feature exists.

Status legend:

- **DONE** — implemented, verified locally and in CI, and pushed.
- **NEXT** — the next approved unit of work.
- **PLANNED** — designed here, not implemented.
- **DECISION** — needs an owner decision before implementation.
- **GATE** — creates or touches real external resources and needs explicit human approval.

---

## 1. How this roadmap is executed

The repository already has a working rhythm. Every step keeps it:

1. **Audit before changing anything.** Read the relevant code, migrations, docs and tests;
   report the current behaviour and the intended change.
2. **One step at a time.** Do not start the next step until the current one is reported,
   pushed and green.
3. **Database work is additive.** A new migration, never an edit to an existing migration;
   regenerate `src/types/database.ts`; run `pnpm verify:rls` and `pnpm verify:tenancy`.
4. **Security is enforced in trusted layers.** RLS, constraints, triggers and security-definer
   RPCs enforce authorization; UI rules are convenience only.
5. **No fake product data.** No invented counts, charts, statuses or success messages. An
   unbuilt screen stays disabled and labelled “Coming soon”.
6. **Tests are real.** New behaviour gets unit tests, e2e coverage where a user can see it,
   and a verification script check where the database is the security boundary.
7. **Every step ends with evidence.** `pnpm install --frozen-lockfile`, `pnpm check`,
   `pnpm test:e2e`, `pnpm verify:rls`, `pnpm verify:tenancy`, commit, push, green CI, and a
   completion report with the pushed SHA and CI run ID.
8. **External resources are gated.** No Cloudflare DNS record, Worker, R2 bucket, KV
   namespace, hosted Supabase project, payment provider or production deployment is created
   without explicit approval of the exact target and action.

### Definition of Done for every step

- [ ] Scope matches the approved step; no unrelated refactor.
- [ ] Any schema change is a new idempotent migration; existing migrations untouched.
- [ ] RLS enabled on every new table, deny-by-default grants, policies for every intended role.
- [ ] Plan limits checked through `public.check_plan_limit(...)`, never hardcoded.
- [ ] Audit rows written through triggers/`record_audit_log`, never by clients.
- [ ] Generated types updated and committed.
- [ ] Unit tests, e2e tests and verification checks added or updated.
- [ ] `pnpm check` exits 0 with zero lint warnings.
- [ ] `pnpm test:e2e`, `pnpm verify:rls`, `pnpm verify:tenancy` exit 0 locally.
- [ ] Docs updated (`README`, `ARCHITECTURE`, `PROGRESS`, `REPORT`, this roadmap status).
- [ ] Commit pushed to `origin/main`; CI green on that commit.
- [ ] Completion report includes commands, exit codes, real output tails, PASS/FAIL/NOT RUN
      criteria, deviations, known issues and the pushed SHA.

---

## 2. Current state — what is already complete

### 2.1 Completed phases

| Phase                  | Scope                                                                                                                          | Status   | Evidence                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------- |
| Phase 1, Steps 1.1–1.4 | Vite/React/TypeScript foundation, design tokens, Supabase `profiles` + RLS, email auth, protected dashboard, GitHub Actions CI | **DONE** | 13 RLS checks, auth e2e, green CI; commits `c5566ca` … `2bddc9e`                               |
| Phase 2, Step 2.1      | Organizations, memberships, invitations, `platform_admins`, DB-enforced RBAC, personal organization on signup                  | **DONE** | Migration `20261215090000_create_tenancy.sql`, 51 initial tenancy checks                       |
| Phase 2, Step 2.2      | Organization switcher, team page, invitation acceptance RPC + public invitation page                                           | **DONE** | Migration `20261215120000_add_accept_invitation_rpc.sql`, 66 tenancy checks                    |
| Phase 2, Step 2.3      | Dashboard shell context, organization-scoped overview, permission-aware navigation                                             | **DONE** | 20 unit files / 193 tests, 26 e2e tests at that step                                           |
| Phase 2, Step 2.4      | Plans, plan limits, organization plan columns, audit log + seven audit triggers, `check_plan_limit` / `get_plan_limit`         | **DONE** | Migration `20261215130000_add_plans_limits_audit.sql`, 107 tenancy checks                      |
| Phase 3, Step 3.1      | Server-side Cloudflare env validation, framework-agnostic API client, `wrangler.toml` scaffold, import boundary, mocked tests  | **DONE** | Commit `fe10941`; 3 files / 27 new unit tests                                                  |
| Phase 3, Step 3.2a     | Router Worker source, host validation, health/placeholder, Wrangler devDependency + dry-run, 15 Node unit tests                | **DONE** | `workers/router/`, `tests/unit/worker/router.test.ts`, `pnpm worker:dry-run`                   |
| Phase 4, Steps 4.1–4.2 | Sites/subdomains schema, RLS, plan-limit triggers, audit, sites API + list/detail UI, 38 unit + 1 e2e test                     | **DONE** | Migration `20261215140000_add_sites_subdomains.sql`; 133 tenancy checks; `src/features/sites/` |

### 2.2 What exists in the repository today

**Control plane (Supabase/Postgres):**

- `profiles` — one row per `auth.users` user; own-row SELECT/UPDATE.
- `organizations` — tenant root; `plan_id` (default `free`), `plan_started_at`,
  `plan_expires_at`.
- `organization_members` — `owner` / `admin` / `member`; DB-enforced RBAC and last-owner rule.
- `invitations` — 64-char token, 7-day expiry, pending uniqueness, invitee-only acceptance.
- `platform_admins` — no client grants, no RLS policies; service role only.
- `plans` / `plan_limits` — free/starter/pro/business, public read-only reference data.
- `audit_logs` — immutable, owner/admin read only, written by security-definer triggers.
- Security-definer helpers: `is_org_member`, `is_org_admin`, `accept_invitation`,
  `get_invitation_preview`, `list_organization_members`, `record_audit_log`,
  `get_plan_limit`, `check_plan_limit`, plus RBAC/audit triggers.

**Dashboard (React SPA):**

- Public landing page, login/signup/forgot/reset/callback flows, protected `/dashboard`.
- Organization switcher, active-organization context, team page (`/dashboard/team`) with
  RBAC-aware controls, invitations, and the public `/invitations/:token` acceptance page.
- Organization-scoped overview with real organization/role data and clearly marked
  placeholders; Sites, Domains, Deploys and Billing are inert “Coming soon” items.
- Typed Supabase browser client and typed API boundaries
  (`features/auth/api.ts`, `features/organizations/api.ts`).

**Cloudflare foundation:**

- `supabase/functions/_shared/env.ts` — Zod validation of server-side Cloudflare variables.
- `supabase/functions/_shared/cloudflare/client.ts` — typed API client for token verification,
  zones and DNS records; no real API call in tests or CI.
- `wrangler.toml` — name and compatibility date only; no account id, zone id, routes or
  bindings.
- ESLint + unit-test import boundary keeping server-side code out of `src/`.

**Verification and delivery:**

- 220 unit tests in 23 files; 26 Playwright tests; 107 tenancy checks; 13 profile RLS checks.
- One sequential GitHub Actions `ci` job: frozen install → `pnpm check` → local Supabase →
  migration reset → e2e → RLS → tenancy → cleanup.
- No hosted Supabase project, no real Cloudflare resource, no payment provider, no
  production deployment.

### 2.3 What does **not** exist yet

- No Sites, Subdomains, Deployments, Uploads, Assets or Custom Domains tables.
- No Edge Function endpoints (only `_shared` scaffolding).
- No Router Worker source, Worker route, wildcard DNS record, R2 bucket or KV namespace.
- No site upload, build, deploy, rollback or serving path.
- No plan-limit enforcement on any insert path.
- No plan/billing UI, no `change_plan` RPC, no payment integration.
- No audit-log viewer UI.
- No hosted Supabase project, production auth configuration or production frontend hosting.

---

## 3. Target architecture and non-negotiable invariants

```text
Dashboard SPA ──HTTPS──▶ Supabase Auth ──JWT──▶ Postgres (RLS per tenant)
      │                                              │
      │                                              └──▶ jobs / build queue
      ▼
Edge Functions / API ──▶ Build plane (isolated container) ──▶ artefacts in R2
      │                                                              │
      └── metadata / signed URLs                                     ▼
                                                     Router Worker + KV ──▶ customer site
```

Invariants for every remaining phase:

1. **Customer code never runs in the dashboard backend, Edge Functions or Postgres.** Builds
   run in isolated containers/Workers with CPU, memory, time and network limits.
2. **Tenant isolation is enforced by Postgres RLS and constraints.** Every tenant table has
   `organization_id`; browser access is deny-by-default; service role is server-side only.
3. **One wildcard DNS record, no DNS call per subdomain.** A new subdomain changes database
   metadata plus KV, not Cloudflare DNS.
4. **Only one-level subdomains are supported** under the root (`<handle>.livocal.app`);
   `a.b.livocal.app` is rejected unless a separate certificate strategy is approved.
5. **Plan limits are read from `plans` / `plan_limits` through `check_plan_limit`.** No
   hardcoded limits, no client-side enforcement as the boundary.
6. **Audit events are immutable and minimal.** Never store tokens, emails, passwords,
   secrets, site contents or customer documents in audit metadata.
7. **Secrets stay server-side.** `VITE_*` is public; Cloudflare, Supabase service-role and
   payment secrets live only in server-side environment/secret stores.
8. **No unapproved external side effects.** Real DNS, Workers, buckets, hosted migrations,
   payment products and production deploys are gated.

---

## 4. Phase overview

| Phase                                  | Outcome                                                    | Status                              | Depends on | Approval gate                                   |
| -------------------------------------- | ---------------------------------------------------------- | ----------------------------------- | ---------- | ----------------------------------------------- |
| 3. Cloudflare base                     | Wildcard DNS, Router Worker, deploy pipeline               | **3.1–3.2a DONE; 3.2b–3.3 PLANNED** | 3.1        | **GATE** for real DNS/Worker resources          |
| 4. Sites, subdomains, serving metadata | Tenant sites + reserved subdomains, KV routing             | **4.1–4.2 DONE; 4.3–4.4 PLANNED**   | 3.2, 2.4   | DB only; staging resources gated                |
| 5. Content ingestion and R2 storage    | Upload, validate and store static artefacts                | **PLANNED**                         | 4.x        | **GATE** for R2 bucket                          |
| 6. Build plane                         | GitHub connect, isolated builds, artefacts                 | **PLANNED**                         | 5.x        | **DECISION + GATE** for queue/containers        |
| 7. Deployments and rollback            | Versioned deploys, status, rollback, history               | **PLANNED**                         | 6.x        | No new external resource                        |
| 8. Custom domains                      | Connect, verify, certify and route customer domains        | **PLANNED**                         | 3.2, 7.x   | **DECISION + GATE** for TLS/Cloudflare for SaaS |
| 9. Dashboard completion                | Sites/Domains/Deploys screens, real overview, audit viewer | **PLANNED**                         | 4.x–8.x    | No new external resource                        |
| 10. Security and operations hardening  | Abuse limits, headers, monitoring, backups, admin tooling  | **PLANNED**                         | 9.x        | **GATE** for production monitoring              |
| 11. Billing and plans                  | Paid subscriptions, plan changes, invoices, entitlements   | **PLANNED**                         | 9.x        | **DECISION + GATE** for payment provider        |
| 12. Production launch                  | Hosted Supabase, production Cloudflare, release, on-call   | **PLANNED**                         | 10.x, 11.x | **GATE** for every production resource          |

Recommended order is top-to-bottom. Billing is deliberately late (Phase 11) so payment
provider, tax and currency decisions do not block the serving/build core.

---

## 5. Detailed phase plan

## Phase 3 — Cloudflare base (3.1 DONE; 3.2–3.3 remaining)

### Step 3.1 — Server-side foundation (DONE)

Already shipped: env validation, API client, `wrangler.toml` scaffold, import boundary,
27 mocked unit tests, docs. Nothing real was created.

### Step 3.2a — Router Worker source and local dry-run (DONE)

Shipped: `workers/router/src/router.ts` + `index.ts`, `wrangler.toml` main entry,
`wrangler` `4.173.1` devDependency, `worker:dry-run` script, 15 Node unit tests for host
parsing/health/placeholder/404/405/503, docs. No real Cloudflare resource exists.

### Step 3.2b — Wildcard DNS and Router Worker deploy (GATE; not started)

**Goal:** prove the serving edge exists and can identify a one-level subdomain before any
site data exists.

**Prerequisites / gates**

- Cloudflare account and the sites root zone are available.
- API token scopes approved for the exact actions used: zone read, DNS edit, Workers routes
  edit (least privilege; no account-wide token).
- Explicit approval to create the wildcard/`app`/`api`/`www` DNS records and the Worker route
  in a staging zone.

**Work**

1. Add `wrangler` as a devDependency (first Worker source exists now) and decide the final
   layout: keep root `wrangler.toml` with `workers/router/src`, or split into
   `workers/router/wrangler.toml`. Document the choice.
2. Create the Router Worker source (no customer code execution):
   - parse `Host`, lowercase it, strip the port;
   - accept only `<label>.<root>` with a valid DNS label (1–63 chars, no leading/trailing
     hyphen, no nested labels);
   - reserve `app`, `api`, `www`, `admin`, `mail` and similar infrastructure names;
   - return a clear `404` for unknown hosts, a `200` health response for an internal path,
     and a placeholder “no site published yet” response for a valid subdomain until KV
     exists;
   - no secrets in code, no token in responses/logs.
3. Add unit tests for host parsing, reserved names, nested-subdomain rejection, unknown host
   and health response; add a Wrangler dry-run check for the bundle.
4. Apply the documented DNS plan in the approved staging zone:
   - `*` `AAAA` `100::`, proxied;
   - explicit `app`, `api`, `www` records for their endpoints;
   - route `*.<root>/*` to the Router Worker.
     Use the existing client only through a one-off approved script or dashboard action; never
     commit credentials.
5. Verify externally: DNS answers, Worker route hit, unknown-host 404, one-level-only
   certificate behaviour, no per-subdomain DNS record created.
6. Document rollback (delete route/records) and monthly cost implications.

**Acceptance**

- [ ] Router Worker unit tests and dry-run pass; `pnpm check` still green.
- [ ] Wildcard DNS resolves through the Worker in the approved staging zone.
- [ ] `foo.<root>` reaches the Worker; `a.b.<root>` is rejected; unknown/reserved hosts do
      not serve customer content.
- [ ] No credential, account id or zone id is committed.
- [ ] No DNS record is created per subdomain.
- [ ] Docs list the exact resources created, their rollback and the approval reference.

**Risks:** proxied `100::` behaves as a placeholder only when the Worker route is active;
route/record ordering can briefly expose the placeholder origin. Apply with a maintenance
window and verify immediately.

### Step 3.3 — Worker deployment pipeline and environment separation

**Goal:** make Worker releases repeatable, reviewable and reversible without exposing secrets.

**Work**

1. Define staging and production Worker environments; keep account/zone ids in environment
   configuration, never in tracked files.
2. Add a deploy workflow (or documented manual release) with:
   - install → typecheck/lint/unit tests → Wrangler dry-run on every PR;
   - deploy only on an approved tag/branch, using GitHub environment protection;
   - post-deploy health check and version id capture;
   - rollback command/runbook.
3. Store Worker secrets with Wrangler/GitHub environment secrets; document rotation. No secret
   is printed in logs.
4. Add a smoke test against staging that checks the health path and host parsing.
5. Document the release process in `README`/`ARCHITECTURE`.

**Acceptance**

- [ ] PRs run the Worker dry-run but never deploy.
- [ ] An approved release deploys a versioned Worker, records the version id, passes the
      health check, and can be rolled back.
- [ ] No secret appears in logs, config or git.
- [ ] CI remains green and production is untouched until the launch gate.

---

## Phase 4 — Sites, subdomains and serving metadata

**Outcome:** an organization can create a site and reserve a unique one-level subdomain;
the metadata reaches KV; plan limits are enforced in the database.

### Step 4.1 — Sites and subdomains schema, RLS and limits

**Goal:** the tenant data model behind the product.

**Proposed schema (names may be adjusted in the step's design review):**

- `sites`
  - `id uuid` PK, `organization_id uuid` FK → organizations (cascade),
  - `name text` (display name), `slug text` (URL-safe), `status text` check
    (`draft` / `published` / `suspended` / `deleted`),
  - `created_by uuid` FK → auth.users (set null), `created_at`, `updated_at`.
  - unique `(organization_id, lower(slug))`; index on `organization_id`.
- `subdomains`
  - `id uuid` PK, `site_id uuid` FK → sites (cascade), `organization_id uuid` (denormalized
    for RLS; keep consistent via trigger),
  - `hostname text` unique (global), `label text`, `is_primary boolean`,
  - `status text` (`reserved` / `active` / `disabled`),
  - timestamps.
  - hostname check: exactly one label plus the configured root, lower-case; reserved names
    rejected; one primary per site.

**Security and enforcement**

- RLS: members SELECT their organization's rows; owners/admins INSERT/UPDATE/DELETE according
  to product rules; no cross-tenant reads. Use `is_org_member` / `is_org_admin`.
- `check_plan_limit(organization_id, 'sites' or 'subdomains', current_count)` called inside
  the insert path (trigger or RPC) with a lock/transaction to avoid concurrent overages.
- Reserved-name list is server-side; never trust a client-supplied hostname.
- Audit actions: `site.created`, `site.updated`, `site.deleted`, `subdomain.created`,
  `subdomain.released`, with minimal metadata (IDs/status only).
- Grants: no anon access; no client writes outside policies; no service-role in the browser.

**Tests**

- Extend `scripts/verify-tenancy-rls.mjs` with cross-tenant isolation, reserved-name
  rejection, nested-hostname rejection, duplicate hostname rejection, limit boundary cases,
  concurrent limit check (where feasible), audit rows and metadata safety.
- Regenerate types; add fixtures.

**Acceptance**

- [ ] Migrations replay from scratch; types regenerated.
- [ ] Cross-tenant SELECT/INSERT/UPDATE/DELETE attempts fail.
- [ ] Subdomain limit enforced; `-1` unlimited works; errors are static and mapped.
- [ ] Audit rows exist with no email/token/secret; clients cannot write audit rows.
- [ ] `pnpm verify:rls` and `pnpm verify:tenancy` pass with expanded checks.

### Step 4.1 — Sites and subdomains schema, RLS and limits (DONE)

Shipped: `public.sites` / `public.subdomains` migration with RLS, immutable
organization/creator references, one-level/reserved-label/unique-hostname checks, plan-limit
triggers under a per-organization advisory lock, audit actions and 133 tenancy checks.

### Step 4.2 — Site and subdomain API + UI (DONE)

Shipped: `src/features/sites/` schemas/API, `/dashboard/sites` list/create, site detail with
subdomain reserve/release, plan-limit error mapping, 38 unit tests and a Playwright flow.
Members are read-only; no fake counts or site content.

### Step 4.3 — KV provisioning and Router Worker lookup (NEXT)

**Work**

- Typed API module (`src/features/sites/api.ts`) using the browser client only; errors mapped
  to static messages; TanStack Query keys prefixed `['organizations', orgId, 'sites', ...]`.
- Zod schemas for site name/slug and subdomain label; React Hook Form.
- Sites list page at `/dashboard/sites`, create flow, empty/loading/error states; no fake
  counts. Site detail page with subdomain and status.
- Enable the Sites navigation link; keep Domains/Deploys/Billing “Coming soon” until built.
- Plan-limit and reserved-name errors shown clearly (no raw database text).
- e2e: create site, see it in the list, reload persistence, forbidden subdomain, limit error.

**Acceptance**

- [ ] A member can view sites; the allowed role can create/rename/delete.
- [ ] Subdomain is unique and one-level; reserved/nested names are rejected.
- [ ] Free-plan limit produces a clear UI error; unlimited plans work.
- [ ] Organization switch clears/reloads site queries; no data leakage.
- [ ] No fake metrics; every displayed value comes from the API.

### Step 4.3 — KV provisioning and Router Worker lookup

**Goal:** make a new subdomain routable without a DNS API call.

**Work**

- Create/choose a KV namespace (staging first; production gated) and bind it to the Router
  Worker.
- Define the KV key/value contract: hostname → `{ organizationId, siteId, status,
artifactPrefix, updatedAt }`; no secrets, no customer content in KV.
- Server-side sync path (Edge Function/service): after site/subdomain create, activate,
  disable or delete, write/remove KV. Make it idempotent and retryable; never trust a client
  to write KV.
- Router Worker: look up the hostname, serve the published artefact from R2/KV, return a
  clear placeholder for `draft`, `404` for unknown/disabled, and never expose internal IDs.
- Cache policy: short TTL/`Cache-Control` with explicit invalidation on publish; document
  stale-content behaviour.
- Tests: KV mock unit tests for create/update/delete and Router decisions; staging smoke test.

**Acceptance**

- [ ] Creating a subdomain writes KV without any Cloudflare DNS call.
- [ ] Publishing/disable/delete updates or removes KV and changes Worker behaviour.
- [ ] Unknown/disabled hosts do not serve another tenant's content.
- [ ] KV values contain no secrets or customer document data.
- [ ] Rollback/repair path documented (rebuild KV from Postgres).

### Step 4.4 — Serving integration and limit audit

**Goal:** close the loop and prove the control plane, KV and Worker agree.

**Work**

- End-to-end staging test: create org/site/subdomain → publish fixture → request hostname →
  correct content; switch tenant → no leakage.
- Verify plan-limit enforcement under concurrent requests; add a database-level test/lock.
- Add operational checks for orphan KV entries and orphan DB rows; document reconciliation.
- Update `ARCHITECTURE`, `README`, `PROGRESS`, `REPORT` and this roadmap.

**Acceptance**

- [ ] The full create → publish → serve → disable flow passes against staging.
- [ ] Limits cannot be bypassed by concurrent inserts.
- [ ] Reconciliation is documented and runnable.
- [ ] No real production resource was touched without approval.

---

## Phase 5 — Content ingestion and R2 storage

### Step 5.1 — R2 bucket and asset metadata

- **DECISION/GATE:** bucket names, region/jurisdiction, lifecycle rules, public-access model.
- Add `site_assets` / `uploads` metadata (organization, site, object key, size, content type,
  checksum, status, created_by) with RLS and audit.
- Use private buckets and signed URLs; never make the bucket public by default.
- Define object-key scheme (`org/<org_id>/site/<site_id>/<version>/...`) and retention.

### Step 5.2 — Upload pipeline

- Server-side upload endpoint (Edge Function/Worker) with:
  - authenticated + organization membership check;
  - ZIP/static-file allow-list, max size, entry count, path traversal rejection;
  - storage quota via `check_plan_limit(..., 'storage_mb', current_bytes)`;
  - malware/abuse scanning decision and quarantine state;
  - idempotency key and resumable/failure handling where practical.
- Unit tests with malicious ZIP fixtures, oversized files, path traversal and cross-tenant
  attempts; no customer code executed during validation.

### Step 5.3 — Static artefact validation and extraction

- Require an `index.html`; reject symlinks, absolute paths, `..`, server-side includes and
  executable content; enforce per-file and total limits.
- Extract into a versioned prefix; compute checksums; write an immutable manifest.
- Never serve raw uploads directly; serving goes through the Router Worker and validated
  artefacts.

### Step 5.4 — Quotas, cleanup and abuse controls

- Reconcile storage usage from object metadata, not client claims.
- Lifecycle: delete superseded artefacts after retention; keep the active version.
- Add rate/abuse limits and audit events (`asset.uploaded`, `asset.deleted`).
- Tests for quota boundaries, cleanup and orphan detection.

---

## Phase 6 — Build plane (GitHub-driven deploys)

### Step 6.1 — Architecture decision: queue and isolation

**DECISION:** choose the queue backend (Postgres/pg-boss vs. Cloudflare Queues) and build
isolation (container-per-build vs. sandboxed Worker). Record an ADR covering:

- blast radius of a malicious repository;
- CPU/memory/time/network limits;
- secret isolation and no access to control-plane credentials;
- concurrency, retries, idempotency and cost;
- local development without Docker-in-Docker where possible.

Do not start build code until this decision is approved.

### Step 6.2 — Build jobs schema and RLS

- `build_jobs`: id, organization/site/deployment, source (upload/GitHub), status state
  machine (`queued` / `running` / `succeeded` / `failed` / `cancelled`), attempts,
  timestamps, sanitized error code/message.
- Members read their org's jobs; only service role/worker writes; idempotency key unique.
- Audit `deployment.started` / `deployment.failed` with safe metadata only.
- Tests for cross-tenant access, illegal state transitions and retry idempotency.

### Step 6.3 — GitHub connection

- GitHub App (preferred) or OAuth with least-privilege repo read; store installation id, not
  user tokens, in a server-only table/vault.
- Webhook signature verification, replay protection, branch allow-list, repository
  disconnect/revoke flow.
- Never clone with a long-lived personal token; never log tokens or repository contents.
- UI to connect/disconnect a repository, choose branch and build command only within
  approved constraints.

### Step 6.4 — Isolated builder

- Container/Worker with no control-plane credentials, restricted egress, read-only base
  image, non-root user, CPU/memory/time limits and a hard timeout.
- Deterministic install/build steps; support a documented set of static-site toolchains first.
- Stream sanitized logs; never expose environment variables or secrets.
- Test with fixture repositories: success, failing build, timeout, malicious postinstall,
  huge output and path traversal.

### Step 6.5 — Artefact publishing

- Upload build output to R2 under a new version; write a deployment record only after
  checksum/manifest validation.
- Reject artefacts that exceed quota or contain disallowed files.
- Emit `deployment.succeeded` audit and update KV only on explicit publish.

---

## Phase 7 — Deployments, publish and rollback

### Step 7.1 — Deployments schema

- `deployments`: id, organization/site, version, source, status, artefact prefix, checksum,
  created_by, started/finished timestamps, failure code.
- RLS: members read; owner/admin publish/rollback; service role writes worker state.
- Single active deployment per site enforced by a partial unique index or transactional
  pointer; history retained for rollback.

### Step 7.2 — Orchestration and status

- Queue build/deploy jobs idempotently; retry transient failures with backoff; dead-letter
  path.
- Atomic publish: validate artefact → update active pointer → update KV → audit → invalidate
  cache. If any step fails, keep the previous active version.
- UI/API status: queued/running/succeeded/failed with sanitized errors; no fake progress.

### Step 7.3 — Rollback and retention

- Roll back to a previous successful deployment with one action; audit `deployment.rolled_back`.
- Retention policy for old artefacts and deployment rows; never delete the active version.
- Test rollback after a failed publish and after KV/DB divergence.

### Step 7.4 — Deploy history UI

- Site detail deploy list, status badges, timestamps, source, version, rollback action.
- Empty/loading/error states; members read-only, owners/admins act.
- e2e: upload fixture → deploy → serve → rollback → previous content restored.

---

## Phase 8 — Custom domains

### Step 8.1 — Custom-domain schema

- `custom_domains`: id, organization/site, hostname unique, verification token, status
  (`pending` / `verified` / `active` / `failed` / `disabled`), certificate status, timestamps.
- One-level customer hostnames only unless a separate certificate strategy is approved.
- Plan limit via `check_plan_limit(..., 'custom_domains', current_count)`.
- RLS: members read; owners/admins add/remove; service role updates verification state.

### Step 8.2 — DNS verification

- Issue a random verification token; instruct the customer to add a TXT record (and later a
  CNAME/A record) with exact expected values.
- Verification job with rate limits, retries and clear failure reasons; never bypass DNS or
  certificate checks.
- Audit `custom_domain.added`, `custom_domain.verified`, `custom_domain.removed` with no
  tokens or DNS secrets.

### Step 8.3 — TLS and routing

- **DECISION/GATE:** Cloudflare for SaaS/custom hostnames vs. customer-provided certificates.
- Automate certificate issuance/renewal; track status; fail closed when the certificate is
  not active.
- Router Worker maps verified custom hostnames to the site; HSTS/security headers; no
  cross-tenant fallback.

### Step 8.4 — Custom-domain UI and tests

- Add/verify/remove flow with copyable DNS instructions and live status.
- e2e/staging test with a controlled test domain; verify no serving before verification and
  no certificate bypass.

---

## Phase 9 — Dashboard completion

### Step 9.1 — Sites page

- Replace the Sites “Coming soon” item with `/dashboard/sites`.
- List, create, rename, archive/delete, site status, primary subdomain, plan usage.
- Organization-scoped queries and cache clearing on switch.

### Step 9.2 — Site detail

- Site overview: subdomain, status, current deployment, last deploy time, quick actions
  (deploy, publish, rollback).
- Upload/build/deploy entry points; permission-aware controls; real empty states.

### Step 9.3 — Domains page

- Custom domains list, add/verify/remove, DNS instructions, certificate/status, plan limit.
- No “verified” badge until the backend confirms it.

### Step 9.4 — Deploys page

- Deployment history across sites (filter by site/status), detail, logs (sanitized), rollback.
- Real timestamps and outcomes only.

### Step 9.5 — Overview and audit viewer

- Overview shows real counts only when the API returns them (sites, active deployments,
  domains); otherwise a clearly marked empty state.
- Owner/admin audit-log viewer with pagination and safe metadata rendering.
- No invented metrics, charts or success messages.

### Step 9.6 — Navigation, e2e and docs

- Enable all built links; keep unbuilt sections inert.
- Add Playwright coverage for sites/domains/deploys and permission differences.
- Update `README`, `ARCHITECTURE`, `PROGRESS`, `REPORT`, this roadmap.

---

## Phase 10 — Security and operations hardening

### Step 10.1 — Abuse and rate limits

- Per-user/per-organization limits for site creation, uploads, builds, deploys, invitations
  and domain verification.
- Server-side enforcement; no CAPTCHA bypass, no disabling rate limits to make tests pass.
- Tests for throttling and clean recovery.

### Step 10.2 — Browser and edge security headers

- CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, frame-ancestors and permissions
  policy in the dashboard and served sites.
- No `unsafe-inline` where avoidable; document required exceptions.
- External security review of the Worker/R2 serving path.

### Step 10.3 — Observability

- Structured server logs with request ids; no tokens, emails, site contents or customer
  documents.
- Metrics/alerts for build failures, deploy failures, KV/DB drift, certificate expiry,
  auth abuse and queue backlog.
- Dashboards and on-call runbooks.

### Step 10.4 — Backup, restore and retention

- Hosted Postgres backups/PITR, R2 versioning/lifecycle, KV rebuild from Postgres.
- Restore drill with a documented RPO/RTO; audit retention policy.
- Account deletion path and orphaned personal-organization cleanup.

### Step 10.5 — Platform administration

- Service-role-only admin tools for suspensions, quota overrides, plan grants and abuse
  handling, with audit.
- No `platform_admins` query from the browser; no impersonation without an explicit,
  audited design.

### Step 10.6 — Performance and accessibility

- Route-level code splitting; bundle budget; Core Web Vitals targets.
- Keyboard/screen-reader checks at 360px and desktop; reduced motion.
- Load test for Worker routing and dashboard queries.

### Step 10.7 — Final security review

- Threat model: tenant isolation, SSRF, ZIP bombs, path traversal, token leakage, XSS in
  served content, build escape, DNS/certificate takeover.
- Verify every finding is fixed or explicitly accepted with an owner.

---

## Phase 11 — Billing and plans

**DECISION/GATE:** payment provider and pricing. The product targets Bangladesh and global
customers; Stripe, bKash and Nagad are named possibilities but no provider is chosen. Do not
add payment code before this decision.

### Step 11.1 — Billing ADR

- Provider(s), currencies, tax handling, refunds, invoices, payout entity.
- Subscription lifecycle: trial, active, past due, cancelled, grace period, expiry.
- Mapping to existing `free`/`starter`/`pro`/`business` plans and limits.
- Webhook authenticity, idempotency and replay protection.

### Step 11.2 — Billing schema

- `subscriptions`, `billing_customers`, `billing_events` (idempotent webhook log), optional
  `invoices`.
- Service-role only writes; owners/admins read their organization's billing state.
- Plan changes update `organizations.plan_id`/dates through a trusted RPC with audit
  `plan.changed`; never from the browser directly.

### Step 11.3 — Checkout, portal and webhooks

- Server-created checkout/portal sessions; no secret keys in the browser.
- Webhook Edge Function verifies signatures, stores the raw event id for idempotency, and
  applies state changes transactionally.
- Handle failed payments, cancellation, grace periods and downgrade to `free`.

### Step 11.4 — Entitlements and plan-change UX

- Enforce limits already implemented; explain over-limit behaviour (read-only vs. blocked
  actions) consistently.
- Upgrade/downgrade UI, proration/expiry copy, invoice/receipt access.
- Audit every plan change with actor and `{from, to}`; never store payment details.

### Step 11.5 — Billing tests and compliance

- Mock provider tests for success, failure, duplicate webhook, out-of-order events and
  signature failures; no real charges in CI.
- Tax/receipt/refund policy, terms and privacy review before charging customers.

---

## Phase 12 — Production launch and operations

### Step 12.1 — Hosted Supabase

- Create/link the production project only with approval; apply all migrations via a reviewed
  `db push`; regenerate and verify types.
- Configure Auth Site URL, redirect allow-list, email templates and rate limits; enable
  email confirmation; verify password reset.
- Enable backups/PITR; run `verify:rls`/`verify:tenancy` against a staging project (never
  production data).

### Step 12.2 — Production Cloudflare

- Production zone, wildcard DNS, Router Worker, routes, R2 and KV; scoped tokens and secret
  rotation.
- Custom-domain/TLS strategy live; certificate monitoring.
- Smoke tests from multiple regions; rollback plan for DNS/Worker/R2.

### Step 12.3 — Dashboard hosting

- Deploy the SPA to the chosen host (Cloudflare Pages or equivalent); production
  `VITE_*` values; SPA fallback; security headers; cache policy.
- No source maps or secrets exposed publicly; error reporting without PII.

### Step 12.4 — Release engineering

- Protected branches, required CI, deploy approvals, versioned releases and changelog.
- Canary/staged rollout, health checks, automatic rollback on failed smoke tests.
- Separate staging and production credentials; least privilege.

### Step 12.5 — Monitoring, support and incident response

- Uptime/error/latency alerts, on-call rotation, status page, incident runbooks.
- Support workflow for abuse, takedown, billing and data requests.
- Regular restore, certificate and token-rotation drills.

### Step 12.6 — Legal, privacy and launch checklist

- Terms, privacy policy, DPA, cookie/analytics policy, data retention and deletion.
- Security review sign-off, penetration test (or documented equivalent), backup restore
  evidence.
- Beta cohort, feedback loop, launch metrics and rollback criteria.

---

## 6. Immediate execution plan (next six steps)

These are the next concrete units after this roadmap is approved:

1. **Step 3.2a — Router Worker source + tests (no real resources) — DONE.**
   `workers/router/`, Wrangler devDependency, dry-run and 15 unit tests shipped without
   creating anything in Cloudflare.
2. **Step 3.2b — Staging DNS + Worker route (GATE).**
   Apply the wildcard/`app`/`api`/`www` plan in the approved staging zone, deploy the route,
   verify externally, document rollback.
3. **Step 3.3 — Worker release pipeline.**
   PR dry-run, protected deploy, health check, version capture, rollback.
4. **Step 4.1 — Sites/subdomains schema, RLS and plan limits — DONE.**
   Migration, generated types, 133 tenancy checks, site/subdomain audit actions.
5. **Step 4.2 — Site/subdomain API and Sites page — DONE.**
   Create/list/detail, reserve/release, reserved-name and plan-limit UX, e2e.
6. **Step 4.3 — KV provisioning and Router lookup.**
   Server-side sync, idempotent KV contract, staging end-to-end test (gated on KV).

After these six, stop and review before uploads/builds (Phase 5–6).

---

## 7. Decisions needed from the product owner

| Decision                                        | Why it blocks work                            | Recommended default                                                                           |
| ----------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Cloudflare account/zone and staging root domain | 3.2 creates real DNS/Worker resources         | Use a staging subdomain/zone first; production later                                          |
| Worker config location                          | Affects repository layout and deploy commands | Root `wrangler.toml` for the account, Worker source under `workers/router/`                   |
| Queue backend                                   | Build/deploy orchestration                    | Start with Postgres-backed jobs (pg-boss style) unless Cloudflare Queues are already required |
| Build isolation                                 | Security blast radius and cost                | Container-per-build with no control-plane credentials and restricted egress                   |
| Custom-domain TLS                               | Certificate automation and pricing            | Cloudflare for SaaS/custom hostnames if available; otherwise documented manual certificates   |
| Payment provider(s)                             | Phase 11 architecture and compliance          | Decide before any billing code; support one provider first                                    |
| Pricing and limit values                        | Real plan enforcement                         | Keep current placeholder values until pricing is approved                                     |
| Dashboard hosting                               | Phase 12 release                              | Cloudflare Pages or equivalent static host                                                    |
| Data retention and deletion                     | Backups, audit logs, account deletion         | Define retention per table and a user-initiated deletion path                                 |

---

## 8. Risks and mitigations

| Risk                             | Impact   | Mitigation                                                                               |
| -------------------------------- | -------- | ---------------------------------------------------------------------------------------- |
| Cross-tenant data leak           | Critical | RLS + verification scripts on every new table; no service role in browser; code review   |
| Malicious upload/build escapes   | Critical | Isolated builder, no control-plane credentials, resource/time/network limits, validation |
| Path traversal/ZIP bomb          | High     | Entry allow-list, path normalization, size/entry limits, quarantine                      |
| Wildcard DNS misconfiguration    | High     | Staging first, explicit records, health checks, rollback runbook                         |
| Per-subdomain DNS calls at scale | High     | One wildcard route; database + KV only; verify no DNS call in provisioning path          |
| Nested subdomain SSL failure     | Medium   | Reject nested hostnames in validation; document one-level limit                          |
| Plan-limit race                  | Medium   | Transactional/locked check; database-level tests                                         |
| Secret leakage                   | Critical | Server-only secrets, import boundary, redaction, log review, no secrets in CI            |
| KV/DB drift                      | Medium   | Idempotent sync, reconciliation job, rebuild from Postgres                               |
| Payment webhook replay           | High     | Signature verification + idempotent event ids + audit                                    |
| Silent fake data                 | Medium   | No counts/status without API evidence; explicit empty states                             |

---

## 9. What “done” looks like

The product is feature-complete when a customer can:

1. Sign up, create an organization and invite team members.
2. Create a site and reserve a one-level subdomain within their plan limits.
3. Upload a static site or connect a repository, build it in isolation and deploy it.
4. See the site served at `<handle>.livocal.app` with no per-subdomain DNS call.
5. Connect a custom domain, verify DNS and serve it with a valid certificate.
6. View deploy history and roll back safely.
7. Upgrade/downgrade a plan and see limits enforced consistently.
8. Trust that another tenant can never read or affect their data, and that audit records are
   complete and safe.

Until each phase is marked **DONE** with evidence, it remains **PLANNED**. This roadmap will be
updated after every completed step with the actual commit, CI run and any changed decision.
