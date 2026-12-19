# Remaining Roadmap Implementation Plan (Step 4.4 → Phase 12)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the Subdomain (`livocal.tech`) roadmap from Step 4.4 through production launch, starting with the approval-free Step 4.4 local work (concurrency proof + KV/DB reconciliation check).

**Architecture:** Keep Supabase Postgres (RLS + security-definer functions/triggers) as the control plane and source of truth, Cloudflare Workers + KV + R2 as the serving plane, and server-only code in `supabase/functions/` / `scripts/` (never imported by `src/`). Each phase below is an independent subsystem; per the writing-plans scope check, each later phase gets its own task-level plan immediately before it starts because Phases 5–12 depend on decisions and approvals not yet made.

**Tech Stack:** React 19, Vite 8, TypeScript 5.9, Tailwind 4, React Router 8, TanStack Query 5, React Hook Form 7, Zod 4, Lucide, pnpm 12.27.0, Node 24.15.0, ESLint 10, Prettier 3, Vitest 5, Playwright 1.66, Supabase local CLI 3.6.0, Wrangler 4.173.1.

**Spec:** [docs/ROADMAP.md](../../ROADMAP.md), [docs/ARCHITECTURE.md](../../ARCHITECTURE.md), [docs/RUNBOOKS.md](../../RUNBOOKS.md), [AGENTS.md](../../../AGENTS.md).

## Global Constraints

- No new dependencies without explicit approval; use platform built-ins (`fetch`, Web Streams, `DecompressionStream`, Node built-ins) where possible.
- Node `24.15.0`, pnpm `12.27.0`; do not change pins without approval.
- No payment/Stripe/bKash/Nagad code until Phase 11 and an explicit provider/pricing decision.
- Cloudflare credentials are server-side only: never `VITE_`, never read by `src/`, never committed, never printed; `.env.example` keeps empty placeholders; local values only in git-ignored `.env.local`.
- Tests and CI must never make real Cloudflare/Supabase-hosted API calls; mock `fetch`. Production databases are never accessed or modified. Reads (dry run/check) and writes (apply) against hosted targets — including non-production Supabase projects and Cloudflare accounts/KV namespaces — require explicit human approval of the exact target; production Cloudflare resources require explicit human approval.
- Never weaken RLS, authorization, consent, audit controls or plan limits to make tests pass.
- Every repo step ends with: `pnpm check`, `pnpm test:e2e`, `pnpm verify:rls`, `pnpm verify:tenancy` (local stack running), docs update, `git commit`, `git push origin main`, green CI run recorded.
- Database changes: new additive migration + `pnpm supabase:types`; never edit an existing migration.
- `src/` must never import `supabase/functions/**` (ESLint + `tests/unit/cloudflare/import-boundary.test.ts`).
- No fake data, charts, counters or success messages; unbuilt navigation stays disabled/"Coming soon".
- Never run Prettier on `wrangler.toml`; never force-push or rewrite `main`.
- No `service_role` in browser, Edge Functions, tests or CI; only the operator-only rebuild/check CLIs read `SUPABASE_SERVICE_ROLE_KEY` from the server-side git-ignored env.

## Review Focus

- Concurrent inserts in two different organizations must both succeed, while two concurrent over-limit inserts in the same organization must produce exactly one success and one plan-limit rejection.
- KV drift check must treat a missing desired key, a value mismatch and an orphan `site:` key as drift and exit non-zero; keys outside `site:` must be ignored without being read or deleted.
- `getKvValue` must distinguish 404 (key missing → `null`) from empty value, transport timeout and API errors (which must throw, never report clean).
- New operator CLI must print only mode/counts/key names and static errors — never KV values, service-role keys, API tokens or raw upstream bodies.
- A read-only drift check must never write KV or mutate Postgres; full staging serving e2e remains blocked until approvals and Phase 5 R2 serving exist.

---

## 1. Program plan (remaining work, dependency order)

Estimates assume one experienced developer with AI assistance and decisions/approvals available promptly. Calendar time is dominated by approval waits and external onboarding (see [README status](../../../README.md)).

