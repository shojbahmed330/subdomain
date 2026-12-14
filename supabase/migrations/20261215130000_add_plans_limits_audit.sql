-- Phase 2, Step 2.4 — Plans, plan limits, organization plan columns and audit logs.
--
-- Scope
--   * plans / plan_limits: public reference data (read-only for anon and
--     authenticated; seeded with placeholder tiers that are configurable via
--     the tables, never hardcoded in application code).
--   * organizations: gains plan_id (default 'free'), plan_started_at and
--     plan_expires_at. Plan columns can only be changed by service_role /
--     trusted SQL (a trigger blocks authenticated users from changing them).
--   * audit_logs: immutable audit trail written by security-definer triggers
--     through public.record_audit_log(...). Readable only by organization
--     owners/admins (RLS). Never stores tokens, emails or secrets in metadata.
--   * check_plan_limit / get_plan_limit: server-side plan limit foundation for
--     future subdomain/website/deployment tables. Limits are NOT enforced yet
--     because those tables do not exist.
--
-- The three earlier migrations are not modified. All statements are idempotent.

-- ===========================================================================
-- Tables: plans, plan_limits
-- ===========================================================================

create table if not exists public.plans (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  description text,
  price_monthly_cents integer not null default 0 check (price_monthly_cents >= 0),
  price_yearly_cents integer not null default 0 check (price_yearly_cents >= 0),
  currency text not null default 'USD',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.plans is
  'Subscription plan catalogue (read-only reference data for anon/authenticated; only service_role can modify). Prices and limits are placeholders, configurable here.';
comment on column public.plans.id is 'Human-readable plan slug primary key (free, starter, pro, business).';
comment on column public.plans.name is 'Display name of the plan.';
comment on column public.plans.description is 'Short marketing description of the plan.';
comment on column public.plans.price_monthly_cents is 'Monthly price in cents of currency (0 for free).';
comment on column public.plans.price_yearly_cents is 'Yearly price in cents of currency (0 for free).';
comment on column public.plans.currency is 'ISO currency code for the price columns.';
comment on column public.plans.is_active is 'False hides the plan from future pricing/upgrade UI.';
comment on column public.plans.sort_order is 'Display order of plans (ascending).';
comment on column public.plans.created_at is 'Row creation timestamp (UTC).';
comment on column public.plans.updated_at is 'Last update timestamp (UTC), maintained by trigger.';

create table if not exists public.plan_limits (
  plan_id text not null references public.plans (id) on delete cascade,
  limit_key text not null,
  limit_value integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, limit_key)
);

comment on table public.plan_limits is
  'Per-plan limit values keyed by plan_id + limit_key (subdomains, websites, storage_mb, deployments_per_month, custom_domains). -1 means unlimited.';
comment on column public.plan_limits.plan_id is 'Plan the limit belongs to; cascades on plan deletion.';
comment on column public.plan_limits.limit_key is
  'Limit identifier (convention: lowercase snake_case, e.g. subdomains, websites, storage_mb, deployments_per_month, custom_domains).';
comment on column public.plan_limits.limit_value is 'Limit value; -1 means unlimited.';
comment on column public.plan_limits.created_at is 'Row creation timestamp (UTC).';
comment on column public.plan_limits.updated_at is 'Last update timestamp (UTC), maintained by trigger.';

drop trigger if exists plans_set_updated_at on public.plans;
create trigger plans_set_updated_at
  before update on public.plans
  for each row
  execute function public.set_updated_at();

drop trigger if exists plan_limits_set_updated_at on public.plan_limits;
create trigger plan_limits_set_updated_at
  before update on public.plan_limits
  for each row
  execute function public.set_updated_at();

-- Seed data (idempotent). Values are placeholders and can be changed in the
-- plans / plan_limits tables without code changes.
insert into public.plans (
  id,
  name,
  description,
  price_monthly_cents,
  price_yearly_cents,
  currency,
  is_active,
  sort_order
)
values
  ('free', 'Free', 'Personal workspace with basic limits.', 0, 0, 'USD', true, 1),
  ('starter', 'Starter', 'For small projects that need a custom domain.', 900, 9000, 'USD', true, 2),
  ('pro', 'Pro', 'For growing portfolios and agencies.', 2900, 29000, 'USD', true, 3),
  ('business', 'Business', 'Unlimited subdomains, websites and deployments.', 9900, 99000, 'USD', true, 4)
on conflict (id) do nothing;

