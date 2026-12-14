-- Phase 2, Step 2.1 — Tenancy: organizations, memberships, invitations and
-- platform administrators.
--
-- Security model
--   * Every table has RLS enabled and explicit GRANTs; nothing relies on the
--     project default of auto-exposing new tables.
--   * Membership checks go through SECURITY DEFINER helpers (`is_org_member`,
--     `is_org_admin`) with `search_path = ''`, so policies on
--     organization_members can reference the same table without recursing.
--   * RBAC (owner > admin > member) is enforced in Postgres:
--       - RLS decides which rows a user can see or touch.
--       - The BEFORE INSERT/UPDATE/DELETE trigger on organization_members
--         stops privilege escalation (members cannot change roles; admins
--         cannot grant/alter/remove owners) and protects the last owner.
--   * `platform_admins` is invisible to anon and authenticated: privileges are
--     revoked and there are no RLS policies. Only service_role and the owner
--     role (postgres) can read or write it.
--   * Invitation tokens are 32 random bytes from pgcrypto (hex encoded).
--
-- The statements are idempotent so the migration can be replayed against a
-- local database that already has the objects. The profiles migration is not
-- modified.

-- ===========================================================================
-- Tables
-- ===========================================================================

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  is_personal boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.organizations is
  'Tenant boundary. Every tenant-scoped table in later phases carries organization_id.';
comment on column public.organizations.id is 'Primary key of the organization (tenant id).';
comment on column public.organizations.name is 'Human-readable workspace name.';
comment on column public.organizations.slug is
  'URL-safe unique identifier: lowercase letters, digits and single hyphens.';
comment on column public.organizations.is_personal is
  'True for the personal organization created automatically at signup.';
comment on column public.organizations.created_at is 'Row creation timestamp (UTC).';
comment on column public.organizations.updated_at is
  'Last update timestamp (UTC), maintained by trigger.';

create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_members_org_user_unique unique (organization_id, user_id)
);

comment on table public.organization_members is
  'Membership of a user in an organization with a role (owner, admin or member).';
comment on column public.organization_members.id is 'Primary key of the membership row.';
comment on column public.organization_members.organization_id is
  'Organization the membership belongs to; cascades on organization deletion.';
comment on column public.organization_members.user_id is
  'Member user; cascades on auth user deletion.';
comment on column public.organization_members.role is
  'RBAC role: owner (full control), admin (manage members and org), member (read-only).';
comment on column public.organization_members.created_at is 'Row creation timestamp (UTC).';
comment on column public.organization_members.updated_at is
  'Last update timestamp (UTC), maintained by trigger.';

create index if not exists organization_members_user_id_idx
  on public.organization_members (user_id);
create index if not exists organization_members_organization_id_idx
  on public.organization_members (organization_id);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  token text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  invited_by uuid not null references auth.users (id),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.invitations is
  'Pending invitations to join an organization. Owners cannot be invited; ownership is granted by an existing owner.';
comment on column public.invitations.id is 'Primary key of the invitation.';
comment on column public.invitations.organization_id is
  'Organization the invitation is for; cascades on organization deletion.';
comment on column public.invitations.email is
  'Invitee email address (stored as entered; compared case-insensitively).';
comment on column public.invitations.role is
  'Role granted on acceptance: admin or member (never owner).';
comment on column public.invitations.token is
  'Cryptographically random 64-character hex token (unique); its UNIQUE constraint provides the token index.';
comment on column public.invitations.invited_by is
  'User who created the invitation; must match the acting user on INSERT.';
comment on column public.invitations.expires_at is
  'Expiry timestamp, default now() + 7 days.';
comment on column public.invitations.accepted_at is
  'Set when the invitee accepts the invitation; null while pending.';
comment on column public.invitations.created_at is 'Row creation timestamp (UTC).';

-- Partial unique index: only one pending invitation per organization + email.
create unique index if not exists invitations_pending_org_email_idx
  on public.invitations (organization_id, lower(email))
  where accepted_at is null;
create index if not exists invitations_email_idx on public.invitations (lower(email));

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now()
);

comment on table public.platform_admins is
  'Platform-level administrators. No RLS policies: only service_role/postgres can access this table.';
comment on column public.platform_admins.user_id is
  'User granted platform administrator access; cascades on auth user deletion.';
comment on column public.platform_admins.granted_at is 'When platform admin access was granted.';

-- ===========================================================================
-- Privileges
-- ===========================================================================

revoke all on table public.organizations from anon;
revoke all on table public.organizations from authenticated;
grant select, insert, update on table public.organizations to authenticated;