| Order | Work package                                                                    | Key deliverables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Depends on                                        | Approval / decision gate                                                                                                                                                            | Est.                         |
| ----- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 0     | **Step 4.4A — Local concurrency proof + reconciliation check** (detailed below) | Concurrency checks in `verify-tenancy-rls.mjs`; `CloudflareClient.getKvValue`; shared operator snapshot loader; `checkSiteRoutes` planner; `pnpm check:kv` read-only CLI + runbook; docs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Nothing new                                       | None (local Supabase + mocked unit tests; live/hosted reads need approval)                                                                                                          | 1–1.5 d                      |
| 1     | **Step 3.3 live drill + Step 4.4B — staging control-plane integration**         | GitHub Environments configured; staging KV namespace + optional staging route; first approved Worker release/rollback; hosted Supabase staging project; `db push`; deploy `sync-site-route` + secrets; dashboard calls sync after site/subdomain mutations with idempotent retry on 502/503                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Step 4.4A; hosting approvals                      | Hosted Supabase project; staging Cloudflare KV/DNS/route; GitHub Environment secrets/reviewers                                                                                      | 1–2 d + approval wait        |
| 2     | **Phase 5 — Content ingestion and R2 storage**                                  | 5.1 R2 bucket decision/gate + `site_assets`/`uploads` migration, RLS, storage quota/audit; 5.2 server upload Edge Function (auth+RBAC, ZIP/static allowlist, path traversal rejection, size/count limits, `storage_mb`, quarantine, idempotency) with malicious ZIP tests; 5.3 manifest/checksum extraction + validation (`index.html` required, no symlinks/`..`/SSE/executables, versioned `org/<org>/site/<site>/<version>/` prefix); 5.4 quota reconciliation/lifecycle/abuse + `asset.uploaded`/`asset.deleted` audits; Worker R2 binding serves validated artefacts (completes create→publish→serve→disable e2e with 4.4B)                                                                                                                  | 4.4A; staging approvals for bucket/Worker binding | R2 bucket name, jurisdiction, lifecycle, private/public model; dependency approval only if built-ins are insufficient for ZIP parsing; two-bucket or prefix staging/prod separation | 4–6 d                        |
| 3     | **Step 4.4C — full staging serving e2e**                                        | Controlled staging flow: create org/site/subdomain → publish fixture → request hostname → correct content; tenant switch shows no leakage; orphan KV/DB reconciliation run; limits concurrency proof retained                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 4.4B + Phase 5 serving                            | Staging Supabase/Cloudflare already approved                                                                                                                                        | 1–2 d                        |
| 4     | **Phase 6 — Build plane (GitHub-driven deploys)**                               | 6.1 ADR: queue backend + build isolation (recommended default: Postgres-backed job queue + container-per-build with no control-plane credentials, restricted egress, CPU/mem/time limits); 6.2 `build_jobs` schema/RLS/state machine + idempotency + audit; 6.3 GitHub App connection (installation id server-only, webhook signature/replay protection, connect/disconnect UI); 6.4 isolated builder image + fixed timeouts + sanitized logs + fixture repo tests (success/fail/timeout/malicious postinstall/huge output/traversal); 6.5 artefact publishing to R2 with manifest/checksum/quota validation and explicit publish                                                                                                                 | Phase 5; ADR approval                             | **Decision** queue backend + isolation; GitHub App creation; container/runner hosting; new dependencies only with approval                                                          | 5–8 d                        |
| 5     | **Phase 7 — Deployments, publish and rollback**                                 | 7.1 `deployments` schema/RLS/single-active pointer/history; 7.2 idempotent queue jobs, retries/backoff/DLQ, atomic publish (validate → pointer → KV sync → audit → cache invalidation, rollback on failure); 7.3 rollback to previous successful deployment + retention + drift tests; 7.4 deploy history UI + upload→deploy→serve→rollback e2e                                                                                                                                                                                                                                                                                                                                                                                                   | Phase 6 (+ Phase 5 serving)                       | No new external resource                                                                                                                                                            | 3–5 d                        |
| 6     | **Phase 8 — Custom domains**                                                    | 8.1 `custom_domains` schema/RLS/plan limit (`custom_domains`, free = 0)/verification state; 8.2 TXT/CNAME verification job with rate limits/retries/audit; 8.3 TLS/routing decision + Router Worker hostname mapping, certificate status tracking, fail-closed + security headers; 8.4 add/verify/remove UI + controlled test-domain e2e                                                                                                                                                                                                                                                                                                                                                                                                          | Phase 7; TLS decision                             | **Decision/Gate:** Cloudflare for SaaS/custom hostnames vs customer certificates; controlled test domain                                                                            | 3–5 d                        |
| 7     | **Phase 9 — Dashboard completion**                                              | 9.1 Sites rename/archive/delete/status/primary subdomain/plan usage; 9.2 Site detail deployment state + upload/build/deploy/publish/rollback actions; 9.3 Domains page; 9.4 Deploys page with sanitized logs/rollback; 9.5 overview real counts + owner/admin audit viewer; 9.6 enable built links, e2e permission coverage, docs                                                                                                                                                                                                                                                                                                                                                                                                                 | Phases 4–8                                        | None                                                                                                                                                                                | 3–5 d                        |
| 8     | **Phase 10 — Security and operations hardening**                                | 10.1 server-side rate/abuse limits with throttling/recovery tests; 10.2 CSP/HSTS/nosniff/Referrer-Policy/frame-ancestors/permissions policy for dashboard + served sites, external review of Worker/R2 path; 10.3 structured logs/request ids (no PII/tokens), metrics/alerts for build/deploy/KV drift/cert expiry/auth abuse/queue backlog, on-call runbooks; 10.4 hosted backups/PITR, R2 versioning/lifecycle, KV rebuild, restore drill, account deletion/orphan cleanup; 10.5 service-role-only audited admin tools; 10.6 route code splitting/bundle budget/CWV/keyboard+SR load tests; 10.7 threat model + final security sign-off                                                                                                        | Phases 5–9                                        | **Gate** for production monitoring/backups; production resources only with approval                                                                                                 | 4–7 d                        |
| 9     | **Phase 11 — Billing and plans**                                                | 11.1 ADR (provider(s), currencies, tax, refunds, invoices, lifecycle); 11.2 `subscriptions`/`billing_customers`/`billing_events`/optional `invoices` with service-role writes, owner/admin read, audited plan-change RPC; 11.3 server-created checkout/portal + signature-verified idempotent webhook Edge Function with failure/grace/downgrade handling; 11.4 entitlements + upgrade/downgrade UX explaining limits; 11.5 mock-provider tests (success/failure/duplicate/out-of-order/signature) + compliance docs                                                                                                                                                                                                                              | Phase 9                                           | **Decision/Gate:** payment provider(s), pricing, tax/refund policy; no provider code before ADR approval                                                                            | 3–6 d + onboarding lead time |
| 10    | **Phase 12 — Production launch and operations**                                 | 12.1 hosted Supabase production project (`db push` migrations, auth URLs/templates/limits, email confirmation, backups/PITR, staging verification); 12.2 production Cloudflare zone/wildcard DNS/Worker/R2/KV, scoped tokens + rotation, TLS/custom domains, multi-region smoke + rollback; 12.3 dashboard hosting (Cloudflare Pages or equivalent, prod `VITE_*`, SPA fallback, headers, cache); 12.4 branch protection/deploy approvals/versioned releases/canary/rollback/staging-prod credential split; 12.5 uptime/error/latency alerts, on-call, status page, incident/support/abuse/takedown/data-request runbooks, drills; 12.6 terms/privacy/DPA/cookie/retention, security review/pentest, beta cohort/launch metrics/rollback criteria | Phases 10–11                                      | **Gate** for every production resource, monitoring, legal/privacy sign-off                                                                                                          | 3–5 d + external lead time   |

