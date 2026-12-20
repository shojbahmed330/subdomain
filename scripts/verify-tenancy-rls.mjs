#!/usr/bin/env node
/**
 * Proves the Phase 2 tenancy schema and its RLS/RBAC policies against the real
 * local Supabase stack.
 *
 * Requires Docker and a running local Supabase stack:
 *   pnpm supabase:start
 *   pnpm verify:tenancy
 *
 * Every request runs as an ordinary authenticated user (or as anon) through the
 * public PostgREST API — never with the service_role key. The few direct SQL
 * calls only read counts / re-run the idempotent provisioning helper using
 * `docker exec psql` as the local postgres superuser, which is the same role
 * the migration runs under.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { createClient } from '@supabase/supabase-js';

const TEST_PASSWORD = 'Local-test-123!';
const runId = Date.now().toString(36);

let failures = 0;

function check(name, condition, detail = '') {
  const suffix = detail === '' ? '' : ` — ${detail}`;
  if (condition) {
    console.log(`PASS  ${name}${suffix}`);
    return;
  }
  failures += 1;
  console.error(`FAIL  ${name}${suffix}`);
}

/** Reads API_URL and ANON_KEY without echoing them. */
function readLocalStatus() {
  const output = execFileSync('pnpm exec supabase status -o env', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    shell: true,
  });

  const values = new Map();
  for (const rawLine of output.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(rawLine.trim());
    if (match === null) continue;
    const [, key, rawValue] = match;
    values.set(key, rawValue.replace(/^"(.*)"$/, '$1'));
  }
  return values;
}

function requireStatus(status, key) {
  const value = status.get(key);
  if (value === undefined || value === '') {
    throw new Error(
      `Could not read ${key} from the local Supabase stack. Run \`pnpm supabase:start\` first.`,
    );
  }
  return value;
}

const configText = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
const projectIdMatch = /^project_id\s*=\s*"([^"]+)"/m.exec(configText);
const projectId = projectIdMatch?.[1];
if (projectId === undefined) {
  throw new Error('Could not read project_id from supabase/config.toml.');
}
const dbContainer = `supabase_db_${projectId}`;

/** Runs a single scalar/list SQL query as the local postgres superuser. */
function sql(query) {
  return execFileSync(
    'docker',
    [
      'exec',
      dbContainer,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-tA',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      query,
    ],
    { encoding: 'utf8' },
  ).trim();
}

function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

const status = readLocalStatus();
const url = requireStatus(status, 'API_URL');
const anonKey = requireStatus(status, 'ANON_KEY');

console.log(`Local Supabase: ${url}`);
console.log('Running tenancy RLS/RBAC checks as ordinary users...\n');

function createUserClient() {
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// Used only to create throwaway users; discarded afterwards because signUp()
// leaves a session on that client instance.
const signUpClient = createUserClient();

async function createUser(label) {
  const email = `tenancy-${label}-${runId}@example.test`;
  const { data, error } = await signUpClient.auth.signUp({ email, password: TEST_PASSWORD });

  if (error !== null) {
    throw new Error(`signUp(${label}) failed: ${error.message}`);
  }
  if (data.session === null || data.user === null) {
    throw new Error(`signUp(${label}) returned no session (are email confirmations disabled?)`);
  }

  const client = createUserClient();
  const { error: sessionError } = await client.auth.setSession({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  if (sessionError !== null) {
    throw new Error(`setSession(${label}) failed: ${sessionError.message}`);
  }

  return { client, user: data.user, email };
}

const userA = await createUser('a');
const userB = await createUser('b');
const userC = await createUser('c');

// ---------------------------------------------------------------------------
// 1. Signup trigger: one personal organization + owner membership per user
// ---------------------------------------------------------------------------
const orgsA = await userA.client.from('organizations').select('*');
const personalA = (orgsA.data ?? [])[0];
check(
  'user A has exactly one organization right after signup',
  orgsA.error === null && (orgsA.data ?? []).length === 1,
  orgsA.error?.message ?? `rows=${(orgsA.data ?? []).length}`,
);
check(
  "user A's organization is a personal organization with a valid slug",
  personalA !== undefined &&
    personalA.is_personal === true &&
    typeof personalA.slug === 'string' &&
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(personalA.slug),
  `slug=${String(personalA?.slug)}`,
);

const membersA = await userA.client.from('organization_members').select('*');
check(
  'user A is the owner of their personal organization',
  membersA.error === null &&
    (membersA.data ?? []).length === 1 &&
    membersA.data?.[0]?.organization_id === personalA?.id &&
    membersA.data?.[0]?.user_id === userA.user.id &&
    membersA.data?.[0]?.role === 'owner',
  membersA.error?.message ?? `rows=${(membersA.data ?? []).length}`,
);

const orgsB = await userB.client.from('organizations').select('*');
const personalB = (orgsB.data ?? [])[0];
check(
  'user B has their own personal organization (different from user A)',
  orgsB.error === null &&
    (orgsB.data ?? []).length === 1 &&
    personalB !== undefined &&
    personalB.id !== personalA?.id &&
    personalB.is_personal === true,
  orgsB.error?.message ?? `rows=${(orgsB.data ?? []).length}`,
);

const orgsC = await userC.client.from('organizations').select('*');
check(
  'user C has their own personal organization',
  orgsC.error === null && (orgsC.data ?? []).length === 1,
  orgsC.error?.message ?? `rows=${(orgsC.data ?? []).length}`,
);

// Trigger idempotency: re-running the provisioning helper creates nothing new.
const orgCountBefore = sql(
  `select count(*) from public.organizations o join public.organization_members m on m.organization_id = o.id where m.user_id = ${sqlLiteral(userA.user.id)} and o.is_personal;`,
);
const rerunOrgId = sql(
  `select public.ensure_personal_organization(${sqlLiteral(userA.user.id)}, ${sqlLiteral(userA.email)}, null);`,
);
const orgCountAfter = sql(
  `select count(*) from public.organizations o join public.organization_members m on m.organization_id = o.id where m.user_id = ${sqlLiteral(userA.user.id)} and o.is_personal;`,
);
const ownerMembershipCount = sql(
  `select count(*) from public.organization_members where user_id = ${sqlLiteral(userA.user.id)} and organization_id = ${sqlLiteral(personalA.id)} and role = 'owner';`,
);
check(
  'signup trigger creates exactly one personal organization per user',
  orgCountBefore === '1' && orgCountAfter === '1' && ownerMembershipCount === '1',
  `before=${orgCountBefore} after=${orgCountAfter} ownerRows=${ownerMembershipCount}`,
);
check(
  'personal organization provisioning is idempotent on re-run',
  rerunOrgId === personalA?.id,
  `returned existing org: ${String(rerunOrgId === personalA?.id)}`,
);

// ---------------------------------------------------------------------------
// 2. Cross-tenant isolation between personal organizations
// ---------------------------------------------------------------------------
const readOrgB = await userA.client.from('organizations').select('*').eq('id', personalB.id);
check(
  "user A cannot SELECT user B's organization",
  readOrgB.error === null && (readOrgB.data ?? []).length === 0,
  readOrgB.error?.message ?? `rows=${(readOrgB.data ?? []).length}`,
);

const updateOrgB = await userA.client
  .from('organizations')
  .update({ name: 'Hacked by A' })
  .eq('id', personalB.id)
  .select('id');
check(
  "user A cannot UPDATE user B's organization",
  updateOrgB.error === null && (updateOrgB.data ?? []).length === 0,
  updateOrgB.error?.message ?? `rows=${(updateOrgB.data ?? []).length}`,
);

const nameB = await userB.client
  .from('organizations')
  .select('name')
  .eq('id', personalB.id)
  .single();
check(
  "user B's organization name is unchanged",
  nameB.error === null && nameB.data?.name !== 'Hacked by A',
  `name=${String(nameB.data?.name)}`,
);

const readMembersB = await userA.client
  .from('organization_members')
  .select('*')
  .eq('organization_id', personalB.id);
check(
  "user A cannot SELECT organization_members of user B's organization",
  readMembersB.error === null && (readMembersB.data ?? []).length === 0,
  readMembersB.error?.message ?? `rows=${(readMembersB.data ?? []).length}`,
);

const insertMemberIntoB = await userA.client
  .from('organization_members')
  .insert({ organization_id: personalB.id, user_id: userA.user.id, role: 'member' });
check(
  "user A cannot INSERT a membership into user B's organization",
  insertMemberIntoB.error !== null,
  insertMemberIntoB.error?.message ?? 'insert unexpectedly succeeded',
);

const updateMemberB = await userA.client
  .from('organization_members')
  .update({ role: 'member' })
  .eq('organization_id', personalB.id)
  .eq('user_id', userB.user.id)
  .select('id');
check(
  "user A cannot UPDATE user B's membership",
  updateMemberB.error === null && (updateMemberB.data ?? []).length === 0,
  updateMemberB.error?.message ?? `rows=${(updateMemberB.data ?? []).length}`,
);

const deleteMemberB = await userA.client
  .from('organization_members')
  .delete()
  .eq('organization_id', personalB.id)
  .eq('user_id', userB.user.id)
  .select('id');
const bStillOwner = await userB.client
  .from('organization_members')
  .select('role')
  .eq('organization_id', personalB.id)
  .eq('user_id', userB.user.id)
  .maybeSingle();
check(
  "user A cannot DELETE user B's owner membership",
  (deleteMemberB.data ?? []).length === 0 && bStillOwner.data?.role === 'owner',
  deleteMemberB.error?.message ?? `rows=${(deleteMemberB.data ?? []).length}`,
);

const insertPersonalOrg = await userA.client
  .from('organizations')
  .insert({ name: 'Fake Personal', slug: `fake-personal-${runId}`, is_personal: true });
check(
  'authenticated users cannot INSERT an organization flagged is_personal',
  insertPersonalOrg.error !== null,
  insertPersonalOrg.error?.message ?? 'insert unexpectedly succeeded',
);

// ---------------------------------------------------------------------------
// 3. Team organization, roles and privilege escalation
// ---------------------------------------------------------------------------
const acmeSlug = `acme-${runId}`;
// The creator's owner membership is added by an AFTER INSERT trigger, so the
// row is fetched with a follow-up SELECT instead of INSERT ... RETURNING.
const createAcme = await userA.client.from('organizations').insert({
  name: 'Acme Test',
  slug: acmeSlug,
});
const fetchAcme = await userA.client
  .from('organizations')
  .select('*')
  .eq('slug', acmeSlug)
  .maybeSingle();
const orgAcme = fetchAcme.data;
check(
  'user A can create a team organization',
  createAcme.error === null &&
    fetchAcme.error === null &&
    orgAcme !== null &&
    orgAcme.is_personal === false,
  createAcme.error?.message ?? fetchAcme.error?.message ?? `slug=${String(orgAcme?.slug)}`,
);

const acmeOwner = await userA.client
  .from('organization_members')
  .select('role')
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userA.user.id)
  .maybeSingle();
check(
  'creator of a new organization becomes its owner automatically',
  acmeOwner.error === null && acmeOwner.data?.role === 'owner',
  acmeOwner.error?.message ?? `role=${String(acmeOwner.data?.role)}`,
);

const addMember = await userA.client
  .from('organization_members')
  .insert({ organization_id: orgAcme.id, user_id: userC.user.id, role: 'member' })
  .select('*')
  .single();
check(
  'owner can add user C as a member',
  addMember.error === null && addMember.data?.role === 'member',
  addMember.error?.message ?? `role=${String(addMember.data?.role)}`,
);

// C is a plain member: every write attempt must fail or touch zero rows.
const cElevateOwner = await userC.client
  .from('organization_members')
  .update({ role: 'owner' })
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userC.user.id)
  .select('role');
check(
  "a member cannot UPDATE their own role to 'owner'",
  (cElevateOwner.data ?? []).length === 0,
  cElevateOwner.error?.message ?? `rows=${(cElevateOwner.data ?? []).length}`,
);

const cRoleAfterElevate = await userC.client
  .from('organization_members')
  .select('role')
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userC.user.id)
  .maybeSingle();
