import { expect, test } from '@playwright/test';

import { createAnonClient, createUserViaApi, signInViaUi } from './support/auth';

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8);
}

test.describe('dashboard organization context', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('shows the personal organization name and owner role in the shell and overview', async ({
    page,
  }) => {
    const user = await createUserViaApi('e2e-ctx');
    const personalName = user.email.split('@')[0] ?? '';
    await signInViaUi(page, user);

    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    const sidebar = page.getByRole('complementary', { name: 'Dashboard sidebar' });
    const switcher = page.getByRole('button', { name: 'Switch organization' });
    await expect(switcher).toContainText(personalName);

    await expect(sidebar.getByText('Active organization')).toBeVisible();
    await expect(sidebar.getByText(personalName, { exact: true }).first()).toBeVisible();
    await expect(sidebar.getByText('Your role:')).toBeVisible();
    await expect(sidebar.getByText('owner', { exact: true }).first()).toBeVisible();

    const main = page.getByRole('main');
    const orgSection = main.getByRole('region', { name: 'Active organization' });
    await expect(orgSection).toContainText(personalName);
    await expect(orgSection).toContainText('owner');
    await expect(main.getByText(/Placeholder — no workspace data exists yet\./)).toBeVisible();
    await expect(main.getByRole('link', { name: 'Manage members' })).toHaveAttribute(
      'href',
      '/dashboard/team',
    );
    await expect(sidebar.getByRole('link', { name: 'Team' })).toBeVisible();

    // The Team link opens the team page for the active organization.
    await sidebar.getByRole('link', { name: 'Team' }).click();
    await expect(page).toHaveURL(/\/dashboard\/team$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
    await expect(page.getByRole('main').getByText(personalName, { exact: true })).toBeVisible();
  });

  test('creates a second organization via the switcher and switching updates the shell and overview', async ({
    page,
  }) => {
    const user = await createUserViaApi('e2e-ctx-switch');
    const personalName = user.email.split('@')[0] ?? '';
    const teamName = `Switch Team ${Date.now().toString(36)}-${randomSuffix()}`;
    await signInViaUi(page, user);

    const switcher = page.getByRole('button', { name: 'Switch organization' });
    await expect(switcher).toContainText(personalName);

    await switcher.click();
    await page.getByRole('button', { name: 'Create organization' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create organization' });
    await dialog.getByLabel('Organization name').fill(teamName);
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect(switcher).toContainText(teamName);
    const sidebar = page.getByRole('complementary', { name: 'Dashboard sidebar' });
    await expect(sidebar.getByText(teamName, { exact: true }).first()).toBeVisible();
    const main = page.getByRole('main');
    await expect(main.getByRole('region', { name: 'Active organization' })).toContainText(teamName);
    await expect(main.getByRole('region', { name: 'Active organization' })).toContainText('owner');

    // The selection persists across a reload and is scoped to this user.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Switch organization' })).toContainText(teamName);
    await expect(
      page.getByRole('main').getByRole('region', { name: 'Active organization' }),
    ).toContainText(teamName);

    // Switching back to the personal organization updates the shell and overview.
    await page.getByRole('button', { name: 'Switch organization' }).click();
    await page
      .getByRole('list', { name: 'Your organizations' })
      .getByRole('button', { name: new RegExp(personalName) })
      .click();
    await expect(page.getByRole('button', { name: 'Switch organization' })).toContainText(
      personalName,
    );
    await expect(
      page.getByRole('main').getByRole('region', { name: 'Active organization' }),
    ).toContainText(personalName);
  });

  test('Open organization on an already-accepted invitation lands on the dashboard with that organization active', async ({
    page,
  }) => {
    const owner = await createUserViaApi('e2e-ctx-owner');
    const member = await createUserViaApi('e2e-ctx-member');
    const suffix = `${Date.now().toString(36)}-${randomSuffix()}`;
    const organizationName = `Joined Team ${suffix}`;
    const slug = `joined-team-${suffix}`;

    const ownerClient = createAnonClient();
    const ownerSignIn = await ownerClient.auth.signInWithPassword({
      email: owner.email,
      password: owner.password,
    });
    expect(ownerSignIn.error).toBeNull();

    const insertOrg = await ownerClient
      .from('organizations')
      .insert({ name: organizationName, slug, is_personal: false });
    expect(insertOrg.error).toBeNull();

    const { data: organization, error: organizationError } = await ownerClient
      .from('organizations')
      .select('id, name')
      .eq('slug', slug)
      .single();
    expect(organizationError).toBeNull();
    if (organization === null) {
      throw new Error('Team organization was not created');
    }

    const { data: invitation, error: invitationError } = await ownerClient
      .from('invitations')
      .insert({
        organization_id: organization.id,
        email: member.email,
        role: 'member',
        invited_by: owner.id,
      })
      .select('*')
      .single();
    expect(invitationError).toBeNull();
    if (invitation === null) {
      throw new Error('Invitation was not created');
    }

    // The member accepts through the public API first so the invitation is already accepted.
    const memberClient = createAnonClient();
    const memberSignIn = await memberClient.auth.signInWithPassword({
      email: member.email,
      password: member.password,
    });
    expect(memberSignIn.error).toBeNull();
    const accept = await memberClient.rpc('accept_invitation', { p_token: invitation.token });
    expect(accept.error).toBeNull();
    expect(accept.data).toBe(organization.id);

    await signInViaUi(page, member);
    await page.goto(`/invitations/${invitation.token}`);

    await expect(page.getByRole('heading', { name: 'You are already a member' })).toBeVisible();
    await page.getByRole('button', { name: 'Open organization' }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch organization' })).toContainText(
      organizationName,
    );
    await expect(
      page.getByRole('main').getByRole('region', { name: 'Active organization' }),
    ).toContainText(organizationName);
    await expect(
      page.getByRole('main').getByRole('region', { name: 'Active organization' }),
    ).toContainText('member');
  });
});