**Total remaining engineering:** ~29–48 working days. **Calendar:** ~8–12 weeks if approvals/decisions and external onboarding (payment, TLS entitlement, legal) move promptly; MVP serving (Step 4.4 + Phase 5 with hosted staging) can be reached in ~2–3 weeks.

### Decisions / approvals to request now (to avoid blocking later phases)

1. **Hosted Supabase staging project** (region/cost/owner) + permission to run `db push` and deploy `sync-site-route` with server-side secrets.
2. **Staging Cloudflare resources:** separate `SITES` KV namespace, optional `*.staging.livocal.tech` route/DNS, and GitHub Environments `worker-staging` / `worker-production` (reviewers, scoped token secret, account id + smoke URL/root variables).
3. **R2 decision (Phase 5):** bucket name(s), jurisdiction (`auto`/EU/US), lifecycle rules, private-only access; confirm no new ZIP dependency unless built-ins are insufficient.
4. **Build plane ADR (Phase 6):** queue backend + isolation model and where builders run.
5. **Custom domains (Phase 8):** Cloudflare for SaaS vs customer-provided certificates.
6. **Billing (Phase 11):** provider(s), currencies, tax/refund/pricing.
7. **Security reminder:** rotate the Cloudflare API token that was briefly exposed earlier and update `.env.local`/GitHub secrets; never paste tokens in chat.