check(
  'user C role is still member after the escalation attempt',
  cRoleAfterElevate.data?.role === 'member',
  `role=${String(cRoleAfterElevate.data?.role)}`,
);

const cInsertMember = await userC.client
  .from('organization_members')
  .insert({ organization_id: orgAcme.id, user_id: userB.user.id, role: 'member' });
check(
  'a member cannot INSERT new memberships',
  cInsertMember.error !== null,
  cInsertMember.error?.message ?? 'insert unexpectedly succeeded',
);

const cUpdateOrg = await userC.client
  .from('organizations')
  .update({ name: 'Renamed by C' })
  .eq('id', orgAcme.id)
  .select('id');
check(
  'a member cannot UPDATE the organization',
  cUpdateOrg.error === null && (cUpdateOrg.data ?? []).length === 0,
  cUpdateOrg.error?.message ?? `rows=${(cUpdateOrg.data ?? []).length}`,
);

const cDeleteOwner = await userC.client
  .from('organization_members')
  .delete()
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userA.user.id)
  .select('id');
const aStillOwner = await userA.client
  .from('organization_members')
  .select('role')
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userA.user.id)
  .maybeSingle();
check(
  "a member cannot DELETE the owner's membership",
  (cDeleteOwner.data ?? []).length === 0 && aStillOwner.data?.role === 'owner',
  cDeleteOwner.error?.message ?? `rows=${(cDeleteOwner.data ?? []).length}`,
);

// Owner promotes C to admin; admins manage members but never ownership.
const promoteC = await userA.client
  .from('organization_members')
  .update({ role: 'admin' })
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userC.user.id)
  .select('role')
  .single();
check(
  'owner can promote user C to admin',
  promoteC.error === null && promoteC.data?.role === 'admin',
  promoteC.error?.message ?? `role=${String(promoteC.data?.role)}`,
);

const adminRenameOrg = await userC.client
  .from('organizations')
  .update({ name: 'Acme Test' })
  .eq('id', orgAcme.id)
  .select('name')
  .single();
check(
  'admin can UPDATE the organization',
  adminRenameOrg.error === null && adminRenameOrg.data?.name === 'Acme Test',
  adminRenameOrg.error?.message ?? `name=${String(adminRenameOrg.data?.name)}`,
);

const adminSelfPromote = await userC.client
  .from('organization_members')
  .update({ role: 'owner' })
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userC.user.id)
  .select('role');
check(
  'an admin cannot promote themselves to owner',
  adminSelfPromote.error !== null && (adminSelfPromote.data ?? []).length === 0,
  adminSelfPromote.error?.message ?? `rows=${(adminSelfPromote.data ?? []).length}`,
);

const adminDemoteOwner = await userC.client
  .from('organization_members')
  .update({ role: 'member' })
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userA.user.id)
  .select('role');
check(
  'an admin cannot demote an owner',
  adminDemoteOwner.error !== null && (adminDemoteOwner.data ?? []).length === 0,
  adminDemoteOwner.error?.message ?? `rows=${(adminDemoteOwner.data ?? []).length}`,
);

const adminDeleteOwner = await userC.client
  .from('organization_members')
  .delete()
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userA.user.id)
  .select('id');
check(
  'an admin cannot remove an owner',
  adminDeleteOwner.error !== null && (adminDeleteOwner.data ?? []).length === 0,
  adminDeleteOwner.error?.message ?? `rows=${(adminDeleteOwner.data ?? []).length}`,
);

const adminGrantOwner = await userC.client
  .from('organization_members')
  .insert({ organization_id: orgAcme.id, user_id: userB.user.id, role: 'owner' });
check(
  "an admin cannot add a member with the 'owner' role",
  adminGrantOwner.error !== null,
  adminGrantOwner.error?.message ?? 'insert unexpectedly succeeded',
);

const adminAddMember = await userC.client
  .from('organization_members')
  .insert({ organization_id: orgAcme.id, user_id: userB.user.id, role: 'member' })
  .select('role')
  .single();
check(
  'admin can add a regular member',
  adminAddMember.error === null && adminAddMember.data?.role === 'member',
  adminAddMember.error?.message ?? `role=${String(adminAddMember.data?.role)}`,
);

const adminRemoveMember = await userC.client
  .from('organization_members')
  .delete()
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userB.user.id)
  .select('id');
check(
  'admin can remove a regular member',
  adminRemoveMember.error === null && (adminRemoveMember.data ?? []).length === 1,
  adminRemoveMember.error?.message ?? `rows=${(adminRemoveMember.data ?? []).length}`,
);

// Last-owner protection.
const ownerSelfDemote = await userA.client
  .from('organization_members')
  .update({ role: 'member' })
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userA.user.id)
  .select('role');
check(
  'the last owner cannot demote themselves',
  ownerSelfDemote.error !== null && (ownerSelfDemote.data ?? []).length === 0,
  ownerSelfDemote.error?.message ?? `rows=${(ownerSelfDemote.data ?? []).length}`,
);

const ownerSelfDelete = await userA.client
  .from('organization_members')
  .delete()
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userA.user.id)
  .select('id');
const ownerRowAfterDelete = await userA.client
  .from('organization_members')
  .select('role')
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userA.user.id)
  .maybeSingle();
check(
  'the last owner cannot delete their own membership',
  ownerSelfDelete.error !== null && ownerRowAfterDelete.data?.role === 'owner',
  ownerSelfDelete.error?.message ?? `rows=${(ownerSelfDelete.data ?? []).length}`,
);

// With two owners, an owner may step down.
const promoteCToOwner = await userA.client
  .from('organization_members')
  .update({ role: 'owner' })
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userC.user.id)
  .select('role')
  .single();
check(
  'owner can promote an admin to a second owner',
  promoteCToOwner.error === null && promoteCToOwner.data?.role === 'owner',
  promoteCToOwner.error?.message ?? `role=${String(promoteCToOwner.data?.role)}`,
);

const cStepDown = await userC.client
  .from('organization_members')
  .update({ role: 'admin' })
  .eq('organization_id', orgAcme.id)
  .eq('user_id', userC.user.id)
  .select('role')
  .single();
check(
  'an owner can step down when another owner remains',
  cStepDown.error === null && cStepDown.data?.role === 'admin',
  cStepDown.error?.message ?? `role=${String(cStepDown.data?.role)}`,
);

const deleteOrg = await userA.client
  .from('organizations')
  .delete()
  .eq('id', orgAcme.id)
  .select('id');
check(
  'authenticated users cannot DELETE an organization directly',
  (deleteOrg.data ?? []).length === 0,
  deleteOrg.error?.message ?? `rows=${(deleteOrg.data ?? []).length}`,
);

