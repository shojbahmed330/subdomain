-- Phase 4, Step 4.1 — Sites and subdomains.
--
-- Scope
--   * public.sites: tenant-owned website metadata (draft/published/suspended/deleted).
--   * public.subdomains: one-level hostnames reserved for a site. The hostname is
--     generated from label + root_domain and is globally unique.
--   * RLS: organization members read; owners/admins create/update. No client DELETE:
--     status changes are used for soft deletion.
--   * Plan limits are enforced inside BEFORE INSERT triggers through
--     public.check_plan_limit(...) with a per-organization advisory lock so concurrent
--     inserts cannot exceed the plan.
--   * Audit triggers record site.created / site.updated / site.deleted and
--     subdomain.created / subdomain.updated / subdomain.released with minimal metadata.
--
-- The four earlier migrations are not modified. All statements are idempotent.

-- ===========================================================================
-- Tables: sites, subdomains
-- ===========================================================================

create table if not exists public.sites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  slug text not null check (
    slug ~ '^[a-z0-9]([a-z0-9-]{0,22}[a-z0-9])?$'
    and slug !~ '--'
  ),
  status text not null default 'draft'
    check (status in ('draft', 'published', 'suspended', 'deleted')),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.sites is
  'Tenant-owned websites. Members can read; owners/admins can create and update. Soft delete via status = deleted; clients have no DELETE privilege.';
comment on column public.sites.organization_id is
  'Tenant owner. Cascades when the organization is deleted.';
comment on column public.sites.name is 'Customer-facing site name (1-80 characters).';
comment on column public.sites.slug is
  'URL-safe per-organization slug (lowercase, 1-24 chars, no leading/trailing hyphen, no double hyphen).';
comment on column public.sites.status is
  'Lifecycle status: draft, published, suspended or deleted.';
comment on column public.sites.created_by is
  'User who created the site; defaults to auth.uid() and is immutable.';
comment on column public.sites.created_at is 'Row creation timestamp (UTC).';
comment on column public.sites.updated_at is 'Last update timestamp (UTC), maintained by trigger.';

create unique index if not exists sites_organization_slug_key
  on public.sites (organization_id, slug);
create index if not exists sites_organization_id_idx
  on public.sites (organization_id);
create index if not exists sites_organization_status_idx
  on public.sites (organization_id, status);