---

## 2. Detailed plan: Step 4.4A — local concurrency proof and reconciliation check

**Scope:** Local, approval-free portions of Step 4.4. Planning-grade tasks with TDD steps for the next work package.
**Spec:** `docs/ROADMAP.md` Step 4.4; `docs/RUNBOOKS.md` §1; `AGENTS.md` KV sync/rebuild and plan-limit rules.

### Task 1: Prove plan limits hold under concurrent inserts

**Files:**

- Modify: `scripts/verify-tenancy-rls.mjs` (extend section 9, before the audit-failure probe)
- Test: the script itself (`pnpm verify:tenancy`)

**Interfaces:**

- Consumes: existing `userA` authenticated Supabase client, `runId`, `check(name, condition, detail)`, and the database triggers `enforce_site_plan_limit` / `enforce_subdomain_plan_limit` (per-organization `pg_advisory_xact_lock` + `check_plan_limit`).
- Produces: three new PASS checks (133 → 136 tenancy checks).

- [x] **Step 1: Add the three concurrency checks**

```js
const concurrencyOrg = await userA.client
  .from('organizations')
  .insert({ name: 'Concurrency Org', slug: `conc-${runId}` })
  .select('id')
  .single();
const concResults = await Promise.all([
  userA.client
    .from('sites')
    .insert({
      organization_id: concurrencyOrg.data.id,
      name: 'Concurrent Site A',
      slug: `conc-a-${runId}`,
    })
    .select('id')
    .single(),
  userA.client
    .from('sites')
    .insert({
      organization_id: concurrencyOrg.data.id,
      name: 'Concurrent Site B',
      slug: `conc-b-${runId}`,
    })
    .select('id')
    .single(),
]);
const concSuccesses = concResults.filter((result) => result.error === null);
const concLimitErrors = concResults.filter((result) =>
  /Plan limit reached for websites/.test(result.error?.message ?? ''),
);
check(
  'concurrent site inserts cannot exceed the free plan website limit',
  concurrencyOrg.error === null &&
    concSuccesses.length === 1 &&
    concLimitErrors.length === 1 &&
    concSuccesses[0]?.data?.id !== undefined,
  `success=${concSuccesses.length} limit=${concLimitErrors.length}`,
);
```

Then the analogous two concurrent `subdomains` inserts on `concSuccesses[0].data.id` (labels `conc-sub-a-${runId}` / `conc-sub-b-${runId}`, `root_domain: 'sites.example.com'`) expecting exactly one success and one `/Plan limit reached for subdomains/`, plus a second fresh organization where one concurrent site insert per organization both succeed (`'concurrent inserts in different organizations do not block each other'`).

- [x] **Step 2: Run the verification script**

Run: `pnpm verify:tenancy`
Expected: `All tenancy RLS/RBAC checks passed.` with the three new PASS lines and total checks **136**.
If a check fails: do not loosen the check; run `systematic-debugging`. If the DB advisory lock is missing, add a **new** migration (never edit existing migrations), run `pnpm supabase:types`, `pnpm supabase:reset`, then re-run `pnpm verify:tenancy`.