// ---------------------------------------------------------------------------
// 4. Invitations
// ---------------------------------------------------------------------------
const inviteToAcme = await userA.client
  .from('invitations')
  .insert({
    organization_id: orgAcme.id,
    email: `invitee-${runId}@example.test`,
    role: 'member',
    invited_by: userA.user.id,
  })
  .select('*')
  .single();
check(
  'owner can create an invitation with a random token and 7-day expiry',
  inviteToAcme.error === null &&
    /^[0-9a-f]{64}$/.test(inviteToAcme.data?.token ?? '') &&
    inviteToAcme.data?.accepted_at === null &&
    typeof inviteToAcme.data?.expires_at === 'string',
  inviteToAcme.error?.message ?? `tokenLength=${inviteToAcme.data?.token?.length ?? 0}`,
);

const duplicateInvite = await userA.client.from('invitations').insert({
  organization_id: orgAcme.id,
  email: `invitee-${runId}@example.test`,
  role: 'member',
  invited_by: userA.user.id,
});
check(
  'only one pending invitation per organization and email is allowed',
  duplicateInvite.error !== null,
  duplicateInvite.error?.message ?? 'duplicate insert unexpectedly succeeded',
);

const spoofInviter = await userA.client.from('invitations').insert({
  organization_id: orgAcme.id,
  email: `spoof-${runId}@example.test`,
  role: 'member',
  invited_by: userB.user.id,
});
check(
  'an inviter cannot be spoofed (invited_by must equal the acting user)',
  spoofInviter.error !== null,
  spoofInviter.error?.message ?? 'insert unexpectedly succeeded',
);

const inviteIntoOther = await userB.client.from('invitations').insert({
  organization_id: orgAcme.id,
  email: `outsider-${runId}@example.test`,
  role: 'member',
  invited_by: userB.user.id,
});
check(
  "a non-admin cannot INSERT invitations into another user's organization",
  inviteIntoOther.error !== null,
  inviteIntoOther.error?.message ?? 'insert unexpectedly succeeded',
);

// User A's own invitation in A's personal organization.
const inviteForA = await userA.client
  .from('invitations')
  .insert({
    organization_id: personalA.id,
    email: userA.email,
    role: 'member',
    invited_by: userA.user.id,
  })
  .select('*')
  .single();
const aSeesOwnInvite = await userA.client
  .from('invitations')
  .select('*')
  .eq('organization_id', personalA.id);
const bSeesAInvite = await userB.client
  .from('invitations')
  .select('*')
  .eq('organization_id', personalA.id);
const cSeesAInvite = await userC.client
  .from('invitations')
  .select('*')
  .eq('organization_id', personalA.id);
check(
  "user A can SELECT their own invitation, user B cannot see user A's invitation",
  inviteForA.error === null &&
    aSeesOwnInvite.error === null &&
    (aSeesOwnInvite.data ?? []).length === 1 &&
    (bSeesAInvite.data ?? []).length === 0 &&
    (cSeesAInvite.data ?? []).length === 0,
  `A=${(aSeesOwnInvite.data ?? []).length} B=${(bSeesAInvite.data ?? []).length} C=${(cSeesAInvite.data ?? []).length}`,
);

// User B (owner of B's personal org) invites user C by email.
const inviteCToB = await userB.client
  .from('invitations')
  .insert({
    organization_id: personalB.id,
    email: userC.email,
    role: 'member',
    invited_by: userB.user.id,
  })
  .select('*')
  .single();
check(
  'owner B can create an invitation for user C',
  inviteCToB.error === null && inviteCToB.data?.id !== undefined,
  inviteCToB.error?.message ?? 'created',
);

const cSeesOwnInvite = await userC.client
  .from('invitations')
  .select('*')
  .eq('organization_id', personalB.id);
check(
  'invitee C can SELECT the invitation addressed to their email',
  cSeesOwnInvite.error === null && (cSeesOwnInvite.data ?? []).length === 1,
  cSeesOwnInvite.error?.message ?? `rows=${(cSeesOwnInvite.data ?? []).length}`,
);

// Invitee cannot upgrade the invited role while accepting.
const cUpgradeInvite = await userC.client
  .from('invitations')
  .update({ role: 'admin' })
  .eq('id', inviteCToB.data.id)
  .select('role');
check(
  'invitee cannot change the role on their invitation',
  cUpgradeInvite.error !== null || (cUpgradeInvite.data ?? []).length === 0,
  cUpgradeInvite.error?.message ?? `rows=${(cUpgradeInvite.data ?? []).length}`,
);

const cAcceptInvite = await userC.client
  .from('invitations')
  .update({ accepted_at: new Date().toISOString() })
  .eq('id', inviteCToB.data.id)
  .select('accepted_at')
  .single();
check(
  'invitee can accept a pending invitation',
  cAcceptInvite.error === null && cAcceptInvite.data?.accepted_at !== null,
  cAcceptInvite.error?.message ?? `accepted=${String(cAcceptInvite.data?.accepted_at !== null)}`,
);

const inviteAfterAccept = await userC.client
  .from('invitations')
  .update({ role: 'admin' })
  .eq('id', inviteCToB.data.id)
  .select('role');
const inviteRoleCheck = await userB.client
  .from('invitations')
  .select('role')
  .eq('id', inviteCToB.data.id)
  .single();
check(
  'an accepted invitation can no longer be changed by the invitee',
  (inviteAfterAccept.data ?? []).length === 0 && inviteRoleCheck.data?.role === 'member',
  inviteAfterAccept.error?.message ?? `rows=${(inviteAfterAccept.data ?? []).length}`,
);

const reinviteAfterAccept = await userB.client.from('invitations').insert({
  organization_id: personalB.id,
  email: userC.email,
  role: 'member',
  invited_by: userB.user.id,
});
check(
  'a new invitation is allowed once the previous one was accepted',
  reinviteAfterAccept.error === null,
  reinviteAfterAccept.error?.message ?? 'created',
);

// ---------------------------------------------------------------------------
// 5. platform_admins is unreachable for authenticated and anon
// ---------------------------------------------------------------------------
const adminRead = await userA.client.from('platform_admins').select('*');
check(
  'authenticated user cannot SELECT from platform_admins',
  adminRead.error !== null && adminRead.data === null,
  adminRead.error?.message ?? 'query unexpectedly succeeded',
);

const adminWrite = await userA.client.from('platform_admins').insert({ user_id: userA.user.id });
check(
  'authenticated user cannot INSERT into platform_admins',
  adminWrite.error !== null,
  adminWrite.error?.message ?? 'insert unexpectedly succeeded',
);

const anonymousClient = createUserClient();
const anonReadAdmins = await anonymousClient.from('platform_admins').select('*');
check(
  'anonymous client cannot SELECT from platform_admins',
  anonReadAdmins.error !== null && anonReadAdmins.data === null,
  anonReadAdmins.error?.message ?? 'query unexpectedly succeeded',
);

// ---------------------------------------------------------------------------
// 6. Trigger/provisioning functions are not callable via RPC by users
// ---------------------------------------------------------------------------
const rpcProvision = await userA.client.rpc('ensure_personal_organization', {
  target_user_id: userA.user.id,
  user_email: userA.email,
  user_full_name: null,
});
check(
  'authenticated users cannot execute ensure_personal_organization via RPC',
  rpcProvision.error !== null,
  rpcProvision.error?.message ?? 'rpc unexpectedly succeeded',
);

// ---------------------------------------------------------------------------
// 7. accept_invitation RPC, invitation preview and member listing
// ---------------------------------------------------------------------------
const inviteA = await userB.client
  .from('invitations')
  .insert({
    organization_id: personalB.id,
    email: userA.email,
    role: 'member',
    invited_by: userB.user.id,
  })
  .select('*')
  .single();
check(
  'owner B can invite user A into their organization',
  inviteA.error === null && typeof inviteA.data?.token === 'string',
  inviteA.error?.message ?? 'created',
);

const previewBeforeAccept = await userC.client.rpc('get_invitation_preview', {
  p_token: inviteA.data.token,
});
check(
  'invitation preview returns the organization and role for a token',
  previewBeforeAccept.error === null &&
    previewBeforeAccept.data?.[0]?.organization_id === personalB.id &&
    previewBeforeAccept.data?.[0]?.role === 'member' &&
    previewBeforeAccept.data?.[0]?.is_member === false,
  previewBeforeAccept.error?.message ??
    `orgMatch=${String(previewBeforeAccept.data?.[0]?.organization_id === personalB.id)}`,
);

const previewUnknown = await anonymousClient.rpc('get_invitation_preview', {
  p_token: '0'.repeat(64),
});
check(
  'invitation preview returns nothing for an unknown token',
  previewUnknown.error === null && (previewUnknown.data ?? []).length === 0,
  previewUnknown.error?.message ?? `rows=${(previewUnknown.data ?? []).length}`,
);

const wrongUserAccept = await userC.client.rpc('accept_invitation', {
  p_token: inviteA.data.token,
});
check(
  'accept_invitation rejects a caller whose email does not match the invitation',
  wrongUserAccept.error !== null && /different email/i.test(wrongUserAccept.error.message),
  wrongUserAccept.error?.message ?? 'unexpectedly accepted',
);

const invalidTokenAccept = await userA.client.rpc('accept_invitation', {
  p_token: '0'.repeat(64),
});
check(
  'accept_invitation rejects an unknown token',
  invalidTokenAccept.error !== null && /not found/i.test(invalidTokenAccept.error.message),
  invalidTokenAccept.error?.message ?? 'unexpectedly accepted',
);

