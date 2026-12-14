-- Control plane: one profile row per authenticated user.
--
-- Security model
--   * RLS is enabled; the only policies are "read your own row" and
--     "update your own row". There is deliberately no INSERT or DELETE policy:
--     rows are created by the auth trigger and removed by the cascade from
--     auth.users.
--   * The trigger function runs as its owner (security definer) because the
--     signing-up user cannot write to public.profiles themselves.
--   * Table privileges are granted explicitly instead of relying on the
--     project default of auto-exposing new tables.
--
-- The statements are idempotent so the migration can be replayed against a
-- local database that already has the objects.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'One public profile per auth user. Readable and updatable only by its owner via RLS.';
comment on column public.profiles.id is
  'Primary key and owner column; equals auth.users.id and cascades on user deletion.';
comment on column public.profiles.email is
  'Email copied from auth.users at signup time. Not a login identifier.';
comment on column public.profiles.full_name is 'Display name chosen by the user.';
comment on column public.profiles.avatar_url is 'Optional avatar image URL.';
comment on column public.profiles.created_at is 'Row creation timestamp (UTC).';
comment on column public.profiles.updated_at is 'Last row update timestamp (UTC), maintained by trigger.';

-- ---------------------------------------------------------------------------
-- Privileges: authenticated users may read and update, never insert or delete.
-- anon has no access at all.
-- ---------------------------------------------------------------------------
revoke all on table public.profiles from anon;
revoke all on table public.profiles from authenticated;
grant select, update on table public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
-- Runs with the privileges of the caller; it only touches the incoming row.
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  'BEFORE UPDATE trigger helper that stamps updated_at with now().';

revoke all on function public.set_updated_at() from public;
revoke all on function public.set_updated_at() from anon, authenticated;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Profile creation on signup
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
-- SECURITY DEFINER: the inserting session is the new user (authenticated via
-- PostgREST/GoTrue) and has no INSERT privilege on public.profiles.
-- Owned by the migration role (postgres) and pinned to an empty search_path so
-- every referenced object must be schema-qualified.
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'AFTER INSERT trigger on auth.users that creates the matching public.profiles row.';

revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

-- Users may only see their own profile.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

-- Users may only update their own profile, and cannot move it to another owner.
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