- [x] **Step 3: Commit**

```bash
git add scripts/verify-tenancy-rls.mjs
git commit -m "test(tenancy): prove plan limits under concurrent inserts"
```

### Task 2: Add read-only `getKvValue` to the Cloudflare client

**Files:**

- Modify: `supabase/functions/_shared/cloudflare/client.ts`
- Test: `tests/unit/cloudflare/client.test.ts`

**Interfaces:**

- Produces on `CloudflareClient`:
  `async getKvValue(namespaceId: string, key: string): Promise<string | null>`
  — `GET /accounts/{account_id}/storage/kv/namespaces/{namespace_id}/values/{key}`; HTTP 200 → raw body text (empty string is a valid value); HTTP 404 → `null`; other non-2xx or unreadable error envelope → `CloudflareApiError` with token redacted; timeout/network → `CloudflareRequestError`; empty key/blank namespace id → `TypeError`; value is never logged.
- Consumes: existing `kvValuesPath`, timeout/abort and `redactToken` helpers in `client.ts`.

- [x] **Step 1: Write failing tests**

In `tests/unit/cloudflare/client.test.ts` add tests with mocked `fetch`:

- `getKvValue returns raw value text for an existing key` (asserts GET URL, `Authorization: Bearer <token>` header, returns text and token not in URL)
- `getKvValue returns null for a missing key (HTTP 404)`
- `getKvValue throws CloudflareApiError with the token redacted on API error`
- `getKvValue rejects an empty key and a whitespace namespace id`
- `getKvValue maps timeout and network failures to CloudflareRequestError`

Run: `pnpm exec vitest run tests/unit/cloudflare/client.test.ts`
Expected: FAIL — `client.getKvValue is not a function`.

- [x] **Step 2: Implement `getKvValue` minimally**

Add a raw-response helper in `CloudflareClient` using the existing timeout/abort pattern: on 404 return `null`; on 200 return `await response.text()`; otherwise parse the Cloudflare error envelope when present and throw `CloudflareApiError` with redacted messages; wrap transport failures as `CloudflareRequestError`.

Run: `pnpm exec vitest run tests/unit/cloudflare/client.test.ts`
Expected: PASS (all tests including existing ones).

- [x] **Step 3: Commit**

```bash
git add supabase/functions/_shared/cloudflare/client.ts tests/unit/cloudflare/client.test.ts
git commit -m "feat(cloudflare): add read-only getKvValue client method"
```

### Task 3: Extract the shared operator Postgres snapshot loader

**Files:**

- Create: `supabase/functions/_shared/cloudflare/site-route-snapshot.ts`
- Modify: `scripts/rebuild-site-routes.mjs` (remove duplicated env/pagination/mapping helpers; import the new module)
- Test: `tests/unit/cloudflare/site-route-snapshot.test.ts`

**Interfaces:**

- Create:
  - `readSupabaseOperatorConfig(env: Record<string, string | undefined>): { supabaseUrl: string; serviceRoleKey: string }` — trims trailing slash, requires http(s) URL, rejects whitespace keys and `sb_publishable_*`, error messages name variables only.
  - `loadSiteRouteSnapshot(config: SupabaseOperatorConfig, fetchImpl?: typeof fetch): Promise<{ sites: SiteRouteSyncSite[]; subdomains: SiteRouteSyncSubdomain[] }>` — keyset-paginates `sites` (`id,organization_id,status`) and `subdomains` (`id,site_id,organization_id,hostname,status,updated_at`) by `id.asc`, page size 1000, max 1000 pages, `apikey` + `Authorization: Bearer` headers from config, 10 s timeout, validates every row shape, static errors (no key/body echo).
- Consumes: `SiteRouteSyncSite`, `SiteRouteSyncSubdomain` from `site-route-sync.ts`; uses `fetchImpl` injection for tests.
- The rebuild CLI output/behavior (`pnpm rebuild:kv -- --help`, dry-run plan) must not change.

- [x] **Step 1: Write failing tests**

`tests/unit/cloudflare/site-route-snapshot.test.ts` (node environment, mocked `fetch`):