const validAccept = await userA.client.rpc('accept_invitation', {
  p_token: inviteA.data.token,
});
check(
  'accept_invitation accepts a valid token for the matching user',
  validAccept.error === null && validAccept.data === personalB.id,
  validAccept.error?.message ?? `org=${String(validAccept.data)}`,
);

const membershipInB = await userA.client
  .from('organization_members')
  .select('role')
  .eq('organization_id', personalB.id)
  .eq('user_id', userA.user.id)
  .maybeSingle();
check(
  'accept_invitation created the membership row with the invited role',
  membershipInB.error === null && membershipInB.data?.role === 'member',
  membershipInB.error?.message ?? `role=${String(membershipInB.data?.role)}`,
);

const acceptedOrgVisible = await userA.client
  .from('organizations')
  .select('id')
  .eq('id', personalB.id);
check(
  'accepted user can now SELECT the joined organization',
  acceptedOrgVisible.error === null && (acceptedOrgVisible.data ?? []).length === 1,
  acceptedOrgVisible.error?.message ?? `rows=${(acceptedOrgVisible.data ?? []).length}`,
);

const previewAfterAccept = await userA.client.rpc('get_invitation_preview', {
  p_token: inviteA.data.token,
});
check(
  'invitation preview reports the accepted user as a member',
  previewAfterAccept.error === null &&
    previewAfterAccept.data?.[0]?.is_member === true &&
    previewAfterAccept.data?.[0]?.accepted_at !== null,
  previewAfterAccept.error?.message ??
    `isMember=${String(previewAfterAccept.data?.[0]?.is_member)}`,
);

const alreadyAccepted = await userA.client.rpc('accept_invitation', {
  p_token: inviteA.data.token,
});
check(
  'accept_invitation rejects an already accepted token',
  alreadyAccepted.error !== null && /already been accepted/i.test(alreadyAccepted.error.message),
  alreadyAccepted.error?.message ?? 'unexpectedly accepted twice',
);

// The pending re-invitation B created for C earlier is reused for the expiry test.
const pendingForC = await userB.client
  .from('invitations')
  .select('*')
  .eq('organization_id', personalB.id)
  .eq('email', userC.email)
  .is('accepted_at', null)
  .single();
const expireInvitation = await userB.client
  .from('invitations')
  .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
  .eq('id', pendingForC.data.id)
  .select('id');
check(
  'owner can update an invitation expiry (for the expiry test)',
  pendingForC.error === null && expireInvitation.error === null,
  pendingForC.error?.message ?? expireInvitation.error?.message ?? 'updated',
);

const expiredAccept = await userC.client.rpc('accept_invitation', {
  p_token: pendingForC.data.token,
});
check(
  'accept_invitation rejects an expired token',
  expiredAccept.error !== null && /expired/i.test(expiredAccept.error.message),
  expiredAccept.error?.message ?? 'unexpectedly accepted',
);

const cMembershipInB = await userB.client
  .from('organization_members')
  .select('id')
  .eq('organization_id', personalB.id)
  .eq('user_id', userC.user.id);
check(
  'expired invitation did not create a membership row for user C',
  cMembershipInB.error === null && (cMembershipInB.data ?? []).length === 0,
  cMembershipInB.error?.message ?? `rows=${(cMembershipInB.data ?? []).length}`,
);

const membersAsA = await userA.client.rpc('list_organization_members', {
  p_org_id: personalB.id,
});
const listedEmails = (membersAsA.data ?? []).map((member) => member.email);
check(
  'list_organization_members returns profile emails and roles to members',
  membersAsA.error === null &&
    (membersAsA.data ?? []).length === 2 &&
    listedEmails.includes(userA.email) &&
    listedEmails.includes(userB.email),
  membersAsA.error?.message ?? `rows=${(membersAsA.data ?? []).length}`,
);

const membersAsC = await userC.client.rpc('list_organization_members', {
  p_org_id: personalB.id,
});
check(
  'list_organization_members rejects callers who are not members',
  membersAsC.error !== null,
  membersAsC.error?.message ?? 'query unexpectedly succeeded',
);

// ---------------------------------------------------------------------------
// 8. Plans, plan limits and audit logs (Step 2.4)
// ---------------------------------------------------------------------------
const PLAN_IDS = ['free', 'starter', 'pro', 'business'];

const plansAuth = await userA.client.from('plans').select('*').order('sort_order');
const plansAnon = await createUserClient().from('plans').select('id');
check(
  'authenticated users can SELECT the seeded plans',
  plansAuth.error === null &&
    (plansAuth.data ?? []).length === 4 &&
    PLAN_IDS.every((id) => (plansAuth.data ?? []).some((plan) => plan.id === id)),
  plansAuth.error?.message ?? `rows=${(plansAuth.data ?? []).length}`,
);
check(
  'anonymous users can SELECT plans (public reference data)',
  plansAnon.error === null && (plansAnon.data ?? []).length === 4,
  plansAnon.error?.message ?? `rows=${(plansAnon.data ?? []).length}`,
);

const limitsAuth = await userA.client.from('plan_limits').select('*');
const limitsAnon = await createUserClient().from('plan_limits').select('*');
check(
  'authenticated users can SELECT plan_limits',
  limitsAuth.error === null && (limitsAuth.data ?? []).length === 20,
  limitsAuth.error?.message ?? `rows=${(limitsAuth.data ?? []).length}`,
);
check(
  'anonymous users can SELECT plan_limits (public reference data)',
  limitsAnon.error === null && (limitsAnon.data ?? []).length === 20,
  limitsAnon.error?.message ?? `rows=${(limitsAnon.data ?? []).length}`,
);

const planInsert = await userA.client.from('plans').insert({ id: 'hacked-plan', name: 'Hacked' });
const planUpdate = await userA.client
  .from('plans')
  .update({ name: 'Hacked' })
  .eq('id', 'free')
  .select('id');
const planDelete = await userA.client.from('plans').delete().eq('id', 'free').select('id');
check(
  'authenticated users cannot INSERT/UPDATE/DELETE plans',
  planInsert.error !== null && planUpdate.error !== null && planDelete.error !== null,
  planInsert.error?.message ??
    planUpdate.error?.message ??
    planDelete.error?.message ??
    'unexpected success',
);

const limitInsert = await userA.client
  .from('plan_limits')
  .insert({ plan_id: 'free', limit_key: 'hacked', limit_value: 99 });
const limitUpdate = await userA.client
  .from('plan_limits')
  .update({ limit_value: 99 })
  .eq('plan_id', 'free')
  .eq('limit_key', 'subdomains')
  .select('limit_key');
const limitDelete = await userA.client
  .from('plan_limits')
  .delete()
  .eq('plan_id', 'free')
  .eq('limit_key', 'subdomains')
  .select('limit_key');
check(
  'authenticated users cannot INSERT/UPDATE/DELETE plan_limits',
  limitInsert.error !== null && limitUpdate.error !== null && limitDelete.error !== null,
  limitInsert.error?.message ??
    limitUpdate.error?.message ??
    limitDelete.error?.message ??
    'unexpected success',
);

// Existing organizations backfilled to 'free' (checked before any plan change below).
const totalOrganizations = sql('select count(*) from public.organizations;');
const nonFreeOrganizations = sql(
  "select count(*) from public.organizations where plan_id <> 'free';",
);
check(
  "existing organizations are backfilled with plan_id = 'free'",
  Number(totalOrganizations) > 0 && nonFreeOrganizations === '0',
  `total=${totalOrganizations} nonFree=${nonFreeOrganizations}`,
);

const planOrgSlug = `plan-test-${runId}`;
const createPlanOrg = await userA.client
  .from('organizations')
  .insert({ name: 'Plan Test Org', slug: planOrgSlug });
const fetchPlanOrg = await userA.client
  .from('organizations')
  .select('*')
  .eq('slug', planOrgSlug)
  .maybeSingle();
const planOrg = fetchPlanOrg.data;
check(
  "a new organization gets plan_id = 'free', plan_started_at set and plan_expires_at null",
  createPlanOrg.error === null &&
    fetchPlanOrg.error === null &&
    planOrg !== null &&
    planOrg.plan_id === 'free' &&
    typeof planOrg.plan_started_at === 'string' &&
    planOrg.plan_expires_at === null,
  createPlanOrg.error?.message ?? fetchPlanOrg.error?.message ?? `plan=${String(planOrg?.plan_id)}`,
);

const orgCreatedAudit = await userA.client
  .from('audit_logs')
  .select('*')
  .eq('organization_id', planOrg.id)
  .eq('action', 'organization.created');
const orgCreatedRow = (orgCreatedAudit.data ?? [])[0];
check(
  "creating an organization writes an 'organization.created' audit row visible to the owner",
  orgCreatedAudit.error === null &&
    (orgCreatedAudit.data ?? []).length === 1 &&
    orgCreatedRow?.actor_user_id === userA.user.id &&
    orgCreatedRow?.target_type === 'organization' &&
    orgCreatedRow?.target_id === planOrg.id,
  orgCreatedAudit.error?.message ?? `rows=${(orgCreatedAudit.data ?? []).length}`,
);
check(
  'organization.created metadata is structured and contains no email or token',
  orgCreatedRow?.metadata?.plan_id === 'free' &&
    orgCreatedRow?.metadata?.is_personal === false &&
    !JSON.stringify(orgCreatedRow?.metadata ?? {}).includes('@'),
  JSON.stringify(orgCreatedRow?.metadata ?? {}),
);