create table if not exists public.subdomains (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  label text not null check (
    label ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'
    and label !~ '--'
    and label not in (
      'admin', 'api', 'app', 'billing', 'cdn', 'dashboard', 'mail', 'status', 'support', 'www'
    )
  ),
  root_domain text not null check (
    root_domain = lower(root_domain)
    and root_domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
  ),
  hostname text generated always as (label || '.' || root_domain) stored,
  is_primary boolean not null default false,
  status text not null default 'reserved'
    check (status in ('reserved', 'active', 'disabled')),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.subdomains is
  'One-level customer hostnames (<label>.<root_domain>) reserved for a site. Unique globally; no per-subdomain DNS call is needed.';
comment on column public.subdomains.site_id is
  'Site the hostname belongs to. Cascades when the site is deleted.';
comment on column public.subdomains.organization_id is
  'Tenant owner, kept consistent with the site by trigger.';
comment on column public.subdomains.label is
  'One DNS label (lowercase, 1-63 chars, no leading/trailing hyphen, no double hyphen).';
comment on column public.subdomains.root_domain is
  'Configured sites root domain (bare lowercase hostname).';
comment on column public.subdomains.hostname is
  'Generated label.root_domain; unique across all organizations.';
comment on column public.subdomains.is_primary is
  'True for the primary hostname of the site; at most one per site.';
comment on column public.subdomains.status is
  'Lifecycle status: reserved, active or disabled. Disabled hostnames do not count toward the plan limit.';
comment on column public.subdomains.created_by is
  'User who created the subdomain; defaults to auth.uid() and is immutable.';
comment on column public.subdomains.created_at is 'Row creation timestamp (UTC).';
comment on column public.subdomains.updated_at is 'Last update timestamp (UTC), maintained by trigger.';

create unique index if not exists subdomains_hostname_key
  on public.subdomains (hostname);
create unique index if not exists subdomains_one_primary_per_site
  on public.subdomains (site_id)
  where is_primary;
create index if not exists subdomains_organization_id_idx
  on public.subdomains (organization_id);
create index if not exists subdomains_site_id_idx
  on public.subdomains (site_id);
create index if not exists subdomains_organization_status_idx
  on public.subdomains (organization_id, status);

drop trigger if exists sites_set_updated_at on public.sites;
create trigger sites_set_updated_at
  before update on public.sites
  for each row
  execute function public.set_updated_at();

drop trigger if exists subdomains_set_updated_at on public.subdomains;
create trigger subdomains_set_updated_at
  before update on public.subdomains
  for each row
  execute function public.set_updated_at();

-- ===========================================================================
-- Integrity triggers
-- ===========================================================================

create or replace function public.enforce_site_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'deleted' then
      raise exception 'A site cannot be created with status deleted'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.organization_id is distinct from old.organization_id then
      raise exception 'A site cannot be moved to another organization'
        using errcode = '23514';
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception 'The site creator cannot be changed'
        using errcode = '23514';
    end if;
    return new;
  end if;

  return new;
end;
$$;

comment on function public.enforce_site_integrity() is
  'Keeps site organization_id and created_by immutable and blocks creating an already-deleted site.';

revoke all on function public.enforce_site_integrity() from public;
revoke all on function public.enforce_site_integrity() from anon, authenticated;

drop trigger if exists sites_enforce_integrity on public.sites;
create trigger sites_enforce_integrity
  before insert or update on public.sites
  for each row
  execute function public.enforce_site_integrity();

create or replace function public.enforce_subdomain_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'disabled' then
      raise exception 'A subdomain cannot be created with status disabled'
        using errcode = '23514';
    end if;
    if not exists (
      select 1
        from public.sites s
       where s.id = new.site_id
         and s.organization_id = new.organization_id
    ) then
      raise exception 'Subdomain organization does not match its site'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.site_id is distinct from old.site_id
       or new.organization_id is distinct from old.organization_id then
      raise exception 'A subdomain cannot be moved to another site or organization'
        using errcode = '23514';
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception 'The subdomain creator cannot be changed'
        using errcode = '23514';
    end if;
    return new;
  end if;

  return new;
end;
$$;

comment on function public.enforce_subdomain_integrity() is
  'Keeps subdomain site/organization/creator immutable, blocks creating a disabled subdomain, and enforces site-organization consistency.';

revoke all on function public.enforce_subdomain_integrity() from public;
revoke all on function public.enforce_subdomain_integrity() from anon, authenticated;

drop trigger if exists subdomains_enforce_integrity on public.subdomains;
create trigger subdomains_enforce_integrity
  before insert or update on public.subdomains
  for each row
  execute function public.enforce_subdomain_integrity();

-- ===========================================================================
-- Plan limit enforcement (database boundary, not UI)
-- ===========================================================================

create or replace function public.enforce_site_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  -- Serialize per organization so two concurrent inserts cannot both pass the check.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.organization_id::text, 0)
  );

  select count(*)
    into v_count
    from public.sites s
   where s.organization_id = new.organization_id
     and s.status <> 'deleted';

  if not public.check_plan_limit(new.organization_id, 'websites', v_count) then
    raise exception 'Plan limit reached for websites'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.enforce_site_plan_limit() is
  'BEFORE INSERT trigger enforcing the organization websites plan limit under a per-organization advisory lock.';

revoke all on function public.enforce_site_plan_limit() from public;
revoke all on function public.enforce_site_plan_limit() from anon, authenticated;

drop trigger if exists sites_enforce_plan_limit on public.sites;
create trigger sites_enforce_plan_limit
  before insert on public.sites
  for each row
  execute function public.enforce_site_plan_limit();

create or replace function public.enforce_subdomain_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.organization_id::text, 0)
  );

  select count(*)
    into v_count
    from public.subdomains s
   where s.organization_id = new.organization_id
     and s.status <> 'disabled';

  if not public.check_plan_limit(new.organization_id, 'subdomains', v_count) then
    raise exception 'Plan limit reached for subdomains'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.enforce_subdomain_plan_limit() is
  'BEFORE INSERT trigger enforcing the organization subdomains plan limit under a per-organization advisory lock.';

revoke all on function public.enforce_subdomain_plan_limit() from public;
revoke all on function public.enforce_subdomain_plan_limit() from anon, authenticated;

drop trigger if exists subdomains_enforce_plan_limit on public.subdomains;
create trigger subdomains_enforce_plan_limit
  before insert on public.subdomains
  for each row
  execute function public.enforce_subdomain_plan_limit();

-- ===========================================================================
-- Audit triggers (security definer, minimal metadata, never client-written)
-- ===========================================================================