- rejects missing/invalid `SUPABASE_URL`, missing/whitespace `SUPABASE_SERVICE_ROLE_KEY`, and publishable key `sb_publishable_...` without echoing values
- paginates two pages and returns mapped `sites`/`subdomains`; asserts `apikey`/`Authorization` headers and `id=gt.<lastId>` query on page 2
- rejects non-array bodies, malformed rows and HTTP error status with static messages that never include the service-role key or response body
- maps a fetch network failure to an error containing only the error name

Run: `pnpm exec vitest run tests/unit/cloudflare/site-route-snapshot.test.ts`
Expected: FAIL — module not found.

- [x] **Step 2: Implement and refactor**

Move `requireEnv`, `readSupabaseConfig`, `isRecord`, `isUuidString`, `isNonEmptyString`, `fetchPage`, `fetchAllRows`, `mapSnapshot`, `PAGE_SIZE`, `MAX_PAGES`, `REQUEST_TIMEOUT_MS` logic from `scripts/rebuild-site-routes.mjs` into `site-route-snapshot.ts` with the exported interfaces above; update `rebuild-site-routes.mjs` to call `readSupabaseOperatorConfig` + `loadSiteRouteSnapshot`.

Verification:

- `pnpm exec vitest run tests/unit/cloudflare/site-route-snapshot.test.ts` → PASS
- `node scripts/rebuild-site-routes.mjs --help` → exit 0 and usage text
- `pnpm exec vitest run tests/unit/cloudflare/site-route-rebuild.test.ts` → PASS

- [x] **Step 3: Commit**

```bash
git add supabase/functions/_shared/cloudflare/site-route-snapshot.ts scripts/rebuild-site-routes.mjs tests/unit/cloudflare/site-route-snapshot.test.ts
git commit -m "refactor(cloudflare): share operator site-route snapshot loader"
```

### Task 4: Add the reconciliation/drift check module

**Files:**

- Create: `supabase/functions/_shared/cloudflare/site-route-reconcile.ts`
- Test: `tests/unit/cloudflare/site-route-reconcile.test.ts`

**Interfaces:**

- Create:
  ```ts
  export interface CheckSiteRoutesInput {
    readonly sites: readonly SiteRouteSyncSite[];
    readonly subdomains: readonly SiteRouteSyncSubdomain[];
    readonly existingKeys: readonly string[];
    readonly rootDomain: string;
    readonly readValue: (key: string) => Promise<string | null>;
    readonly prefix?: string;
  }

  export interface SiteRouteDriftReport {
    readonly activeRoutes: number;
    readonly missingKeys: readonly string[];
    readonly mismatchedKeys: readonly string[];
    readonly orphanKeys: readonly string[];
    readonly checkedValues: number;
    readonly drift: boolean;
  }

  export async function checkSiteRoutes(input: CheckSiteRoutesInput): Promise<SiteRouteDriftReport>;
  ```
- Behavior: uses `planSiteRouteRebuild({ sites, subdomains, existingKeys, rootDomain, prefix })`; `missingKeys` = desired `site:` keys absent from `existingKeys`; for desired keys present, `readValue(key)` is called once — `null` counts as missing, any response not exactly equal to the canonical serialized route counts as `mismatchedKeys`; `orphanKeys` = plan deletes; keys outside `site:` are ignored; `drift = missingKeys.length + mismatchedKeys.length + orphanKeys.length > 0`; report contains key names and counts only, never KV values; snapshot integrity errors propagate as `SiteRouteIntegrityError`.

- [x] **Step 1: Write failing tests**

`tests/unit/cloudflare/site-route-reconcile.test.ts` (node, no network) covering:

- clean snapshot: all desired keys match, `drift === false`, `checkedValues === activeRoutes`, `readValue` called only for desired keys
- missing desired key → `missingKeys` and `drift === true`, `readValue` not called for it
- value mismatch → `mismatchedKeys`, `drift === true`, returned report does not contain the KV value
- orphan `site:` keys reported sorted; a non-`site:` key is ignored (not read, not reported)
- `readValue` resolving `null` marks the key missing; `readValue` throwing propagates
- duplicate site id / missing site / hostname outside root reject with `SiteRouteIntegrityError`