// Plan limit checks (free plan).
const freeLimitZero = await userA.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'subdomains',
  p_current_count: 0,
});
const freeLimitOne = await userA.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'subdomains',
  p_current_count: 1,
});
const freeLimitTwo = await userA.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'subdomains',
  p_current_count: 2,
});
check(
  'check_plan_limit enforces the free subdomains limit (0 < 1 true, 1 and 2 false)',
  freeLimitZero.error === null &&
    freeLimitZero.data === true &&
    freeLimitOne.error === null &&
    freeLimitOne.data === false &&
    freeLimitTwo.error === null &&
    freeLimitTwo.data === false,
  `${String(freeLimitZero.data)}/${String(freeLimitOne.data)}/${String(freeLimitTwo.data)}`,
);

const zeroCustomDomains = await userA.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'custom_domains',
  p_current_count: 0,
});
check(
  'check_plan_limit respects a zero limit (free custom_domains = 0)',
  zeroCustomDomains.error === null && zeroCustomDomains.data === false,
  zeroCustomDomains.error?.message ?? `result=${String(zeroCustomDomains.data)}`,
);

const seedExpectations = {
  free: {
    subdomains: 1,
    websites: 1,
    storage_mb: 100,
    deployments_per_month: 5,
    custom_domains: 0,
  },
  starter: {
    subdomains: 3,
    websites: 3,
    storage_mb: 1000,
    deployments_per_month: 30,
    custom_domains: 1,
  },
  pro: {
    subdomains: 10,
    websites: 10,
    storage_mb: 5000,
    deployments_per_month: 200,
    custom_domains: 5,
  },
  business: {
    subdomains: -1,
    websites: -1,
    storage_mb: 50000,
    deployments_per_month: -1,
    custom_domains: -1,
  },
};

async function readPlanLimits(orgId, client) {
  const actual = {};
  for (const key of Object.keys(seedExpectations.free)) {
    const response = await client.rpc('get_plan_limit', {
      p_org_id: orgId,
      p_limit_key: key,
    });
    actual[key] = response.error === null ? response.data : `error:${response.error.message}`;
  }
  return actual;
}

const freeActual = await readPlanLimits(planOrg.id, userA.client);
check(
  'get_plan_limit returns the seeded free plan values for every limit key',
  JSON.stringify(freeActual) === JSON.stringify(seedExpectations.free),
  JSON.stringify(freeActual),
);

const unknownLimitKey = await userA.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'not_a_real_limit',
  p_current_count: 0,
});
const unknownGetLimitKey = await userA.client.rpc('get_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'not_a_real_limit',
});
check(
  'check_plan_limit and get_plan_limit raise a configuration error for an unknown limit key',
  unknownLimitKey.error !== null &&
    /unknown plan limit key/i.test(unknownLimitKey.error.message) &&
    unknownGetLimitKey.error !== null,
  unknownLimitKey.error?.message ?? 'unexpected success',
);

// user B is not a member of the plan test organization.
const nonMemberCheckLimit = await userB.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'subdomains',
  p_current_count: 0,
});
const nonMemberGetLimit = await userB.client.rpc('get_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'subdomains',
});
check(
  'non-members cannot call check_plan_limit or get_plan_limit for an organization',
  nonMemberCheckLimit.error !== null &&
    /permission/i.test(nonMemberCheckLimit.error.message) &&
    nonMemberGetLimit.error !== null,
  nonMemberCheckLimit.error?.message ?? 'unexpected success',
);

const selfUpgrade = await userA.client
  .from('organizations')
  .update({ plan_id: 'business' })
  .eq('id', planOrg.id)
  .select('id');
const selfExpiry = await userA.client
  .from('organizations')
  .update({ plan_expires_at: new Date(Date.now() + 86_400_000).toISOString() })
  .eq('id', planOrg.id)
  .select('id');
const planAfterAttempts = await userA.client
  .from('organizations')
  .select('plan_id, plan_expires_at')
  .eq('id', planOrg.id)
  .maybeSingle();
check(
  'authenticated users cannot change plan_id or plan_expires_at on their organization',
  selfUpgrade.error !== null &&
    selfExpiry.error !== null &&
    planAfterAttempts.data?.plan_id === 'free' &&
    planAfterAttempts.data?.plan_expires_at === null,
  selfUpgrade.error?.message ?? selfExpiry.error?.message ?? 'unexpected success',
);

const paidPlanInsert = await userA.client.from('organizations').insert({
  name: 'Sneaky Paid Org',
  slug: `sneaky-paid-${runId}`,
  is_personal: false,
  plan_id: 'business',
});
check(
  'authenticated users cannot create an organization on a paid plan',
  paidPlanInsert.error !== null,
  paidPlanInsert.error?.message ?? 'unexpected success',
);

// Trusted SQL (postgres) assigns plans for testing the seeded limits; each change
// must produce a plan.changed audit row with from/to metadata and a NULL actor.
function setPlanForTest(planId) {
  sql(
    `update public.organizations set plan_id = ${sqlLiteral(planId)} where id = ${sqlLiteral(planOrg.id)};`,
  );
}

for (const planId of ['starter', 'pro', 'business']) {
  setPlanForTest(planId);
  const actual = await readPlanLimits(planOrg.id, userA.client);
  check(
    `get_plan_limit returns the seeded ${planId} plan values for every limit key`,
    JSON.stringify(actual) === JSON.stringify(seedExpectations[planId]),
    JSON.stringify(actual),
  );
}

const businessUnlimitedSubdomains = await userA.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'subdomains',
  p_current_count: 1_000_000,
});
const businessUnlimitedDeployments = await userA.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'deployments_per_month',
  p_current_count: 999_999,
});
const businessStorageAtLimit = await userA.client.rpc('check_plan_limit', {
  p_org_id: planOrg.id,
  p_limit_key: 'storage_mb',
  p_current_count: 50_000,
});
check(
  'check_plan_limit treats -1 as unlimited (business) and enforces capped keys',
  businessUnlimitedSubdomains.error === null &&
    businessUnlimitedSubdomains.data === true &&
    businessUnlimitedDeployments.error === null &&
    businessUnlimitedDeployments.data === true &&
    businessStorageAtLimit.error === null &&
    businessStorageAtLimit.data === false,
  `subdomains=${String(businessUnlimitedSubdomains.data)} storageAtLimit=${String(businessStorageAtLimit.data)}`,
);

const planChangedAudit = await userA.client
  .from('audit_logs')
  .select('*')
  .eq('organization_id', planOrg.id)
  .eq('action', 'plan.changed')
  .order('created_at', { ascending: true });
const planChangeRows = planChangedAudit.data ?? [];
const starterChangeRow = planChangeRows.find(
  (row) => row.metadata?.from === 'free' && row.metadata?.to === 'starter',
);
check(
  "plan changes are recorded in audit_logs as 'plan.changed' with from/to metadata and a null system actor",
  planChangedAudit.error === null &&
    planChangeRows.length === 3 &&
    starterChangeRow !== undefined &&
    starterChangeRow.actor_user_id === null &&
    starterChangeRow.target_type === 'plan' &&
    starterChangeRow.target_id === 'starter',
  planChangedAudit.error?.message ?? `rows=${planChangeRows.length}`,
);

// Restore the test organization to the free plan so repeated local runs start clean.
setPlanForTest('free');

// Audit logs: invitation/member actions.
const inviteCToPlanOrg = await userA.client
  .from('invitations')
  .insert({
    organization_id: planOrg.id,
    email: userC.email,
    role: 'member',
    invited_by: userA.user.id,
  })
  .select('*')
  .single();
check(
  'owner can invite user C into the plan test organization',
  inviteCToPlanOrg.error === null && inviteCToPlanOrg.data?.id !== undefined,
  inviteCToPlanOrg.error?.message ?? 'created',
);

const invitedAudit = await userA.client
  .from('audit_logs')
  .select('*')
  .eq('organization_id', planOrg.id)
  .eq('action', 'member.invited');
const invitedRow = (invitedAudit.data ?? [])[0];
const invitedMetadata = JSON.stringify(invitedRow?.metadata ?? {});
check(
  "inviting a member writes a 'member.invited' audit row",
  invitedAudit.error === null &&
    (invitedAudit.data ?? []).length === 1 &&
    invitedRow?.actor_user_id === userA.user.id &&
    invitedRow?.target_type === 'invitation' &&
    invitedRow?.target_id === inviteCToPlanOrg.data.id &&
    invitedRow?.metadata?.role === 'member',
  invitedAudit.error?.message ?? `rows=${(invitedAudit.data ?? []).length}`,
);
check(
  'member.invited audit metadata never contains the invitee email or token',
  !invitedMetadata.includes(userC.email) && !invitedMetadata.includes(inviteCToPlanOrg.data.token),
  invitedMetadata,
);

const acceptCIntoPlanOrg = await userC.client.rpc('accept_invitation', {
  p_token: inviteCToPlanOrg.data.token,
});
const acceptedAudit = await userA.client
  .from('audit_logs')
  .select('*')
  .eq('organization_id', planOrg.id)
  .eq('action', 'invitation.accepted');