create or replace function public.audit_sites_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  v_actor := auth.uid();

  if tg_op = 'INSERT' then
    perform public.record_audit_log(
      new.organization_id,
      v_actor,
      'site.created',
      'site',
      new.id::text,
      jsonb_build_object('status', new.status)
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status = 'deleted' and old.status <> 'deleted' then
      perform public.record_audit_log(
        new.organization_id,
        v_actor,
        'site.deleted',
        'site',
        new.id::text,
        jsonb_build_object('status', new.status)
      );
    elsif new.status is distinct from old.status then
      perform public.record_audit_log(
        new.organization_id,
        v_actor,
        'site.updated',
        'site',
        new.id::text,
        jsonb_build_object('from_status', old.status, 'to_status', new.status)
      );
    elsif new.name is distinct from old.name or new.slug is distinct from old.slug then
      perform public.record_audit_log(
        new.organization_id,
        v_actor,
        'site.updated',
        'site',
        new.id::text,
        jsonb_build_object('status', new.status)
      );
    end if;
    return new;
  end if;

  return new;
end;
$$;

comment on function public.audit_sites_change() is
  'AFTER INSERT/UPDATE trigger on sites: records site.created, site.updated and site.deleted with minimal metadata.';

revoke all on function public.audit_sites_change() from public;
revoke all on function public.audit_sites_change() from anon, authenticated;

drop trigger if exists sites_audit on public.sites;
create trigger sites_audit
  after insert or update on public.sites
  for each row
  execute function public.audit_sites_change();

create or replace function public.audit_subdomains_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  v_actor := auth.uid();

  if tg_op = 'INSERT' then
    perform public.record_audit_log(
      new.organization_id,
      v_actor,
      'subdomain.created',
      'subdomain',
      new.id::text,
      jsonb_build_object('status', new.status, 'is_primary', new.is_primary)
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status = 'disabled' and old.status <> 'disabled' then
      perform public.record_audit_log(
        new.organization_id,
        v_actor,
        'subdomain.released',
        'subdomain',
        new.id::text,
        jsonb_build_object('from_status', old.status, 'to_status', new.status)
      );
    elsif new.status is distinct from old.status then
      perform public.record_audit_log(
        new.organization_id,
        v_actor,
        'subdomain.updated',
        'subdomain',
        new.id::text,
        jsonb_build_object('from_status', old.status, 'to_status', new.status)
      );
    elsif new.is_primary is distinct from old.is_primary then
      perform public.record_audit_log(
        new.organization_id,
        v_actor,
        'subdomain.updated',
        'subdomain',
        new.id::text,
        jsonb_build_object('is_primary', new.is_primary)
      );
    end if;
    return new;
  end if;

  return new;
end;
$$;

comment on function public.audit_subdomains_change() is
  'AFTER INSERT/UPDATE trigger on subdomains: records subdomain.created, subdomain.updated and subdomain.released with minimal metadata.';

revoke all on function public.audit_subdomains_change() from public;
revoke all on function public.audit_subdomains_change() from anon, authenticated;

drop trigger if exists subdomains_audit on public.subdomains;
create trigger subdomains_audit
  after insert or update on public.subdomains
  for each row
  execute function public.audit_subdomains_change();

-- ===========================================================================
-- Grants and RLS
-- ===========================================================================

revoke all on table public.sites from anon, authenticated;
grant select, insert, update on table public.sites to authenticated;

revoke all on table public.subdomains from anon, authenticated;
grant select, insert, update on table public.subdomains to authenticated;

alter table public.sites enable row level security;

drop policy if exists sites_select_member on public.sites;
create policy sites_select_member
  on public.sites
  for select
  to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists sites_insert_admin on public.sites;
create policy sites_insert_admin
  on public.sites
  for insert
  to authenticated
  with check (
    public.is_org_admin(organization_id)
    and created_by = auth.uid()
  );

drop policy if exists sites_update_admin on public.sites;
create policy sites_update_admin
  on public.sites
  for update
  to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

-- No DELETE policy: clients soft-delete by setting status = deleted; only
-- service_role / cascades remove rows.

alter table public.subdomains enable row level security;

drop policy if exists subdomains_select_member on public.subdomains;
create policy subdomains_select_member
  on public.subdomains
  for select
  to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists subdomains_insert_admin on public.subdomains;
create policy subdomains_insert_admin
  on public.subdomains
  for insert
  to authenticated
  with check (
    public.is_org_admin(organization_id)
    and created_by = auth.uid()
  );

drop policy if exists subdomains_update_admin on public.subdomains;
create policy subdomains_update_admin
  on public.subdomains
  for update
  to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

-- No DELETE policy: disable/release via status; only service_role / cascades
-- remove rows.
