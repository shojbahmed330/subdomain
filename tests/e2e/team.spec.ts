import { expect, test, type Page } from '@playwright/test';

import {
  TEST_PASSWORD,
  createAnonClient,
  createUserViaApi,
  signInViaUi,
  type TestUser,
} from './support/auth';

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8);
}

async function switchToOrganization(page: Page, organizationName: string): Promise<void> {
  await page.getByRole('button', { name: 'Switch organization' }).click();
  await page
    .getByRole('list', { name: 'Your organizations' })
    .getByRole('button', { name: new RegExp(organizationName) })
    .click();
}

interface TeamFixture {
  readonly organization: { readonly id: string; readonly name: string; readonly slug: string };
  readonly owner: TestUser;
  readonly admin: TestUser;
  readonly member: TestUser;
}

/** Creates three users and a team organization (owner + admin + member) through the public API. */
async function setupTeamWithRoles(): Promise<TeamFixture> {
  const owner = await createUserViaApi('e2e-owner');
  const admin = await createUserViaApi('e2e-admin');
  const member = await createUserViaApi('e2e-member');
  const name = `RBAC Team ${Date.now().toString(36)}-${randomSuffix()}`;
  const slug = `rbac-team-${Date.now().toString(36)}-${randomSuffix()}`;

  const client = createAnonClient();
  const { error: signInError } = await client.auth.signInWithPassword({
    email: owner.email,
    password: owner.password,
  });
  if (signInError !== null) {
    throw new Error(`Could not sign in owner via API: ${signInError.message}`);
  }

  const { error: createError } = await client
    .from('organizations')
    .insert({ name, slug, is_personal: false });
  if (createError !== null) {
    throw new Error(`Could not create team org: ${createError.message}`);
  }

  const { data: organization, error: fetchError } = await client
    .from('organizations')
    .select('id, name, slug')
    .eq('slug', slug)
    .single();
  if (fetchError !== null) {
    throw new Error(`Could not read team org: ${fetchError.message}`);
  }

  const { error: membersError } = await client.from('organization_members').insert([
    { organization_id: organization.id, user_id: admin.id, role: 'admin' },
    { organization_id: organization.id, user_id: member.id, role: 'member' },
  ]);
  if (membersError !== null) {
    throw new Error(`Could not add team members: ${membersError.message}`);
  }

  return { organization, owner, admin, member };
}