const acceptedRow = (acceptedAudit.data ?? [])[0];
check(
  "accepting an invitation writes an 'invitation.accepted' audit row",
  acceptCIntoPlanOrg.error === null &&
    acceptedAudit.error === null &&
    (acceptedAudit.data ?? []).length === 1 &&
    acceptedRow?.actor_user_id === userC.user.id &&
    acceptedRow?.target_type === 'invitation' &&
    acceptedRow?.target_id === inviteCToPlanOrg.data.id &&
    !JSON.stringify(acceptedRow?.metadata ?? {}).includes(userC.email),
  acceptedAudit.error?.message ?? `rows=${(acceptedAudit.data ?? []).length}`,
);

const inviteToRevoke = await userA.client
  .from('invitations')
  .insert({
    organization_id: planOrg.id,
    email: `revoked-${runId}@example.test`,
    role: 'admin',
    invited_by: userA.user.id,
  })
  .select('*')
  .single();
const revokePlanInvite = await userA.client
  .from('invitations')
  .delete()
  .eq('id', inviteToRevoke.data.id)
  .select('id');
check(
  'owner can revoke a pending invitation',
  inviteToRevoke.error === null &&
    revokePlanInvite.error === null &&
    (revokePlanInvite.data ?? []).length === 1,
  revokePlanInvite.error?.message ?? `rows=${(revokePlanInvite.data ?? []).length}`,
);
const revokedAudit = await userA.client
  .from('audit_logs')
  .select('*')
  .eq('organization_id', planOrg.id)
  .eq('action', 'invitation.revoked');
const revokedRow = (revokedAudit.data ?? [])[0];
const revokedMetadata = JSON.stringify(revokedRow?.metadata ?? {});
check(
  "revoking an invitation writes an 'invitation.revoked' audit row",
  revokedAudit.error === null &&
    (revokedAudit.data ?? []).length === 1 &&
    revokedRow?.actor_user_id === userA.user.id &&
    revokedRow?.target_id === inviteToRevoke.data.id &&
    revokedRow?.metadata?.role === 'admin',
  revokedAudit.error?.message ?? `rows=${(revokedAudit.data ?? []).length}`,
);
check(
  'invitation.revoked audit metadata never contains the invitee email or token',
  !revokedMetadata.includes(inviteToRevoke.data.email) &&
    !revokedMetadata.includes(inviteToRevoke.data.token),
  revokedMetadata,
);

const promoteCInPlanOrg = await userA.client
  .from('organization_members')
  .update({ role: 'admin' })
  .eq('organization_id', planOrg.id)
  .eq('user_id', userC.user.id)
  .select('role')
  .single();
check(
  'owner can promote user C to admin in the plan test organization',
  promoteCInPlanOrg.error === null && promoteCInPlanOrg.data?.role === 'admin',
  promoteCInPlanOrg.error?.message ?? `role=${String(promoteCInPlanOrg.data?.role)}`,
);
const roleChangedAudit = await userA.client
  .from('audit_logs')
  .select('*')
  .eq('organization_id', planOrg.id)
  .eq('action', 'member.role_changed');
const roleChangedRow = (roleChangedAudit.data ?? [])[0];
check(
  "changing a member role writes a 'member.role_changed' audit row with from/to metadata",
  roleChangedAudit.error === null &&
    (roleChangedAudit.data ?? []).length === 1 &&
    roleChangedRow?.actor_user_id === userA.user.id &&
    roleChangedRow?.target_type === 'member' &&
    roleChangedRow?.target_id === userC.user.id &&
    roleChangedRow?.metadata?.from === 'member' &&
    roleChangedRow?.metadata?.to === 'admin',
  roleChangedAudit.error?.message ?? `rows=${(roleChangedAudit.data ?? []).length}`,
);

// Demote C back to a plain member to test audit-log read restrictions.
const demoteCToMember = await userA.client
  .from('organization_members')
  .update({ role: 'member' })
  .eq('organization_id', planOrg.id)
  .eq('user_id', userC.user.id)
  .select('role')
  .single();
const memberAuditRead = await userC.client
  .from('audit_logs')
  .select('id')
  .eq('organization_id', planOrg.id);
const nonMemberAuditRead = await userB.client
  .from('audit_logs')
  .select('id')
  .eq('organization_id', planOrg.id);
const ownerAuditRead = await userA.client
  .from('audit_logs')
  .select('id')
  .eq('organization_id', planOrg.id);
check(
  'a plain member cannot SELECT audit_logs rows for the organization',
  demoteCToMember.error === null &&
    memberAuditRead.error === null &&
    (memberAuditRead.data ?? []).length === 0,
  memberAuditRead.error?.message ?? `rows=${(memberAuditRead.data ?? []).length}`,
);
check(
  'a non-member cannot SELECT audit_logs rows for the organization',
  nonMemberAuditRead.error === null && (nonMemberAuditRead.data ?? []).length === 0,
  nonMemberAuditRead.error?.message ?? `rows=${(nonMemberAuditRead.data ?? []).length}`,
);
check(
  'an owner can SELECT audit_logs rows for their organization',
  ownerAuditRead.error === null && (ownerAuditRead.data ?? []).length > 0,
  ownerAuditRead.error?.message ?? `rows=${(ownerAuditRead.data ?? []).length}`,
);

const promoteCToAdminAgain = await userA.client
  .from('organization_members')
  .update({ role: 'admin' })
  .eq('organization_id', planOrg.id)
  .eq('user_id', userC.user.id)
  .select('role')
  .single();
const adminAuditRead = await userC.client
  .from('audit_logs')
  .select('id')
  .eq('organization_id', planOrg.id);
check(
  'an admin can SELECT audit_logs rows for their organization',
  promoteCToAdminAgain.error === null &&
    adminAuditRead.error === null &&
    (adminAuditRead.data ?? []).length > 0,
  adminAuditRead.error?.message ?? `rows=${(adminAuditRead.data ?? []).length}`,
);

const removeCFromPlanOrg = await userA.client
  .from('organization_members')
  .delete()
  .eq('organization_id', planOrg.id)
  .eq('user_id', userC.user.id)
  .select('id');
check(
  'owner can remove an admin member from the plan test organization',
  removeCFromPlanOrg.error === null && (removeCFromPlanOrg.data ?? []).length === 1,
  removeCFromPlanOrg.error?.message ?? `rows=${(removeCFromPlanOrg.data ?? []).length}`,
);
const memberRemovedAudit = await userA.client
  .from('audit_logs')
  .select('*')
  .eq('organization_id', planOrg.id)
  .eq('action', 'member.removed');
const memberRemovedRow = (memberRemovedAudit.data ?? [])[0];
check(
  "removing a member writes a 'member.removed' audit row",
  memberRemovedAudit.error === null &&
    (memberRemovedAudit.data ?? []).length === 1 &&
    memberRemovedRow?.actor_user_id === userA.user.id &&
    memberRemovedRow?.target_type === 'member' &&
    memberRemovedRow?.target_id === userC.user.id &&
    memberRemovedRow?.metadata?.role === 'admin',
  memberRemovedAudit.error?.message ?? `rows=${(memberRemovedAudit.data ?? []).length}`,
);

const auditDirectInsert = await userA.client
  .from('audit_logs')
  .insert({ organization_id: planOrg.id, action: 'hacked' });
const auditDirectUpdate = await userA.client
  .from('audit_logs')
  .update({ action: 'hacked' })
  .eq('organization_id', planOrg.id)
  .select('id');
const auditDirectDelete = await userA.client
  .from('audit_logs')
  .delete()
  .eq('organization_id', planOrg.id)
  .select('id');
check(
  'authenticated users cannot INSERT/UPDATE/DELETE audit_logs directly',
  auditDirectInsert.error !== null &&
    auditDirectUpdate.error !== null &&
    auditDirectDelete.error !== null,
  auditDirectInsert.error?.message ??
    auditDirectUpdate.error?.message ??
    auditDirectDelete.error?.message ??
    'unexpected success',
);

// ---------------------------------------------------------------------------
// 9. Sites and subdomains (Phase 4.1): RLS, plan limits, integrity and audit
// ---------------------------------------------------------------------------
const addBMember = await userA.client
  .from('organization_members')
  .insert({ organization_id: orgAcme.id, user_id: userB.user.id, role: 'member' })
  .select('role')
  .single();
check(
  'owner can re-add user B as a plain member for site checks',
  addBMember.error === null && addBMember.data?.role === 'member',
  addBMember.error?.message ?? `role=${String(addBMember.data?.role)}`,
);

// Negative checks run before the first site so the plan-limit trigger cannot
// mask the RLS/creator checks with "Plan limit reached".
const spoofSiteCreator = await userA.client.from('sites').insert({
  organization_id: orgAcme.id,
  name: 'Spoofed Site',
  slug: `spoof-${runId}`,
  created_by: userB.user.id,
});
check(
  'a site creator cannot be spoofed (created_by must equal the acting user)',
  spoofSiteCreator.error !== null,
  spoofSiteCreator.error?.message ?? 'insert unexpectedly succeeded',
);

const memberInsertSite = await userB.client.from('sites').insert({
  organization_id: orgAcme.id,
  name: 'Member Site',
  slug: `member-${runId}`,
});
check(
  'a plain member cannot INSERT a site',
  memberInsertSite.error !== null,
  memberInsertSite.error?.message ?? 'insert unexpectedly succeeded',
);

const siteSlug = `acme-${runId}`;
const createSite = await userA.client
  .from('sites')
  .insert({ organization_id: orgAcme.id, name: 'Acme Site', slug: siteSlug })
  .select('*')
  .single();