revoke all on table public.organization_members from anon;
revoke all on table public.organization_members from authenticated;
grant select, insert, update, delete on table public.organization_members to authenticated;

revoke all on table public.invitations from anon;
revoke all on table public.invitations from authenticated;
grant select, insert, update on table public.invitations to authenticated;

-- platform_admins: completely inaccessible to anon and authenticated.
revoke all on table public.platform_admins from public;
revoke all on table public.platform_admins from anon;
revoke all on table public.platform_admins from authenticated;

-- ===========================================================================
-- Membership helpers (SECURITY DEFINER, used by RLS policies)
-- ===========================================================================

create or replace function public.is_org_member(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.organization_members m
      where m.organization_id = org_id
        and m.user_id = auth.uid()
    );
$$;

comment on function public.is_org_member(uuid) is
  'True when the authenticated user is a member (any role) of the organization.';

create or replace function public.is_org_admin(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.organization_members m
      where m.organization_id = org_id
        and m.user_id = auth.uid()
        and m.role in ('owner', 'admin')
    );
$$;

comment on function public.is_org_admin(uuid) is
  'True when the authenticated user is an owner or admin of the organization.';

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.is_org_member(uuid) from anon;
grant execute on function public.is_org_member(uuid) to authenticated;

revoke all on function public.is_org_admin(uuid) from public;
revoke all on function public.is_org_admin(uuid) from anon;
grant execute on function public.is_org_admin(uuid) to authenticated;

-- ===========================================================================
-- Personal organization provisioning
-- ===========================================================================

create or replace function public.ensure_personal_organization(
  target_user_id uuid,
  user_email text,
  user_full_name text
)
returns uuid
language plpgsql
-- SECURITY DEFINER: runs as the owner (postgres) because the signing-up user
-- cannot write to organizations/organization_members directly.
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
  -- Idempotency: if the user already has a personal organization, do nothing.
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

  -- Display name: full name if provided, else the email local part, else "Personal".
  v_name := coalesce(
    nullif(btrim(user_full_name), ''),
    nullif(split_part(coalesce(user_email, ''), '@', 1), ''),
    'Personal'
  );

  v_base := lower(regexp_replace(v_name, '[^a-zA-Z0-9]+', '-', 'g'));
  v_base := btrim(v_base, '-');
  v_base := left(v_base, 24);
  if v_base = '' then
    v_base := 'personal';
  end if;

  -- Slug strategy: base + 8 hex characters of the user id on the first try;
  -- on a collision (unique violation / conflicting slug) retry with a random
  -- 6-character hex suffix, up to 5 attempts.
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
  'Idempotently creates a personal organization and its owner membership for a new user.';

revoke all on function public.ensure_personal_organization(uuid, text, text) from public;
revoke all on function public.ensure_personal_organization(uuid, text, text) from anon, authenticated;

-- ===========================================================================
-- Auth trigger: profile + personal organization on signup
-- ===========================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
-- SECURITY DEFINER: the inserting session is the new user and has no INSERT
-- privilege on profiles, organizations or organization_members.
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;

  -- Personal organization provisioning must never break signup: a failure is
  -- logged server-side (Postgres/Supabase logs) and the profile row remains.
  begin
    perform public.ensure_personal_organization(
      new.id,
      new.email,
      new.raw_user_meta_data ->> 'full_name'
    );
  exception
    when others then
      raise warning 'handle_new_user: personal organization provisioning failed for user % (sqlstate %)',
        new.id, sqlstate;
  end;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'AFTER INSERT trigger on auth.users: creates the profile row and the user''s personal organization (owner membership).';

revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ===========================================================================
-- Organization trigger: creator becomes owner of new team organizations
-- ===========================================================================

create or replace function public.handle_new_organization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  -- Personal organizations are provisioned explicitly with their owner row.
  if new.is_personal then
    return new;
  end if;

  if v_actor is not null then
    insert into public.organization_members (organization_id, user_id, role)
    values (new.id, v_actor, 'owner')
    on conflict (organization_id, user_id) do nothing;
  end if;

  return new;
end;
$$;

comment on function public.handle_new_organization() is
  'AFTER INSERT trigger on organizations: the authenticated creator becomes the first owner.';

revoke all on function public.handle_new_organization() from public;
revoke all on function public.handle_new_organization() from anon, authenticated;

drop trigger if exists organizations_set_updated_at on public.organizations;
create trigger organizations_set_updated_at
  before update on public.organizations
  for each row
  execute function public.set_updated_at();