test.describe('team management and invitations', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('owner creates a team organization, invites a member and the member accepts', async ({
    page,
    browser,
  }) => {
    const owner = await createUserViaApi('e2e-team-owner');
    const member = await createUserViaApi('e2e-team-member');
    const organizationName = `Team ${Date.now().toString(36)}-${randomSuffix()}`;

    await signInViaUi(page, owner);

    // Personal organization is active right after sign-in.
    const switcher = page.getByRole('button', { name: 'Switch organization' });
    await expect(switcher).toContainText(owner.email.split('@')[0] ?? '');

    // Create a new team organization from the switcher.
    await switcher.click();
    await page.getByRole('button', { name: 'Create organization' }).click();
    const createDialog = page.getByRole('dialog', { name: 'Create organization' });
    await createDialog.getByLabel('Organization name').fill(organizationName);
    await createDialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(createDialog).toBeHidden();

    await expect(switcher).toContainText(organizationName);
    await switcher.click();
    await expect(
      page
        .getByRole('list', { name: 'Your organizations' })
        .getByRole('button', { name: new RegExp(organizationName) }),
    ).toBeVisible();
    await switcher.click();

    // Team navigation is enabled and shows the organization + owner role.
    await page.getByRole('link', { name: 'Team' }).click();
    await expect(page).toHaveURL(/\/dashboard\/team$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
    const main = page.locator('main');
    await expect(main.getByText(organizationName)).toBeVisible();
    await expect(main.getByText(owner.email)).toBeVisible();
    await expect(main.getByLabel(`Role for ${owner.email}`)).toHaveValue('owner');

    // Invite the second user as a member.
    await page.getByLabel('Email').fill(member.email);
    await page.getByLabel('Role', { exact: true }).selectOption('member');
    await page.getByRole('button', { name: 'Send invitation' }).click();

    const linkInput = page.getByLabel('Invitation link');
    await expect(linkInput).toBeVisible();
    const inviteUrl = await linkInput.inputValue();
    expect(inviteUrl).toMatch(/^http:\/\/127\.0\.0\.1:4173\/invitations\/[0-9a-f]{64}$/);
    const invitePath = new URL(inviteUrl).pathname;

    await expect(
      page.getByRole('list', { name: 'Pending invitations' }).getByText(member.email),
    ).toBeVisible();

    // Second user signs in in a separate browser context and accepts the invitation.
    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    await signInViaUi(memberPage, member);
    await memberPage.goto(invitePath);

    await expect(
      memberPage.getByRole('heading', { name: new RegExp(`invited to join ${organizationName}`) }),
    ).toBeVisible();
    await memberPage.getByRole('button', { name: 'Accept invitation' }).click();

    await expect(memberPage).toHaveURL(/\/dashboard$/);
    await expect(memberPage.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(memberPage.getByRole('button', { name: 'Switch organization' })).toContainText(
      organizationName,
    );

    // The RPC created the membership row with the invited role.
    const memberClient = createAnonClient();
    const { error: memberSignInError } = await memberClient.auth.signInWithPassword({
      email: member.email,
      password: TEST_PASSWORD,
    });
    expect(memberSignInError).toBeNull();
    const { data: memberOrgs, error: memberOrgsError } = await memberClient
      .from('organizations')
      .select('id, name');
    expect(memberOrgsError).toBeNull();
    const joinedOrg = (memberOrgs ?? []).find((org) => org.name === organizationName);
    expect(joinedOrg).toBeDefined();
    const { data: memberships, error: membershipError } = await memberClient
      .from('organization_members')
      .select('role')
      .eq('organization_id', joinedOrg?.id ?? '')
      .eq('user_id', member.id);
    expect(membershipError).toBeNull();
    expect(memberships).toEqual([{ role: 'member' }]);

    await memberContext.close();
  });

  test('owner sees owner-promotion controls and can promote a member to admin', async ({
    page,
  }) => {
    const fixture = await setupTeamWithRoles();
    await signInViaUi(page, fixture.owner);
    await switchToOrganization(page, fixture.organization.name);
    await page.goto('/dashboard/team');

    const memberSelect = page.getByLabel(`Role for ${fixture.member.email}`);
    await expect(memberSelect).toBeVisible();
    await expect(memberSelect.locator('option')).toHaveText(['member', 'admin', 'owner']);
    await expect(
      page.getByRole('button', { name: `Remove ${fixture.member.email}` }),
    ).toBeVisible();
    await expect(page.getByLabel(`Role for ${fixture.owner.email}`)).toBeDisabled();

    await memberSelect.selectOption('admin');

    const memberRow = page
      .getByRole('list', { name: 'Members' })
      .locator('li', { hasText: fixture.member.email });
    await expect(memberRow.getByText('admin', { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel(`Role for ${fixture.member.email}`)).toHaveValue('admin');
  });

  test('admin does not get owner-promotion or owner-row controls', async ({ page }) => {
    const fixture = await setupTeamWithRoles();
    await signInViaUi(page, fixture.admin);
    await switchToOrganization(page, fixture.organization.name);
    await page.goto('/dashboard/team');

    const memberSelect = page.getByLabel(`Role for ${fixture.member.email}`);
    await expect(memberSelect).toBeVisible();
    await expect(memberSelect.locator('option')).toHaveText(['member', 'admin']);
    await expect(page.locator('select option[value="owner"]')).toHaveCount(0);

    // Owner row has no role select and no remove button for an admin viewer.
    await expect(page.locator(`[aria-label="Role for ${fixture.owner.email}"]`)).toHaveCount(0);
    await expect(page.getByRole('button', { name: `Remove ${fixture.owner.email}` })).toHaveCount(
      0,
    );

    await expect(page.getByRole('heading', { name: 'Invite member' })).toBeVisible();
    await expect(memberSelect).toBeEnabled();
  });

  test('member sees a read-only team page without invite or role controls', async ({ page }) => {
    const fixture = await setupTeamWithRoles();
    await signInViaUi(page, fixture.member);
    await switchToOrganization(page, fixture.organization.name);
    await page.goto('/dashboard/team');

    const main = page.locator('main');
    await expect(main.getByText(fixture.organization.name)).toBeVisible();
    await expect(main.getByRole('list', { name: 'Members' })).toContainText(fixture.owner.email);
    await expect(main.getByRole('list', { name: 'Members' })).toContainText(fixture.member.email);

    await expect(main.getByText(/Only admins can invite members/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Invite member' })).toHaveCount(0);
    await expect(page.locator('[aria-label^="Role for"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(0);
  });
});