check(
  'owner can create a site in their organization',
  createSite.error === null &&
    createSite.data?.organization_id === orgAcme.id &&
    createSite.data?.status === 'draft' &&
    createSite.data?.created_by === userA.user.id,
  createSite.error?.message ?? `status=${String(createSite.data?.status)}`,
);

const memberReadSites = await userB.client
  .from('sites')
  .select('*')
  .eq('organization_id', orgAcme.id);
check(
  'a plain member can SELECT sites in their organization',
  memberReadSites.error === null && (memberReadSites.data ?? []).length === 1,
  memberReadSites.error?.message ?? `rows=${(memberReadSites.data ?? []).length}`,
);

const personalSite = await userA.client
  .from('sites')
  .insert({ organization_id: personalA.id, name: 'Personal Site', slug: `personal-${runId}` })
  .select('*')
  .single();
const crossTenantSites = await userB.client
  .from('sites')
  .select('*')
  .eq('organization_id', personalA.id);
check(
  "a non-member cannot SELECT another organization's sites",
  personalSite.error === null &&
    crossTenantSites.error === null &&
    (crossTenantSites.data ?? []).length === 0,
  crossTenantSites.error?.message ?? `rows=${(crossTenantSites.data ?? []).length}`,
);

const secondSite = await userA.client.from('sites').insert({
  organization_id: orgAcme.id,
  name: 'Second Site',
  slug: `second-${runId}`,
});
check(
  'the free plan sites limit is enforced by the database (second site rejected)',
  secondSite.error !== null && /Plan limit reached for websites/.test(secondSite.error.message),
  secondSite.error?.message ?? 'insert unexpectedly succeeded',
);

const adminRenameSite = await userC.client
  .from('sites')
  .update({ name: 'Acme Site Renamed' })
  .eq('id', createSite.data?.id ?? '')
  .select('name')
  .single();
check(
  'an admin can UPDATE a site in their organization',
  adminRenameSite.error === null && adminRenameSite.data?.name === 'Acme Site Renamed',
  adminRenameSite.error?.message ?? `name=${String(adminRenameSite.data?.name)}`,
);

const moveSite = await userA.client
  .from('sites')
  .update({ organization_id: personalA.id })
  .eq('id', createSite.data?.id ?? '')
  .select('organization_id');
check(
  'a site cannot be moved to another organization (trigger)',
  moveSite.error !== null || (moveSite.data ?? []).length === 0,
  moveSite.error?.message ?? `rows=${(moveSite.data ?? []).length}`,
);

const changeSiteCreator = await userA.client
  .from('sites')
  .update({ created_by: userC.user.id })
  .eq('id', createSite.data?.id ?? '')
  .select('created_by');
check(
  'a site creator cannot be changed (trigger)',
  changeSiteCreator.error !== null || (changeSiteCreator.data ?? []).length === 0,
  changeSiteCreator.error?.message ?? `rows=${(changeSiteCreator.data ?? []).length}`,
);

const deleteSiteDirectly = await userA.client
  .from('sites')
  .delete()
  .eq('id', createSite.data?.id ?? '')
  .select('id');
check(
  'authenticated users cannot DELETE a site directly (soft delete only)',
  deleteSiteDirectly.error !== null && (deleteSiteDirectly.data ?? []).length === 0,
  deleteSiteDirectly.error?.message ?? `rows=${(deleteSiteDirectly.data ?? []).length}`,
);

const subdomainLabel = `acme-${runId}`;

// Negative subdomain checks run before the first subdomain so the plan-limit
// trigger cannot mask the constraint/RLS checks.
const nestedSubdomain = await userA.client.from('subdomains').insert({
  site_id: createSite.data?.id,
  organization_id: orgAcme.id,
  label: 'bad.label',
  root_domain: 'sites.example.com',
});
check(
  'nested/invalid subdomain labels are rejected by the database',
  nestedSubdomain.error !== null && /subdomains_label_check/.test(nestedSubdomain.error.message),
  nestedSubdomain.error?.message ?? 'insert unexpectedly succeeded',
);

const memberInsertSubdomain = await userB.client.from('subdomains').insert({
  site_id: createSite.data?.id,
  organization_id: orgAcme.id,
  label: `member-${runId}`,
  root_domain: 'sites.example.com',
});
check(
  'a plain member cannot INSERT a subdomain',
  memberInsertSubdomain.error !== null,
  memberInsertSubdomain.error?.message ?? 'insert unexpectedly succeeded',
);

const reservedSubdomain = await userA.client.from('subdomains').insert({
  site_id: createSite.data?.id,
  organization_id: orgAcme.id,
  label: 'api',
  root_domain: 'sites.example.com',
});
check(
  'reserved infrastructure labels are rejected by the database',
  reservedSubdomain.error !== null &&
    /subdomains_label_check/.test(reservedSubdomain.error.message),
  reservedSubdomain.error?.message ?? 'insert unexpectedly succeeded',
);

const createSubdomain = await userA.client
  .from('subdomains')
  .insert({
    site_id: createSite.data?.id,
    organization_id: orgAcme.id,
    label: subdomainLabel,
    root_domain: 'sites.example.com',
    is_primary: true,
  })
  .select('*')
  .single();
check(
  'owner can reserve a one-level subdomain for a site',
  createSubdomain.error === null &&
    createSubdomain.data?.hostname === `${subdomainLabel}.sites.example.com` &&
    createSubdomain.data?.status === 'reserved' &&
    createSubdomain.data?.is_primary === true,
  createSubdomain.error?.message ?? `hostname=${String(createSubdomain.data?.hostname)}`,
);

const duplicateSubdomain = await userA.client.from('subdomains').insert({
  site_id: personalSite.data?.id,
  organization_id: personalA.id,
  label: subdomainLabel,
  root_domain: 'sites.example.com',
});
check(
  'a hostname cannot be reserved twice (global unique hostname)',
  duplicateSubdomain.error !== null,
  duplicateSubdomain.error?.message ?? 'insert unexpectedly succeeded',
);

const memberReadSubdomains = await userB.client
  .from('subdomains')
  .select('*')
  .eq('organization_id', orgAcme.id);
check(
  'a plain member can SELECT subdomains in their organization',
  memberReadSubdomains.error === null && (memberReadSubdomains.data ?? []).length === 1,
  memberReadSubdomains.error?.message ?? `rows=${(memberReadSubdomains.data ?? []).length}`,
);

const personalSubdomain = await userA.client
  .from('subdomains')
  .insert({
    site_id: personalSite.data?.id,
    organization_id: personalA.id,
    label: `personal-${runId}`,
    root_domain: 'sites.example.com',
  })
  .select('*')
  .single();
const crossTenantSubdomains = await userB.client
  .from('subdomains')
  .select('*')
  .eq('organization_id', personalA.id);
check(
  "a non-member cannot SELECT another organization's subdomains",
  personalSubdomain.error === null &&
    crossTenantSubdomains.error === null &&
    (crossTenantSubdomains.data ?? []).length === 0,
  crossTenantSubdomains.error?.message ?? `rows=${(crossTenantSubdomains.data ?? []).length}`,
);

const secondSubdomain = await userA.client.from('subdomains').insert({
  site_id: createSite.data?.id,
  organization_id: orgAcme.id,
  label: `second-${runId}`,
  root_domain: 'sites.example.com',
});
check(
  'the free plan subdomains limit is enforced by the database (second subdomain rejected)',
  secondSubdomain.error !== null &&
    /Plan limit reached for subdomains/.test(secondSubdomain.error.message),
  secondSubdomain.error?.message ?? 'insert unexpectedly succeeded',
);

const activateSubdomain = await userC.client
  .from('subdomains')
  .update({ status: 'active' })
  .eq('id', createSubdomain.data?.id ?? '')
  .select('status')
  .single();
check(
  'an admin can activate a subdomain',
  activateSubdomain.error === null && activateSubdomain.data?.status === 'active',
  activateSubdomain.error?.message ?? `status=${String(activateSubdomain.data?.status)}`,
);

const releaseSubdomain = await userA.client
  .from('subdomains')
  .update({ status: 'disabled' })
  .eq('id', createSubdomain.data?.id ?? '')
  .select('status')
  .single();
check(
  'an owner can release (disable) a subdomain',
  releaseSubdomain.error === null && releaseSubdomain.data?.status === 'disabled',
  releaseSubdomain.error?.message ?? `status=${String(releaseSubdomain.data?.status)}`,
);

const replacementSubdomain = await userA.client
  .from('subdomains')
  .insert({
    site_id: createSite.data?.id,
    organization_id: orgAcme.id,
    label: `replacement-${runId}`,
    root_domain: 'sites.example.com',
  })
  .select('*')
  .single();
check(
  'a released subdomain frees the plan slot for a replacement',
  replacementSubdomain.error === null && replacementSubdomain.data?.status === 'reserved',
  replacementSubdomain.error?.message ?? `status=${String(replacementSubdomain.data?.status)}`,
);

const publishSite = await userA.client
  .from('sites')
  .update({ status: 'published' })
  .eq('id', createSite.data?.id ?? '')
  .select('status')
  .single();
check(
  'an owner can publish a site',
  publishSite.error === null && publishSite.data?.status === 'published',
  publishSite.error?.message ?? `status=${String(publishSite.data?.status)}`,
);

const deleteSiteSoft = await userA.client
  .from('sites')
  .update({ status: 'deleted' })
  .eq('id', createSite.data?.id ?? '')
  .select('status')
  .single();