insert into public.plan_limits (plan_id, limit_key, limit_value)
values
  ('free', 'subdomains', 1),
  ('free', 'websites', 1),
  ('free', 'storage_mb', 100),
  ('free', 'deployments_per_month', 5),
  ('free', 'custom_domains', 0),
  ('starter', 'subdomains', 3),
  ('starter', 'websites', 3),
  ('starter', 'storage_mb', 1000),
  ('starter', 'deployments_per_month', 30),
  ('starter', 'custom_domains', 1),
  ('pro', 'subdomains', 10),
  ('pro', 'websites', 10),
  ('pro', 'storage_mb', 5000),
  ('pro', 'deployments_per_month', 200),
  ('pro', 'custom_domains', 5),
  ('business', 'subdomains', -1),
  ('business', 'websites', -1),
  ('business', 'storage_mb', 50000),
  ('business', 'deployments_per_month', -1),
  ('business', 'custom_domains', -1)
on conflict (plan_id, limit_key) do nothing;

-- ===========================================================================
-- Grants and RLS: plans, plan_limits (public read-only reference data)
-- ===========================================================================

revoke all on table public.plans from anon, authenticated;
grant select on table public.plans to anon, authenticated;

revoke all on table public.plan_limits from anon, authenticated;
grant select on table public.plan_limits to anon, authenticated;

alter table public.plans enable row level security;
drop policy if exists plans_select_all on public.plans;
create policy plans_select_all
  on public.plans
  for select
  to anon, authenticated
  using (true);

alter table public.plan_limits enable row level security;
drop policy if exists plan_limits_select_all on public.plan_limits;
create policy plan_limits_select_all
  on public.plan_limits
  for select
  to anon, authenticated
  using (true);

-- ===========================================================================
-- Organizations: plan columns + protection trigger
-- ===========================================================================

alter table public.organizations
  add column if not exists plan_id text not null default 'free' references public.plans (id),
  add column if not exists plan_started_at timestamptz not null default now(),
  add column if not exists plan_expires_at timestamptz;

-- Existing organizations are backfilled to 'free' by the NOT NULL DEFAULT.
update public.organizations
   set plan_id = 'free'
 where plan_id is null;

comment on column public.organizations.plan_id is
  'Current plan of the organization (FK to plans.id, default free). Only the billing system/service_role may change it.';
comment on column public.organizations.plan_started_at is
  'When the current plan started; set by the billing system.';
comment on column public.organizations.plan_expires_at is
  'Plan expiry timestamp; NULL means no expiry. Managed by the billing system.';

-- Only service_role / trusted SQL may set or change plan columns. Authenticated
-- users may update other organization fields (name) through RLS as before.
create or replace function public.protect_organization_plan_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_role text := coalesce(current_setting('role', true), 'none');
  v_trusted boolean;
begin
  -- PostgREST switches the role for anon/authenticated/service_role requests.
  -- Raw SQL sessions (psql/migrations) run with role 'none' as postgres.
  v_trusted :=
    v_role in ('none', 'postgres', 'supabase_admin', 'service_role')
    or coalesce(auth.role(), '') = 'service_role';

  if tg_op = 'INSERT' then
    if not v_trusted and (new.plan_id is distinct from 'free' or new.plan_expires_at is not null) then
      raise exception 'Only the billing system can assign a paid plan'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_trusted
       and (
         new.plan_id is distinct from old.plan_id
         or new.plan_started_at is distinct from old.plan_started_at
         or new.plan_expires_at is distinct from old.plan_expires_at
       ) then
      raise exception 'Only the billing system can change organization plan fields'
        using errcode = '42501';
    end if;
    return new;
  end if;

  return new;
end;
$$;

comment on function public.protect_organization_plan_columns() is
  'Blocks plan_id / plan_started_at / plan_expires_at changes unless the caller is service_role or trusted SQL.';

revoke all on function public.protect_organization_plan_columns() from public;
revoke all on function public.protect_organization_plan_columns() from anon, authenticated;

drop trigger if exists organizations_protect_plan on public.organizations;
create trigger organizations_protect_plan
  before insert or update on public.organizations
  for each row
  execute function public.protect_organization_plan_columns();

-- ===========================================================================
-- Audit logs table, grants and RLS
-- ===========================================================================

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

comment on table public.audit_logs is
  'Immutable audit trail per organization. Written only by security-definer triggers/RPCs; readable by organization owners and admins. Never contains tokens, emails or secrets.';
