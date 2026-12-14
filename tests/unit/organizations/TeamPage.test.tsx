import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  Invitation,
  InvitationSummary,
  OrganizationMemberView,
  OrganizationsResult,
} from '@/features/organizations/api';
import { AuthContext } from '@/features/auth/auth-context';
import { OrganizationContext } from '@/features/organizations/organization-context';
import type { OrganizationContextValue } from '@/features/organizations/organization-context';
import type { OrganizationRole } from '@/features/organizations/schemas';
import { TeamPage } from '@/features/organizations/TeamPage';
import { createAuthValue, makeSession, makeUser } from '../auth/test-auth';
import { createOrganizationValue, makeOrganization } from './test-organization';

const apiMocks = vi.hoisted(() => ({
  listMembers: vi.fn(),
  listInvitations: vi.fn(),
  createInvitation: vi.fn(),
  updateMemberRole: vi.fn(),
  removeMember: vi.fn(),
  revokeInvitation: vi.fn(),
}));

vi.mock('@/features/organizations/api', () => ({
  organizationsQueryKeys: {
    members: (orgId: string) => ['organizations', orgId, 'members'],
    invitations: (orgId: string) => ['organizations', orgId, 'invitations'],
  },
  organizationMembersQueryOptions: (orgId: string) => ({
    queryKey: ['organizations', orgId, 'members'],
    queryFn: async (): Promise<OrganizationMemberView[]> => {
      const result = (await apiMocks.listMembers(orgId)) as OrganizationsResult<
        OrganizationMemberView[]
      >;
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
  }),
  organizationInvitationsQueryOptions: (orgId: string) => ({
    queryKey: ['organizations', orgId, 'invitations'],
    queryFn: async (): Promise<InvitationSummary[]> => {
      const result = (await apiMocks.listInvitations(orgId)) as OrganizationsResult<
        InvitationSummary[]
      >;
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
  }),
  createInvitation: apiMocks.createInvitation,
  updateMemberRole: apiMocks.updateMemberRole,
  removeMember: apiMocks.removeMember,
  revokeInvitation: apiMocks.revokeInvitation,
  buildInvitationUrl: (token: string) => `http://localhost:5173/invitations/${token}`,
}));

const OWNER: OrganizationMemberView = {
  userId: 'user-1',
  email: 'owner@example.test',
  fullName: 'Owner One',
  role: 'owner',
  membershipId: 'm-1',
  joinedAt: '2026-01-01T00:00:00.000Z',
};
const ADMIN: OrganizationMemberView = {
  userId: 'user-2',
  email: 'admin@example.test',
  fullName: 'Admin Two',
  role: 'admin',
  membershipId: 'm-2',
  joinedAt: '2026-01-02T00:00:00.000Z',
};
const MEMBER: OrganizationMemberView = {
  userId: 'user-3',
  email: 'member@example.test',
  fullName: 'Member Three',
  role: 'member',
  membershipId: 'm-3',
  joinedAt: '2026-01-03T00:00:00.000Z',
};

const PENDING_INVITATION: InvitationSummary = {
  id: 'inv-1',
  organizationId: 'org-team',
  email: 'pending@example.test',
  role: 'member',
  invitedBy: 'user-1',
  expiresAt: '2026-12-22T00:00:00.000Z',
  createdAt: '2026-12-15T00:00:00.000Z',
};

const CREATED_INVITATION: Invitation = {
  id: 'inv-2',
  organization_id: 'org-team',
  email: 'new@example.test',
  role: 'member',
  token: 'tok-123',
  invited_by: 'user-1',
  expires_at: '2026-12-22T00:00:00.000Z',
  accepted_at: null,
  created_at: '2026-12-15T00:00:00.000Z',
};

function renderTeam(viewerRole: OrganizationRole, selfEmail = 'owner@example.test') {
  const user = makeUser({ id: 'user-1', email: selfEmail });
  const auth = createAuthValue({ user, session: makeSession(user) });
  const organization = makeOrganization({
    id: 'org-team',
    name: 'Acme Team',
    is_personal: false,
    role: viewerRole,
  });
  const organizationValue: OrganizationContextValue = createOrganizationValue({
    organizations: [organization],
    activeOrganization: organization,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <OrganizationContext.Provider value={organizationValue}>
          <TeamPage />
        </OrganizationContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );

  return { auth, organization: organizationValue };
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.listMembers.mockResolvedValue({ ok: true, data: [OWNER, MEMBER] });
  apiMocks.listInvitations.mockResolvedValue({ ok: true, data: [] });
  apiMocks.updateMemberRole.mockResolvedValue({ ok: true, data: { id: 'm-3', role: 'admin' } });
  apiMocks.removeMember.mockResolvedValue({ ok: true, data: undefined });
  apiMocks.revokeInvitation.mockResolvedValue({ ok: true, data: undefined });
  apiMocks.createInvitation.mockResolvedValue({ ok: true, data: CREATED_INVITATION });
});

describe('TeamPage', () => {
  it('shows the organization, the viewer role and members for an owner, with owner role options', async () => {
    renderTeam('owner');

    expect(await screen.findByText('member@example.test')).toBeInTheDocument();
    expect(screen.getByText('Acme Team')).toBeInTheDocument();

    const memberSelect = screen.getByLabelText('Role for member@example.test');
    const options = within(memberSelect)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual(['member', 'admin', 'owner']);
    expect(screen.getByRole('button', { name: 'Remove member@example.test' })).toBeInTheDocument();

    // The last owner's role select and remove button are disabled.
    expect(screen.getByLabelText('Role for owner@example.test')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove owner@example.test' })).toBeDisabled();

    // Owners can invite.
    expect(screen.getByRole('heading', { name: 'Invite member' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
  });

  it('gives admins role controls without any owner option, and no controls on owner rows', async () => {
    apiMocks.listMembers.mockResolvedValue({ ok: true, data: [OWNER, ADMIN, MEMBER] });
    renderTeam('admin', 'admin@example.test');

    expect(await screen.findByText('member@example.test')).toBeInTheDocument();

    const memberSelect = screen.getByLabelText('Role for member@example.test');
    const options = within(memberSelect)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual(['member', 'admin']);
    expect(screen.getByRole('button', { name: 'Remove member@example.test' })).toBeInTheDocument();

    expect(screen.queryByLabelText('Role for owner@example.test')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove owner@example.test' })).toBeNull();

    expect(screen.getByRole('heading', { name: 'Invite member' })).toBeInTheDocument();
  });

  it('shows a read-only view for members without invite or role controls', async () => {
    renderTeam('member', 'member@example.test');

    expect(await screen.findByText(/owner@example\.test/)).toBeInTheDocument();
    expect(screen.getByText('member@example.test')).toBeInTheDocument();

    expect(screen.queryByLabelText(/^Role for/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Invite member' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Pending invitations' })).toBeNull();
    expect(screen.getByText(/Only admins can invite members/)).toBeInTheDocument();
    expect(apiMocks.listInvitations).not.toHaveBeenCalled();
  });

  it('changes a member role and refreshes the list', async () => {
    const user = userEvent.setup();
    apiMocks.listMembers
      .mockResolvedValueOnce({ ok: true, data: [OWNER, MEMBER] })
      .mockResolvedValue({ ok: true, data: [OWNER, { ...MEMBER, role: 'admin' }] });
    const { organization } = renderTeam('owner');

    const select = await screen.findByLabelText('Role for member@example.test');
    await user.selectOptions(select, 'admin');

    await waitFor(() => {
      expect(apiMocks.updateMemberRole).toHaveBeenCalledWith('org-team', 'user-3', 'admin');
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Role for member@example.test')).toHaveValue('admin');
    });
    expect(organization.refreshOrganizations).toHaveBeenCalled();
  });

  it('shows the mapped error when a role change is rejected by the database', async () => {
    const user = userEvent.setup();
    apiMocks.updateMemberRole.mockResolvedValue({
      ok: false,
      error: { code: 'conflict', message: 'An organization must have at least one owner.' },
    });
    renderTeam('owner');

    const select = await screen.findByLabelText('Role for member@example.test');
    await user.selectOptions(select, 'owner');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An organization must have at least one owner.',
    );
  });

  it('removes a member and revokes a pending invitation', async () => {
    const user = userEvent.setup();
    apiMocks.listInvitations.mockResolvedValue({ ok: true, data: [PENDING_INVITATION] });
    renderTeam('owner');

    await user.click(await screen.findByRole('button', { name: 'Remove member@example.test' }));
    await waitFor(() => {
      expect(apiMocks.removeMember).toHaveBeenCalledWith('org-team', 'user-3');
    });

    expect(await screen.findByText('pending@example.test')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Revoke invitation for pending@example.test' }),
    );
    await waitFor(() => {
      expect(apiMocks.revokeInvitation).toHaveBeenCalledWith('inv-1');
    });
  });

  it('invites a member and shows the invite link built from the dashboard origin', async () => {
    const user = userEvent.setup();
    renderTeam('owner');
    await screen.findByText('member@example.test');

    await user.type(screen.getByLabelText('Email'), 'new@example.test');
    await user.selectOptions(screen.getByLabelText('Role'), 'member');
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));

    await waitFor(() => {
      expect(apiMocks.createInvitation).toHaveBeenCalledWith(
        'org-team',
        'new@example.test',
        'member',
      );
    });
    const linkInput = await screen.findByLabelText('Invitation link');
    expect(linkInput).toHaveValue('http://localhost:5173/invitations/tok-123');
    expect(screen.getByText(/Invitation created for new@example\.test/)).toBeInTheDocument();
  });

  it('validates the invite form before calling the API', async () => {
    const user = userEvent.setup();
    renderTeam('owner');
    await screen.findByText('member@example.test');

    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(apiMocks.createInvitation).not.toHaveBeenCalled();
  });
});

function renderTeamWithoutOrganization(overrides: Partial<OrganizationContextValue>) {
  const user = makeUser({ id: 'user-1', email: 'owner@example.test' });
  const auth = createAuthValue({ user, session: makeSession(user) });
  const organizationValue = createOrganizationValue({
    organizations: [],
    activeOrganization: null,
    ...overrides,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <OrganizationContext.Provider value={organizationValue}>
          <TeamPage />
        </OrganizationContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );

  return organizationValue;
}

describe('TeamPage without an active organization', () => {
  it('shows a loading state while organizations are loading', () => {
    renderTeamWithoutOrganization({ isLoading: true });

    expect(screen.getByRole('status')).toHaveTextContent('Loading organization…');
    expect(screen.queryByRole('list', { name: 'Members' })).toBeNull();
  });

  it('shows the error with a retry action', async () => {
    const user = userEvent.setup();
    const refreshOrganizations = vi.fn(() => Promise.resolve([]));
    renderTeamWithoutOrganization({
      error: 'Unable to reach the server. Please try again.',
      refreshOrganizations,
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Unable to reach the server. Please try again.',
    );
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refreshOrganizations).toHaveBeenCalledTimes(1);
  });

  it('shows a clear note instead of a blank page when the user has no organizations', () => {
    renderTeamWithoutOrganization({});

    expect(screen.getByText(/You don't belong to any organization yet/)).toBeInTheDocument();
    expect(apiMocks.listMembers).not.toHaveBeenCalled();
  });
});