Run: `pnpm exec vitest run tests/unit/cloudflare/site-route-reconcile.test.ts`
Expected: FAIL — module not found.

- [x] **Step 2: Implement `checkSiteRoutes`**

Reuse `planSiteRouteRebuild`; do not duplicate validation. Run the test file → PASS.

- [x] **Step 3: Commit**

```bash
git add supabase/functions/_shared/cloudflare/site-route-reconcile.ts tests/unit/cloudflare/site-route-reconcile.test.ts
git commit -m "feat(cloudflare): add read-only site route reconciliation check"
```

### Task 5: Add read-only `pnpm check:kv` CLI and runbook procedure

**Files:**

- Create: `scripts/check-site-routes.mjs`
- Modify: `package.json` (add `"check:kv": "node --env-file-if-exists=.env.local scripts/check-site-routes.mjs"`)
- Modify: `docs/RUNBOOKS.md` §1 (add "Drift / orphan check" subsection)

- [x] **Step 1: Implement the CLI**

- Accepts only `--help`/`-h`; unknown arguments throw a static error.
- Loads `loadServerEnv(process.env)`, `readSupabaseOperatorConfig(process.env)`, creates `CloudflareClient`, calls `loadSiteRouteSnapshot`, lists existing `site:` keys with `client.listKvKeys(namespaceId, { prefix: SITE_ROUTE_KEY_PREFIX })`, runs `checkSiteRoutes` with `readValue: (key) => client.getKvValue(namespaceId, key)`.
- Prints only:

```text
Mode: check
Active routes: <N>
Missing KV routes (orphan DB rows): <M>
Mismatched KV values: <X>
Orphan KV keys: <K>
  missing <key> / mismatch <key> / orphan <key>   (key names only)
```

- Exit code `0` when `drift === false` (`No route drift detected.`), `1` when drift exists (`Drift detected: run pnpm rebuild:kv for a dry-run plan, then an approved pnpm rebuild:kv:apply.`); catch block prints `check-site-routes failed: <static message>` and sets exit code 1.
- Performs **no writes** and never prints values, tokens, service-role key or response bodies.

- [x] **Step 2: Update runbook**

In `docs/RUNBOOKS.md` §1 add a "Drift / orphan check" subsection documenting: read-only nature (lists `site:` keys + reads active route values), required server-side env, `pnpm check:kv` command, what missing/mismatch/orphan mean (missing = DB route without KV entry / orphan DB row; mismatch = stale KV value; orphan = KV key for disabled/reserved/deleted/absent row), exit codes, hosted target reads require explicit approval, and that remediation is the existing dry-run → approved `pnpm rebuild:kv:apply` flow.

- [x] **Step 3: Verify locally without network**

Run: `node scripts/check-site-routes.mjs --help` → exit 0, usage text; `pnpm run format:check` → pass. Do **not** run the live check against hosted/real KV without approval; unit coverage is mocked.

- [x] **Step 4: Commit**

```bash
git add scripts/check-site-routes.mjs package.json docs/RUNBOOKS.md
git commit -m "feat(ops): add read-only kv route drift check cli"
```

### Task 6: Docs, full verification, push and CI

**Files:**

- Modify: `README.md` (scripts table: `check:kv`; Cloudflare section: reconciliation check + link to runbook)
- Modify: `AGENTS.md` (KV sync/rebuild rules: `pnpm check:kv` is read-only; no writes; same approval rule for hosted reads)
- Modify: `docs/ARCHITECTURE.md` (Step 4.3/4.4: reconciliation check + concurrency proof noted; scripts map)
- Modify: `docs/PROGRESS.md` (new "Step 4.4 — serving integration and limit audit (partial: local proof + reconciliation done; staging e2e pending)" section, test counts)
- Modify: `docs/REPORT.md` (verification snapshot counts, repo map, Step 4.4 section, known issues: staging e2e still gated; concurrency/reconciliation complete)
- Modify: `docs/ROADMAP.md` (Step 4.4 checkboxes/acceptance: concurrent limits ✓, reconciliation documented/runnable ✓, staging create→publish→serve→disable still pending approval + Phase 5 R2; overview table row)
- Modify: `docs/superpowers/plans/2026-12-20-remaining-roadmap.md` (mark Task 1–5 checkboxes as executed if kept)