comment on column public.audit_logs.id is 'Primary key of the audit entry.';
comment on column public.audit_logs.organization_id is
  'Organization the action belongs to; cascades on organization deletion.';
comment on column public.audit_logs.actor_user_id is
  'User who performed the action; NULL for system/trigger-driven actions (or when the user is deleted).';
comment on column public.audit_logs.action is
  'Dot-separated lowercase action name, e.g. organization.created, member.invited, member.role_changed, member.removed, invitation.accepted, invitation.revoked, plan.changed.';
comment on column public.audit_logs.target_type is
  'Type of the affected entity: organization, member, invitation or plan.';
comment on column public.audit_logs.target_id is
  'Identifier of the affected entity (uuid as text or plan slug).';
comment on column public.audit_logs.metadata is
  'Small structured details (e.g. {"from":"member","to":"admin"}). Never tokens, emails or secrets.';
comment on column public.audit_logs.created_at is 'When the action happened (UTC). Audit rows are immutable.';

create index if not exists audit_logs_org_created_idx
  on public.audit_logs (organization_id, created_at desc);
create index if not exists audit_logs_org_action_idx
  on public.audit_logs (organization_id, action);

revoke all on table public.audit_logs from anon, authenticated;
grant select on table public.audit_logs to authenticated;

alter table public.audit_logs enable row level security;

-- Only organization owners/admins may read audit logs. There is deliberately no
-- INSERT/UPDATE/DELETE policy or grant for authenticated/anon: rows are written
-- by security-definer functions (owner postgres, bypasses RLS) and removed only
-- by service_role for retention.
drop policy if exists audit_logs_select_admin on public.audit_logs;
create policy audit_logs_select_admin
  on public.audit_logs
  for select
  to authenticated
  using (public.is_org_admin(organization_id));

-- ===========================================================================
-- Audit helper (security definer, trigger-only)
-- ===========================================================================

