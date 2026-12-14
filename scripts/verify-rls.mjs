#!/usr/bin/env node
/**
 * Proves that the `profiles` RLS policies isolate tenants.
 *
 * Requires Docker and a running local Supabase stack:
 *   pnpm supabase:start
 *   pnpm verify:rls
 *
 * This is intentionally NOT part of `pnpm check`: it needs the local stack and
 * creates throwaway users. It never prints keys and never uses the
 * service_role key — every request runs as an ordinary authenticated user (or
 * as anon), which is exactly what we want to test.
 */
import { execFileSync } from 'node:child_process';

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

const status = readLocalStatus();
const url = requireStatus(status, 'API_URL');
const anonKey = requireStatus(status, 'ANON_KEY');

console.log(`Local Supabase: ${url}`);
console.log('Running RLS isolation checks as anonymous users...\n');

/** Small helper: a fresh client per user so sessions cannot leak between them. */
function createUserClient() {
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// Used only to create throwaway users. It is discarded afterwards because
// signUp() leaves a session on the client instance.
const signUpClient = createUserClient();

async function createUser(label) {
  const email = `rls-${label}-${runId}@example.test`;
  const { data, error } = await signUpClient.auth.signUp({
    email,
    password: TEST_PASSWORD,
  });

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

// 1. The auth trigger created one profile per user.
const profileA = await userA.client
  .from('profiles')
  .select('*')
  .eq('id', userA.user.id)
  .maybeSingle();
check(
  'signup trigger created a profile for user A',
  profileA.error === null && profileA.data?.id === userA.user.id,
  profileA.error?.message ?? `id match: ${String(profileA.data?.id === userA.user.id)}`,
);

const profileB = await userB.client
  .from('profiles')
  .select('*')
  .eq('id', userB.user.id)
  .maybeSingle();
check(
  'signup trigger created a profile for user B',
  profileB.error === null && profileB.data?.id === userB.user.id,
  profileB.error?.message ?? `id match: ${String(profileB.data?.id === userB.user.id)}`,
);

check(
  'signup trigger copied the email into the profile',
  profileA.data?.email === userA.email,
  `email match: ${String(profileA.data?.email === userA.email)}`,
);

// 2. SELECT isolation.
const readB = await userA.client.from('profiles').select('*').eq('id', userB.user.id);
check(
  "user A cannot SELECT user B's profile",
  readB.error === null && (readB.data ?? []).length === 0,
  readB.error?.message ?? `rows=${(readB.data ?? []).length}`,
);

const readAll = await userA.client.from('profiles').select('id');
check(
  'user A sees exactly one profile row across the table',
  readAll.error === null && (readAll.data ?? []).length === 1,
  readAll.error?.message ?? `rows=${(readAll.data ?? []).length}`,
);

// 3. UPDATE own row works.
const updateOwn = await userA.client
  .from('profiles')
  .update({ full_name: 'User A' })
  .eq('id', userA.user.id)
  .select('*')
  .single();
check(
  'user A can UPDATE its own profile',
  updateOwn.error === null && updateOwn.data?.full_name === 'User A',
  updateOwn.error?.message ?? `full_name=${String(updateOwn.data?.full_name)}`,
);

// 4. UPDATE another user's row does nothing.
const updateOther = await userA.client
  .from('profiles')
  .update({ full_name: 'Hacked by A' })
  .eq('id', userB.user.id)
  .select('id');
check(
  "user A cannot UPDATE user B's profile",
  updateOther.error === null && (updateOther.data ?? []).length === 0,
  updateOther.error?.message ?? `rows=${(updateOther.data ?? []).length}`,
);

const bAfterUpdate = await userB.client
  .from('profiles')
  .select('full_name')
  .eq('id', userB.user.id)
  .maybeSingle();
check(
  "user B's profile is unchanged after A's attempt",
  bAfterUpdate.error === null && bAfterUpdate.data?.full_name === null,
  `full_name=${String(bAfterUpdate.data?.full_name)}`,
);

// 5. Ownership cannot be transferred (WITH CHECK).
const transfer = await userA.client
  .from('profiles')
  .update({ id: userB.user.id })
  .eq('id', userA.user.id)
  .select('id');
check(
  'user A cannot move its row to another owner',
  transfer.error !== null || (transfer.data ?? []).length === 0,
  transfer.error?.message ?? `rows=${(transfer.data ?? []).length}`,
);

// 6. No INSERT for authenticated users.
const insert = await userA.client
  .from('profiles')
  .insert({ id: userA.user.id, email: 'attacker@example.test' });
check(
  'authenticated INSERT is rejected (no INSERT policy/grant)',
  insert.error !== null,
  insert.error?.message ?? 'insert unexpectedly succeeded',
);

// 7. No DELETE for authenticated users.
const deleteOther = await userA.client
  .from('profiles')
  .delete()
  .eq('id', userB.user.id)
  .select('id');
check(
  "user A cannot DELETE user B's profile",
  (deleteOther.data ?? []).length === 0,
  deleteOther.error?.message ?? `rows=${(deleteOther.data ?? []).length}`,
);

const bStillThere = await userB.client
  .from('profiles')
  .select('id')
  .eq('id', userB.user.id)
  .maybeSingle();
check(
  "user B's profile still exists after the delete attempt",
  bStillThere.error === null && bStillThere.data?.id === userB.user.id,
  bStillThere.error?.message ?? 'row present',
);

// 8. Anonymous callers see nothing. A dedicated client is used here because the
// client that performed the sign-ups now carries a user session.
const anonymousClient = createUserClient();
const anonRead = await anonymousClient.from('profiles').select('id');
check(
  'anonymous client reads no profile rows',
  (anonRead.data ?? []).length === 0,
  anonRead.error?.message ?? `rows=${(anonRead.data ?? []).length}`,
);

console.log('');
if (failures === 0) {
  console.log('All RLS checks passed.');
  process.exit(0);
}
console.error(`${failures} RLS check(s) FAILED.`);
process.exit(1);