drop trigger if exists organizations_add_owner on public.organizations;
create trigger organizations_add_owner
  after insert on public.organizations
  for each row
  execute function public.handle_new_organization();

-- ===========================================================================
-- Membership integrity trigger (RBAC + last-owner protection)
-- ===========================================================================

create or replace function public.enforce_organization_members_integrity()
returns trigger
language plpgsql
-- SECURITY DEFINER so the checks can read auth.users (cascade detection) and
-- organization_members regardless of the caller's RLS visibility.
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_owner_count integer;
begin
  if tg_op = 'INSERT' then
    if v_actor is not null and new.role = 'owner' then
      select m.role
        into v_actor_role
        from public.organization_members m
       where m.organization_id = new.organization_id
         and m.user_id = v_actor;

      -- Allow only an existing owner, or the bootstrap case where the
      -- organization has no owner yet and the actor makes themselves owner.
      if v_actor_role is distinct from 'owner'
         and not (
           new.user_id = v_actor
           and not exists (
             select 1
             from public.organization_members m
             where m.organization_id = new.organization_id
               and m.role = 'owner'
           )
         ) then
        raise exception 'Only an organization owner can grant the owner role'
          using errcode = '42501';
      end if;
    end if;

    return new;
  end if;

  if v_actor is not null then
    select m.role
      into v_actor_role
      from public.organization_members m
     where m.organization_id = old.organization_id
       and m.user_id = v_actor;
  end if;

  if tg_op = 'UPDATE' then
    if new.organization_id is distinct from old.organization_id
       or new.user_id is distinct from old.user_id then
      raise exception 'A membership cannot be moved to another organization or user'
        using errcode = '42501';
    end if;

    -- Only owners may touch rows that are (or become) owners.
    if v_actor is not null
       and (old.role = 'owner' or new.role = 'owner')
       and v_actor_role is distinct from 'owner' then
      raise exception 'Only an organization owner can change ownership roles'
        using errcode = '42501';
    end if;

    if old.role = 'owner' and new.role <> 'owner' then
      select count(*)
        into v_owner_count
        from public.organization_members m
       where m.organization_id = old.organization_id
         and m.role = 'owner';

      if v_owner_count <= 1 then
        raise exception 'An organization must keep at least one owner'
          using errcode = '23514';
      end if;
    end if;

    return new;
  end if;

  -- DELETE
  if v_actor is not null and old.role = 'owner' and v_actor_role is distinct from 'owner' then
    raise exception 'Only an organization owner can remove an owner'
      using errcode = '42501';
  end if;

  if old.role = 'owner' then
    -- Cascade deletes from organizations or auth.users remove the parent row
    -- first, so the last owner may be deleted together with its parent.
    if exists (select 1 from public.organizations o where o.id = old.organization_id)
       and exists (select 1 from auth.users u where u.id = old.user_id) then
      select count(*)
        into v_owner_count
        from public.organization_members m
       where m.organization_id = old.organization_id
         and m.role = 'owner'
         and m.id <> old.id;

      if v_owner_count = 0 then
        raise exception 'An organization must keep at least one owner'
          using errcode = '23514';
      end if;
    end if;
  end if;

  return old;
end;
$$;

comment on function public.enforce_organization_members_integrity() is
  'Enforces RBAC on organization_members (only owners change ownership; nobody can remove or demote the last owner).';

revoke all on function public.enforce_organization_members_integrity() from public;
revoke all on function public.enforce_organization_members_integrity() from anon, authenticated;

drop trigger if exists organization_members_set_updated_at on public.organization_members;
create trigger organization_members_set_updated_at
  before update on public.organization_members
  for each row
  execute function public.set_updated_at();

drop trigger if exists organization_members_integrity on public.organization_members;
create trigger organization_members_integrity
  before insert or update or delete on public.organization_members
  for each row
  execute function public.enforce_organization_members_integrity();

-- ===========================================================================
-- Invitation update trigger
-- ===========================================================================

create or replace function public.enforce_invitation_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Trusted contexts (SQL / service_role without a user JWT) and organization
  -- admins may update any field (e.g. revoke).
  if auth.uid() is null or public.is_org_admin(old.organization_id) then
    return new;
  end if;

  -- An invitee may only accept a still-pending invitation: every other column
  -- must stay unchanged. This prevents self-upgrading the invited role.
  if old.accepted_at is not null
     or new.organization_id is distinct from old.organization_id
     or new.email is distinct from old.email
     or new.role is distinct from old.role
     or new.token is distinct from old.token
     or new.invited_by is distinct from old.invited_by
     or new.expires_at is distinct from old.expires_at
     or new.id is distinct from old.id
     or new.created_at is distinct from old.created_at then
    raise exception 'Only an organization admin can modify this invitation'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