- [x] **Step 1: Format modified files (never `wrangler.toml`)**

Run: `pnpm exec prettier --write README.md AGENTS.md docs/ARCHITECTURE.md docs/PROGRESS.md docs/REPORT.md docs/ROADMAP.md docs/RUNBOOKS.md docs/superpowers/plans/2026-12-20-remaining-roadmap.md package.json scripts/check-site-routes.mjs scripts/rebuild-site-routes.mjs supabase/functions/_shared/cloudflare/client.ts supabase/functions/_shared/cloudflare/site-route-snapshot.ts supabase/functions/_shared/cloudflare/site-route-reconcile.ts tests/unit/cloudflare/client.test.ts tests/unit/cloudflare/site-route-snapshot.test.ts tests/unit/cloudflare/site-route-reconcile.test.ts`

- [x] **Step 2: Run the full local verification suite**

Run (local Supabase running via `pnpm supabase:start`):

- `pnpm check` → typecheck, lint (`--max-warnings 0`), format check, Vitest all pass (expected new counts: 36 files / ~420 tests), build succeeds
- `pnpm test:e2e` → 27 passed
- `pnpm verify:rls` → 13/13 passed
- `pnpm verify:tenancy` → all passed, including 3 new concurrency checks (136 total)
- `node scripts/check-site-routes.mjs --help` → exit 0
- `pnpm worker:dry-run` → exit 0 (Worker unchanged)

- [x] **Step 3: Commit and push**

```bash
git add -A
git commit -m "feat(ops): prove concurrent plan limits and add kv reconciliation check"
git push origin main
```

- [x] **Step 4: Verify CI and record evidence**

Watch the `ci` workflow run to success (record run id + commit SHA; if a transient runner port conflict occurs, rerun failed job once and note it). Add a docs follow-up commit recording SHA/run id in `docs/REPORT.md` if needed and watch its CI run. Verified: CI run `50550227736` succeeded on `d492534`; recorded in `docs/REPORT.md`.

**Step 4.4A acceptance mapping**

- [x] Plan limits cannot be bypassed by concurrent inserts — Task 1 checks in `verify-tenancy-rls.mjs`.
- [x] Orphan KV entries and orphan DB rows have a runnable read-only check — `pnpm check:kv` + runbook.
- [x] Reconciliation documented — `docs/RUNBOOKS.md` §1.
- [ ] Full create → publish → serve → disable staging flow — **NOT RUN**, blocked on Step 4.4B approvals and Phase 5 R2 serving.
- [x] No production resource touched — all tests mocked/local; live checks not run without approval.

---

## 3. Blocked: Step 4.4B/4.4C staging checklist (do after approvals)

1. **Approve + configure GitHub Environments** `worker-staging`/`worker-production` (reviewers, scoped `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `WORKER_SMOKE_URL`, `WORKER_SMOKE_ROOT_DOMAIN`); create staging KV namespace and add `[[env.staging.kv_namespaces]]` with its own id; optional `*.staging.livocal.tech` route/DNS; run the first approved staging release and a rollback drill; record version ids.
2. **Hosted Supabase staging project** (approval): link/push migrations (`supabase db push`), configure Auth Site URL/redirect allow-list/email templates, regenerate types, run `verify:rls`/`verify:tenancy` against staging (never production data).
3. **Deploy `sync-site-route`** to staging with server-side secrets (`CLOUDFLARE_*`, `DASHBOARD_URL`), verify 401/403/404/200 contract; wire dashboard mutation→sync invocation in `src/features/sites/api.ts` with idempotent retry on `502`/`503` (no service_role; RLS + `is_org_admin`); test failure/retry paths.
4. **After Phase 5 R2 serving:** full staging e2e — create org/site/subdomain → publish fixture → request hostname → correct content; switch tenant → no leakage; run `pnpm rebuild:kv` dry-run + `pnpm check:kv` against staging and document reconciliation evidence.
