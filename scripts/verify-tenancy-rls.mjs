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

console.log('');
if (failures === 0) {
  console.log('All tenancy RLS/RBAC checks passed.');
  process.exit(0);
}
console.error(`${failures} tenancy RLS/RBAC check(s) FAILED.`);
process.exit(1);