comment on function public.enforce_invitation_update() is
  'Restricts invitee updates to accepting the invitation (accepted_at); admins may update or revoke.';

revoke all on function public.enforce_invitation_update() from public;
revoke all on function public.enforce_invitation_update() from anon, authenticated;

drop trigger if exists invitations_enforce_update on public.invitations;
create trigger invitations_enforce_update
  before update on public.invitations
  for each row
  execute function public.enforce_invitation_update();

-- ===========================================================================
-- Row Level Security
-- ===========================================================================

alter table public.organizations enable row level security;

-- Members can see the organizations they belong to.
drop policy if exists organizations_select_member on public.organizations;
create policy organizations_select_member
  on public.organizations
  for select
  to authenticated
  using (public.is_org_member(id));

-- Any authenticated user can create a team organization (never a personal one;
-- personal organizations are created by the signup trigger). The AFTER INSERT
-- trigger makes the creator its first owner.
drop policy if exists organizations_insert_authenticated on public.organizations;
create policy organizations_insert_authenticated
  on public.organizations
  for insert
  to authenticated
  with check (auth.uid() is not null and is_personal = false);

-- Owners and admins can rename/update their organizations.
drop policy if exists organizations_update_admin on public.organizations;
create policy organizations_update_admin
  on public.organizations
  for update
  to authenticated
  using (public.is_org_admin(id))
  with check (public.is_org_admin(id));

-- No DELETE policy: organizations are removed only by cascades / service_role.

alter table public.organization_members enable row level security;

-- Members of an organization can see every membership row of that organization
-- (and nothing from organizations they do not belong to). Uses the security
-- definer helper so the policy does not recurse into itself.
drop policy if exists organization_members_select_same_org on public.organization_members;
create policy organization_members_select_same_org
  on public.organization_members
  for select
  to authenticated
  using (public.is_org_member(organization_id));

-- Only owners/admins add members. The integrity trigger additionally blocks
-- admins from inserting an 'owner' row.
drop policy if exists organization_members_insert_admin on public.organization_members;
create policy organization_members_insert_admin
  on public.organization_members
  for insert
  to authenticated
  with check (public.is_org_admin(organization_id));

-- Only owners/admins update members. The integrity trigger blocks role
-- escalation, owner changes by admins and demoting the last owner.
drop policy if exists organization_members_update_admin on public.organization_members;
create policy organization_members_update_admin
  on public.organization_members
  for update
  to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

-- Only owners/admins remove members. The integrity trigger blocks removing an
-- owner without owner rights and removing the last owner.
drop policy if exists organization_members_delete_admin on public.organization_members;
create policy organization_members_delete_admin
  on public.organization_members
  for delete
  to authenticated
  using (public.is_org_admin(organization_id));

alter table public.invitations enable row level security;

-- Owners/admins see all invitations of their organization; an invitee can see
-- an invitation addressed to their own (case-insensitive) email.
drop policy if exists invitations_select_admin_or_invitee on public.invitations;
create policy invitations_select_admin_or_invitee
  on public.invitations
  for select
  to authenticated
  using (
    public.is_org_admin(organization_id)
    or lower(email) = lower(nullif(auth.jwt() ->> 'email', ''))
  );

-- Only owners/admins create invitations, and only for themselves as inviter.
drop policy if exists invitations_insert_admin on public.invitations;
create policy invitations_insert_admin
  on public.invitations
  for insert
  to authenticated
  with check (public.is_org_admin(organization_id) and invited_by = auth.uid());

-- Owners/admins may update (revoke) any invitation of their organization; an
-- invitee may update a pending invitation addressed to their email (accept).
-- The enforce_invitation_update trigger restricts invitee updates to accepted_at.
drop policy if exists invitations_update_admin_or_invitee on public.invitations;
create policy invitations_update_admin_or_invitee
  on public.invitations
  for update
  to authenticated
  using (
    public.is_org_admin(organization_id)
    or (
      lower(email) = lower(nullif(auth.jwt() ->> 'email', ''))
      and accepted_at is null
    )
  )
  with check (
    public.is_org_admin(organization_id)
    or lower(email) = lower(nullif(auth.jwt() ->> 'email', ''))
  );

alter table public.platform_admins enable row level security;
-- Intentionally no policies: RLS denies all access and table privileges were
-- revoked from anon/authenticated. service_role (BYPASSRLS) and the postgres
-- owner are the only roles that can read or write platform_admins.