create or replace function public.record_audit_log(
  p_organization_id uuid,
  p_actor_user_id uuid,
  p_action text,
  p_target_type text,
  p_target_id text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- An audit failure must never roll back the main operation: catch any error
  -- and log it as a Postgres warning (visible in Supabase/Postgres logs).
  begin
    insert into public.audit_logs (
      organization_id,
      actor_user_id,
      action,
      target_type,
      target_id,
      metadata
    )
    values (
      p_organization_id,
      p_actor_user_id,
      p_action,
      p_target_type,
      p_target_id,
      coalesce(p_metadata, '{}'::jsonb)
    );
  exception
    when others then
      raise warning 'record_audit_log: failed to record audit action % (sqlstate %)',
        p_action, sqlstate;
  end;
end;
$$;

comment on function public.record_audit_log(uuid, uuid, text, text, text, jsonb) is
  'Inserts an audit_logs row; execute revoked from public/anon/authenticated (called only by security-definer triggers). Failures are logged as warnings and never break the caller.';

revoke all on function public.record_audit_log(uuid, uuid, text, text, text, jsonb) from public;
revoke all on function public.record_audit_log(uuid, uuid, text, text, text, jsonb) from anon, authenticated;

-- ===========================================================================
-- Personal organization provisioning: pass the new user as audit actor
-- (replaces the Step 2.2 function with the audit GUC set around the org insert)
-- ===========================================================================

create or replace function public.ensure_personal_organization(
  target_user_id uuid,
  user_email text,
  user_full_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_name text;
  v_base text;
  v_attempt integer;
  v_suffix text;
begin
  select o.id
    into v_org_id
    from public.organizations o
    join public.organization_members m on m.organization_id = o.id
   where m.user_id = target_user_id
     and o.is_personal
   limit 1;

  if v_org_id is not null then
    return v_org_id;
  end if;

  v_name := coalesce(
    nullif(btrim(user_full_name), ''),
    nullif(split_part(coalesce(user_email, ''), '@', 1), ''),
    'Personal'
  );

  v_base := lower(regexp_replace(v_name, '[^a-zA-Z0-9]+', '-', 'g'));
  v_base := btrim(v_base, '-');
  v_base := left(v_base, 24);
  -- Trim again after truncation so the base never ends with a hyphen.
  v_base := btrim(v_base, '-');
  if v_base = '' then
    v_base := 'personal';
  end if;

  -- Pass the new user as the audit actor for the organization.created trigger
  -- (there is no auth.uid() during signup). Local to this transaction only.
  perform set_config('app.audit_actor_user_id', target_user_id::text, true);

  for v_attempt in 1..5 loop
    if v_attempt = 1 then
      v_suffix := left(replace(target_user_id::text, '-', ''), 8);
    else
      v_suffix :=
        left(replace(target_user_id::text, '-', ''), 8)
        || '-'
        || encode(extensions.gen_random_bytes(3), 'hex');
    end if;

    insert into public.organizations (name, slug, is_personal)
    values (v_name, v_base || '-' || v_suffix, true)
    on conflict (slug) do nothing
    returning id into v_org_id;

    exit when v_org_id is not null;
  end loop;

  perform set_config('app.audit_actor_user_id', '', true);

  if v_org_id is null then
    raise exception 'Could not allocate a unique personal organization slug'
      using errcode = '23505';
  end if;

  insert into public.organization_members (organization_id, user_id, role)
  values (v_org_id, target_user_id, 'owner')
  on conflict (organization_id, user_id) do nothing;

  return v_org_id;
end;
$$;

comment on function public.ensure_personal_organization(uuid, text, text) is
  'Idempotently creates a personal organization and its owner membership for a new user (slug trimmed after truncation; passes the new user as audit actor).';

revoke all on function public.ensure_personal_organization(uuid, text, text) from public;
revoke all on function public.ensure_personal_organization(uuid, text, text) from anon, authenticated;

-- ===========================================================================
-- Audit triggers
-- ===========================================================================

-- organizations: organization.created + plan.changed
create or replace function public.audit_organizations_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  if tg_op = 'INSERT' then
    -- Prefer the request user; signup passes the new user through the
    -- app.audit_actor_user_id setting; service_role inserts leave actor NULL.
    v_actor := coalesce(
      auth.uid(),
      nullif(current_setting('app.audit_actor_user_id', true), '')::uuid
    );
    perform public.record_audit_log(
      new.id,
      v_actor,
      'organization.created',
      'organization',
      new.id::text,
      jsonb_build_object('is_personal', new.is_personal, 'plan_id', new.plan_id)
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.plan_id is distinct from old.plan_id then
      -- System/billing plan changes have a NULL actor unless a future billing
      -- RPC sets app.audit_actor_user_id explicitly.
      v_actor := nullif(current_setting('app.audit_actor_user_id', true), '')::uuid;
      perform public.record_audit_log(
        new.id,
        v_actor,
        'plan.changed',
        'plan',
        new.plan_id,
        jsonb_build_object('from', old.plan_id, 'to', new.plan_id)
      );
    end if;
    return new;
  end if;

  return new;
end;
$$;

comment on function public.audit_organizations_change() is
  'AFTER INSERT/UPDATE trigger on organizations: records organization.created and plan.changed.';

revoke all on function public.audit_organizations_change() from public;
revoke all on function public.audit_organizations_change() from anon, authenticated;

drop trigger if exists organizations_audit on public.organizations;
create trigger organizations_audit
  after insert or update on public.organizations
  for each row
  execute function public.audit_organizations_change();

-- organization_members: member.role_changed + member.removed
create or replace function public.audit_organization_members_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  if tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      v_actor := coalesce(
        auth.uid(),
        nullif(current_setting('app.audit_actor_user_id', true), '')::uuid
      );
      perform public.record_audit_log(
        old.organization_id,
        v_actor,
        'member.role_changed',
        'member',
        new.user_id::text,
        jsonb_build_object('from', old.role, 'to', new.role)
      );
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    -- Cascade deletes from organizations already removed the parent row; the
    -- audit rows for that organization are removed by their own cascade.
    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;
    v_actor := coalesce(
      auth.uid(),
      nullif(current_setting('app.audit_actor_user_id', true), '')::uuid
    );
    perform public.record_audit_log(
      old.organization_id,
      v_actor,
      'member.removed',
      'member',
      old.user_id::text,
      jsonb_build_object('role', old.role)
    );
    return old;
  end if;

  return null;
end;
$$;

comment on function public.audit_organization_members_change() is
  'AFTER UPDATE/DELETE trigger on organization_members: records member.role_changed and member.removed.';

revoke all on function public.audit_organization_members_change() from public;
revoke all on function public.audit_organization_members_change() from anon, authenticated;

drop trigger if exists organization_members_audit on public.organization_members;
create trigger organization_members_audit
  after update or delete on public.organization_members
  for each row
  execute function public.audit_organization_members_change();

-- invitations: member.invited, invitation.accepted, invitation.revoked
create or replace function public.audit_invitations_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  if tg_op = 'INSERT' then
    -- invited_by is the acting user (RLS enforces invited_by = auth.uid()).
    v_actor := coalesce(new.invited_by, auth.uid());
    perform public.record_audit_log(
      new.organization_id,
      v_actor,
      'member.invited',
      'invitation',
      new.id::text,
      jsonb_build_object('role', new.role)
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.accepted_at is null and new.accepted_at is not null then
      v_actor := coalesce(
        auth.uid(),
        nullif(current_setting('app.audit_actor_user_id', true), '')::uuid
      );
      perform public.record_audit_log(
        new.organization_id,
        v_actor,
        'invitation.accepted',
        'invitation',
        new.id::text,
        jsonb_build_object('role', new.role)
      );
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;
    v_actor := coalesce(
      auth.uid(),
      nullif(current_setting('app.audit_actor_user_id', true), '')::uuid
    );
    perform public.record_audit_log(
      old.organization_id,
      v_actor,
      'invitation.revoked',
      'invitation',
      old.id::text,
      jsonb_build_object('role', old.role)
    );
    return old;
  end if;

  return null;
end;
$$;

comment on function public.audit_invitations_change() is
  'AFTER INSERT/UPDATE/DELETE trigger on invitations: records member.invited, invitation.accepted (accepted_at null -> set) and invitation.revoked. Never stores email or token in metadata.';

revoke all on function public.audit_invitations_change() from public;
revoke all on function public.audit_invitations_change() from anon, authenticated;

drop trigger if exists invitations_audit on public.invitations;
create trigger invitations_audit
  after insert or update or delete on public.invitations
  for each row
  execute function public.audit_invitations_change();

-- ===========================================================================
-- Plan limit functions
-- ===========================================================================

-- Returns the limit value for (organization plan, limit_key); -1 = unlimited.
-- Security: an authenticated caller must be a member of p_org_id; service_role
-- (auth.uid() is null) is allowed. Unknown keys raise a configuration error.
create or replace function public.get_plan_limit(p_org_id uuid, p_limit_key text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_plan_id text;
  v_limit integer;
begin
  if auth.uid() is not null and not public.is_org_member(p_org_id) then
    raise exception 'You do not have permission to view plan limits for this organization'
      using errcode = '42501';
  end if;

  select o.plan_id
    into v_plan_id
    from public.organizations o
   where o.id = p_org_id;

  if v_plan_id is null then
    raise exception 'Organization % has no plan assigned', p_org_id
      using errcode = 'P0002';
  end if;

  select l.limit_value
    into v_limit
    from public.plan_limits l
   where l.plan_id = v_plan_id
     and l.limit_key = p_limit_key;

  if not found then
    raise exception 'Unknown plan limit key "%" for plan "%"', p_limit_key, v_plan_id
      using errcode = 'P0002';
  end if;

  return v_limit;
end;
$$;

comment on function public.get_plan_limit(uuid, text) is
  'Returns the plan limit value for an organization and limit key (-1 means unlimited). Raises for non-member callers, missing plans and unknown limit keys.';

-- True when p_current_count is strictly below the organization plan limit.
-- A limit of -1 (unlimited) always returns true. Foundation for future
-- subdomain/website/deployment inserts; not wired to any table yet.
create or replace function public.check_plan_limit(
  p_org_id uuid,
  p_limit_key text,
  p_current_count integer
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer;
begin
  if p_current_count is null then
    raise exception 'p_current_count must not be null'
      using errcode = '22004';
  end if;

  v_limit := public.get_plan_limit(p_org_id, p_limit_key);

  if v_limit = -1 then
    return true;
  end if;

  return p_current_count < v_limit;
end;
$$;

comment on function public.check_plan_limit(uuid, text, integer) is
  'Returns true when current_count < plan limit (or limit is -1 = unlimited); false otherwise. Raises for unknown limit keys, missing plans and non-member callers.';

revoke all on function public.get_plan_limit(uuid, text) from public;
revoke all on function public.get_plan_limit(uuid, text) from anon;
grant execute on function public.get_plan_limit(uuid, text) to authenticated, service_role;

revoke all on function public.check_plan_limit(uuid, text, integer) from public;
revoke all on function public.check_plan_limit(uuid, text, integer) from anon;
grant execute on function public.check_plan_limit(uuid, text, integer) to authenticated, service_role;