check(
  'an owner can soft-delete a site',
  deleteSiteSoft.error === null && deleteSiteSoft.data?.status === 'deleted',
  deleteSiteSoft.error?.message ?? `status=${String(deleteSiteSoft.data?.status)}`,
);

const siteAudit = await userA.client
  .from('audit_logs')
  .select('action, target_type, metadata')
  .eq('organization_id', orgAcme.id)
  .in('action', [
    'site.created',
    'site.updated',
    'site.deleted',
    'subdomain.created',
    'subdomain.released',
  ]);
const siteAuditActions = new Set((siteAudit.data ?? []).map((row) => row.action));
check(
  'site and subdomain changes write the expected audit actions',
  siteAudit.error === null &&
    siteAuditActions.has('site.created') &&
    siteAuditActions.has('site.updated') &&
    siteAuditActions.has('site.deleted') &&
    siteAuditActions.has('subdomain.created') &&
    siteAuditActions.has('subdomain.released'),
  siteAudit.error?.message ?? `actions=${[...siteAuditActions].sort().join(',')}`,
);

const siteAuditMetadataSafe = sql(
  `select count(*) from public.audit_logs where organization_id = ${sqlLiteral(orgAcme.id)} and (metadata::text like '%@%' or metadata::text ~ '[0-9a-f]{64}');`,
);
check(
  'site/subdomain audit metadata contains no email or token',
  siteAuditMetadataSafe === '0',
  `rows=${siteAuditMetadataSafe}`,
);

const unsafeAuditMetadata = sql(
  "select count(*) from public.audit_logs where metadata::text like '%@%' or metadata::text ~ '[0-9a-f]{64}';",
);
check(
  'no audit_logs metadata anywhere contains an email-like value or a 64-char hex token',
  unsafeAuditMetadata === '0',
  `rows=${unsafeAuditMetadata}`,
);

// Concurrency: the per-organization advisory lock must keep two concurrent
// inserts from both passing the plan-limit check. The creator's owner membership
// is added by an AFTER INSERT trigger, so organizations are created without
// RETURNING and fetched with a follow-up SELECT.
async function createOrgWithOwner(name, slug) {
  const inserted = await userA.client.from('organizations').insert({ name, slug });
  const lookedUp = await userA.client
    .from('organizations')
    .select('id')
    .eq('slug', slug)
    .maybeSingle();
  return { inserted, lookedUp };
}

const { inserted: createConcurrencyOrg, lookedUp: concurrencyOrg } = await createOrgWithOwner(
  'Concurrency Org',
  `conc-${runId}`,
);
const concResults = await Promise.all([
  userA.client
    .from('sites')
    .insert({
      organization_id: concurrencyOrg.data?.id,
      name: 'Concurrent Site A',
      slug: `conc-a-${runId}`,
    })
    .select('id')
    .single(),
  userA.client
    .from('sites')
    .insert({
      organization_id: concurrencyOrg.data?.id,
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
const concUnexpectedSiteError = concResults
  .map((result) => result.error?.message ?? '')
  .find((message) => message.length > 0 && !/Plan limit reached for websites/.test(message));
check(
  'concurrent site inserts cannot exceed the free plan website limit',
  createConcurrencyOrg.error === null &&
    concurrencyOrg.error === null &&
    concSuccesses.length === 1 &&
    concLimitErrors.length === 1 &&
    concSuccesses[0]?.data?.id !== undefined,
  `success=${concSuccesses.length} limit=${concLimitErrors.length} orgErr=${createConcurrencyOrg.error?.message ?? concurrencyOrg.error?.message ?? 'none'} otherErr=${concUnexpectedSiteError ?? 'none'}`,
);

const concSubdomainResults = await Promise.all([
  userA.client
    .from('subdomains')
    .insert({
      site_id: concSuccesses[0]?.data?.id,
      organization_id: concurrencyOrg.data?.id,
      label: `conc-sub-a-${runId}`,
      root_domain: 'sites.example.com',
    })
    .select('id')
    .single(),
  userA.client
    .from('subdomains')
    .insert({
      site_id: concSuccesses[0]?.data?.id,
      organization_id: concurrencyOrg.data?.id,
      label: `conc-sub-b-${runId}`,
      root_domain: 'sites.example.com',
    })
    .select('id')
    .single(),
]);
const concSubdomainSuccesses = concSubdomainResults.filter((result) => result.error === null);
const concSubdomainLimitErrors = concSubdomainResults.filter((result) =>
  /Plan limit reached for subdomains/.test(result.error?.message ?? ''),
);
const concUnexpectedSubdomainError = concSubdomainResults
  .map((result) => result.error?.message ?? '')
  .find((message) => message.length > 0 && !/Plan limit reached for subdomains/.test(message));
check(
  'concurrent subdomain inserts cannot exceed the free plan subdomains limit',
  concSubdomainSuccesses.length === 1 &&
    concSubdomainLimitErrors.length === 1 &&
    concSubdomainSuccesses[0]?.data?.id !== undefined,
  `success=${concSubdomainSuccesses.length} limit=${concSubdomainLimitErrors.length} otherErr=${concUnexpectedSubdomainError ?? 'none'}`,
);

// The lock is per organization, so concurrent inserts into two different
// fresh organizations (each with free-plan website capacity) must both succeed.
const { inserted: createCrossOrgA, lookedUp: crossOrgA } = await createOrgWithOwner(
  'Concurrency Org A',
  `conc-org-a-${runId}`,
);
const { inserted: createCrossOrgB, lookedUp: crossOrgB } = await createOrgWithOwner(
  'Concurrency Org B',
  `conc-org-b-${runId}`,
);
const crossOrgResults = await Promise.all([
  userA.client
    .from('sites')
    .insert({
      organization_id: crossOrgA.data?.id,
      name: 'Cross-org Site A',
      slug: `cross-a-${runId}`,
    })
    .select('id')
    .single(),
  userA.client
    .from('sites')
    .insert({
      organization_id: crossOrgB.data?.id,
      name: 'Cross-org Site B',
      slug: `cross-b-${runId}`,
    })
    .select('id')
    .single(),
]);
const crossOrgSuccesses = crossOrgResults.filter((result) => result.error === null);
const crossOrgOrgError = [
  createCrossOrgA.error,
  createCrossOrgB.error,
  crossOrgA.error,
  crossOrgB.error,
].find((error) => error !== null);
const crossOrgSiteError = crossOrgResults
  .map((result) => result.error?.message ?? '')
  .find((message) => message.length > 0);
check(
  'concurrent inserts in different organizations do not block each other',
  createCrossOrgA.error === null &&
    createCrossOrgB.error === null &&
    crossOrgA.error === null &&
    crossOrgB.error === null &&
    crossOrgSuccesses.length === 2 &&
    crossOrgResults.every((result) => result.data?.id !== undefined),
  `success=${crossOrgSuccesses.length} orgErr=${crossOrgOrgError?.message ?? 'none'} siteErr=${crossOrgSiteError ?? 'none'}`,
);

// Audit failure resilience: temporarily break the audit insert for member.invited
// with a CHECK constraint, create an invitation, and confirm it still succeeds.
const invitesBeforeProbe = await userA.client
  .from('audit_logs')
  .select('id')
  .eq('organization_id', planOrg.id)
  .eq('action', 'member.invited');
const invitedBeforeProbe = (invitesBeforeProbe.data ?? []).length;
sql('alter table public.audit_logs drop constraint if exists tmp_audit_failure_probe;');
sql(
  "alter table public.audit_logs add constraint tmp_audit_failure_probe check (action <> 'member.invited') not valid;",
);
let resilientInvite;
try {
  resilientInvite = await userA.client
    .from('invitations')
    .insert({
      organization_id: planOrg.id,
      email: `resilient-${runId}@example.test`,
      role: 'member',
      invited_by: userA.user.id,
    })
    .select('id')
    .single();
} finally {
  sql('alter table public.audit_logs drop constraint if exists tmp_audit_failure_probe;');
}
const invitesAfterFailedAudit = await userA.client
  .from('audit_logs')
  .select('id')
  .eq('organization_id', planOrg.id)
  .eq('action', 'member.invited');
check(
  'a failed audit log insert does not roll back the main operation (invitation still created)',
  resilientInvite !== null &&
    resilientInvite.error === null &&
    resilientInvite.data?.id !== undefined &&
    (invitesAfterFailedAudit.data ?? []).length === invitedBeforeProbe,
  resilientInvite?.error?.message ?? `auditRows=${(invitesAfterFailedAudit.data ?? []).length}`,
);

const inviteAfterProbe = await userA.client
  .from('invitations')
  .insert({
    organization_id: planOrg.id,
    email: `after-probe-${runId}@example.test`,
    role: 'member',
    invited_by: userA.user.id,
  })
  .select('id')
  .single();
const invitesAfterRecovery = await userA.client
  .from('audit_logs')
  .select('id')
  .eq('organization_id', planOrg.id)
  .eq('action', 'member.invited');
check(
  'audit logging resumes after the audit failure is fixed',
  inviteAfterProbe.error === null &&
    (invitesAfterRecovery.data ?? []).length === invitedBeforeProbe + 1,
  inviteAfterProbe.error?.message ?? `rows=${(invitesAfterRecovery.data ?? []).length}`,
);

console.log('');
if (failures === 0) {
  console.log('All tenancy RLS/RBAC checks passed.');
  process.exit(0);
}
console.error(`${failures} tenancy RLS/RBAC check(s) FAILED.`);
process.exit(1);
