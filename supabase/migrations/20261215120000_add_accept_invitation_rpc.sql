-- Phase 2, Step 2.2 — Invitation acceptance RPC and team read helpers.
--
-- Why this migration exists
--   * Step 2.1 deliberately gave `invitations` no INSERT/SELECT access for the
--     invitee beyond email-matching reads, and `organization_members` INSERT is
--     limited to owners/admins. An invitee therefore cannot create their own
--     membership through RLS alone. `accept_invitation` performs the lookup,
--     email check, membership insert and acceptance stamp atomically as the
--     function owner (security definer), with `search_path = ''`.
--   * `get_invitation_preview` lets the public /invitations/:token page show
--     limited details (organization name, role, inviter email, expiry and
--     whether the caller is already a member) before the visitor signs in. It
--     requires the 256-bit random token and never returns the invitee email or
--     any token of another row.
--   * `list_organization_members` exposes the member list (email/full_name from
--     profiles, role) to members of the same organization only, because the
--     profiles RLS policy intentionally allows reading only your own profile.
--   * `invitations` has no DELETE privilege/policy from Step 2.1; revoking an
--     invitation deletes the row, so a delete policy for org owners/admins is
--     added here (existing policies are untouched).
--
-- No table, existing policy or existing trigger from Step 2.1 is modified.

-- ===========================================================================
-- Personal organization slug fix (found in Step 2.2 testing)
--
-- Step 2.1 truncated the slug base with `left(base, 24)` and only trimmed
-- hyphens before truncation. E-mail local parts whose 25th character is "-"
-- therefore produced a base ending in "-", and appending "-<suffix>" created a
-- double hyphen that violates the organizations.slug CHECK constraint
-- (signup still succeeded, but no personal organization was created).
-- This replaces the function with the trim applied AFTER truncation.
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
  'Idempotently creates a personal organization and its owner membership for a new user (slug trimmed after truncation).';

revoke all on function public.ensure_personal_organization(uuid, text, text) from public;
revoke all on function public.ensure_personal_organization(uuid, text, text) from anon, authenticated;

-- ===========================================================================
-- accept_invitation: validate token + email, add membership, stamp accepted_at
-- ===========================================================================

create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
-- SECURITY DEFINER: the accepting user has no INSERT privilege on
-- organization_members and no UPDATE privilege on invitations (RLS restricts
-- both to org owners/admins). This function performs only the acceptance work,
-- after checking the caller identity and the invitation's email, expiry and
-- pending state. It reads no caller-supplied data other than the token.
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text := lower(nullif(auth.jwt() ->> 'email', ''));
  v_invitation public.invitations%rowtype;
begin
  if v_user_id is null then
    raise exception 'You must be signed in to accept an invitation'
      using errcode = '42501';
  end if;

  if p_token is null or btrim(p_token) = '' then
    raise exception 'Invitation not found'
      using errcode = 'P0002';
  end if;

  select *
    into v_invitation
    from public.invitations
   where token = p_token;

  if not found then
    raise exception 'Invitation not found'
      using errcode = 'P0002';
  end if;

  if v_invitation.accepted_at is not null then
    raise exception 'Invitation has already been accepted'
      using errcode = '23505';
  end if;

  if v_invitation.expires_at <= now() then
    raise exception 'Invitation has expired'
      using errcode = 'P0002';
  end if;

  -- Email check comes from the signed JWT, never from client-supplied input.
  if v_email is null or lower(v_invitation.email) <> v_email then
    raise exception 'This invitation was issued for a different email address'
      using errcode = '42501';
  end if;

  -- Idempotent if the user is already a member of the organization.
  insert into public.organization_members (organization_id, user_id, role)
  values (v_invitation.organization_id, v_user_id, v_invitation.role)
  on conflict (organization_id, user_id) do nothing;

  update public.invitations
     set accepted_at = now()
   where id = v_invitation.id;

  return v_invitation.organization_id;
end;
$$;

comment on function public.accept_invitation(text) is
  'Accepts a pending, unexpired invitation whose email matches the caller JWT; inserts the membership and returns the organization id.';

revoke all on function public.accept_invitation(text) from public;
revoke all on function public.accept_invitation(text) from anon;
grant execute on function public.accept_invitation(text) to authenticated;

-- ===========================================================================
-- get_invitation_preview: public, token-scoped read-only invitation details
-- ===========================================================================

create or replace function public.get_invitation_preview(p_token text)
returns table (
  organization_id uuid,
  organization_name text,
  role text,
  inviter_email text,
  expires_at timestamptz,
  accepted_at timestamptz,
  is_expired boolean,
  is_member boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    i.organization_id,
    o.name as organization_name,
    i.role,
    u.email::text as inviter_email,
    i.expires_at,
    i.accepted_at,
    (i.expires_at <= now()) as is_expired,
    (
      auth.uid() is not null
      and exists (
        select 1
          from public.organization_members m
         where m.organization_id = i.organization_id
           and m.user_id = auth.uid()
      )
    ) as is_member
  from public.invitations i
  join public.organizations o on o.id = i.organization_id
  left join auth.users u on u.id = i.invited_by
  where i.token = p_token
  limit 1;
$$;

comment on function public.get_invitation_preview(text) is
  'Returns limited details for a single invitation identified by its random token; safe for the public /invitations/:token page. Never returns invitee email or tokens.';

revoke all on function public.get_invitation_preview(text) from public;
grant execute on function public.get_invitation_preview(text) to anon, authenticated;

-- ===========================================================================
-- list_organization_members: member list for a single organization
-- ===========================================================================

create or replace function public.list_organization_members(p_org_id uuid)
returns table (
  user_id uuid,
  email text,
  full_name text,
  role text,
  membership_id uuid,
  joined_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Only members of the organization may see its member list.
  if auth.uid() is null or not public.is_org_member(p_org_id) then
    raise exception 'You do not have permission to view this organization''s members'
      using errcode = '42501';
  end if;

  return query
    select
      m.user_id,
      p.email,
      p.full_name,
      m.role,
      m.id as membership_id,
      m.created_at as joined_at
    from public.organization_members m
    left join public.profiles p on p.id = m.user_id
    where m.organization_id = p_org_id
    order by
      case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,
      m.created_at asc;
end;
$$;

comment on function public.list_organization_members(uuid) is
  'Returns the members (profile email/full_name + role) of an organization to users who belong to it.';

revoke all on function public.list_organization_members(uuid) from public;
revoke all on function public.list_organization_members(uuid) from anon;
grant execute on function public.list_organization_members(uuid) to authenticated;

-- ===========================================================================
-- Invitation revocation: owners/admins may DELETE invitations of their org
-- ===========================================================================

grant delete on table public.invitations to authenticated;

drop policy if exists invitations_delete_admin on public.invitations;
create policy invitations_delete_admin
  on public.invitations
  for delete
  to authenticated
  using (public.is_org_admin(organization_id));
