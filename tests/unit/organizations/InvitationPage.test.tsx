import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthContext } from '@/features/auth/auth-context';
import { OrganizationContext } from '@/features/organizations/organization-context';
import type { OrganizationContextValue } from '@/features/organizations/organization-context';
import type { InvitationPreview, OrganizationsResult } from '@/features/organizations/api';
import { InvitationPage } from '@/features/organizations/InvitationPage';
import { createAuthValue, makeSession, makeUser } from '../auth/test-auth';
import { createOrganizationValue } from './test-organization';

const apiMocks = vi.hoisted(() => ({
  acceptInvitation: vi.fn(),
  getInvitationPreview: vi.fn(),
}));

vi.mock('@/features/organizations/api', () => ({
  acceptInvitation: apiMocks.acceptInvitation,
  getInvitationPreview: apiMocks.getInvitationPreview,
  invitationPreviewQueryOptions: (token: string) => ({
    queryKey: ['invitations', 'preview', token],
    queryFn: async (): Promise<InvitationPreview> => {
      const result = (await apiMocks.getInvitationPreview(
        token,
      )) as OrganizationsResult<InvitationPreview>;
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
  }),
}));

function LocationProbe({ label }: { readonly label: string }) {
  const location = useLocation();
  const state = location.state as { readonly from?: string } | null;
  return <div>{`${label} from=${state?.from ?? 'none'}`}</div>;
}

const PREVIEW: InvitationPreview = {
  organizationId: 'org-team',
  organizationName: 'Acme Team',
  role: 'member',
  inviterEmail: 'owner@example.test',
  expiresAt: '2026-12-22T00:00:00.000Z',
  acceptedAt: null,
  isExpired: false,
  isMember: false,
};

function renderInvitation(authenticated: boolean, overrides: Partial<InvitationPreview> = {}) {
  apiMocks.getInvitationPreview.mockResolvedValue({ ok: true, data: { ...PREVIEW, ...overrides } });

  const user = makeUser({ id: 'user-1', email: 'invitee@example.test' });
  const auth = authenticated
    ? createAuthValue({ user, session: makeSession(user), isLoading: false })
    : createAuthValue({ user: null, session: null, isLoading: false });

  const organization: OrganizationContextValue = createOrganizationValue({
    organizations: [],
    activeOrganization: null,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <OrganizationContext.Provider value={organization}>
          <MemoryRouter initialEntries={['/invitations/tok-1']}>
            <Routes>
              <Route path="/invitations/:token" element={<InvitationPage />} />
              <Route path="/login" element={<LocationProbe label="Login" />} />
              <Route path="/signup" element={<LocationProbe label="Signup" />} />
              <Route path="/dashboard" element={<div>Dashboard target</div>} />
            </Routes>
          </MemoryRouter>
        </OrganizationContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );

  return { organization };
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.acceptInvitation.mockResolvedValue({
    ok: true,
    data: { organizationId: 'org-team' },
  });
});

describe('InvitationPage', () => {
  it('shows invitation details and sign-in / sign-up prompts to anonymous visitors, preserving the token', async () => {
    const user = userEvent.setup();
    renderInvitation(false);

    expect(
      await screen.findByRole('heading', { name: /You're invited to join Acme Team/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('member')).toBeInTheDocument();
    expect(screen.getByText('owner@example.test')).toBeInTheDocument();
    expect(apiMocks.getInvitationPreview).toHaveBeenCalledWith('tok-1');

    const signupLink = screen.getByRole('link', { name: 'Create account' });
    expect(signupLink).toHaveAttribute('href', '/signup');

    await user.click(screen.getByRole('link', { name: 'Sign in to accept' }));
    expect(screen.getByText('Login from=/invitations/tok-1')).toBeInTheDocument();
  });

  it('passes the invitation path through the sign-up link state', async () => {
    const user = userEvent.setup();
    renderInvitation(false);

    await user.click(await screen.findByRole('link', { name: 'Create account' }));
    expect(screen.getByText('Signup from=/invitations/tok-1')).toBeInTheDocument();
  });

  it('accepts the invitation for an authenticated user and redirects to the dashboard', async () => {
    const user = userEvent.setup();
    const { organization } = renderInvitation(true);

    const acceptButton = await screen.findByRole('button', { name: 'Accept invitation' });
    expect(screen.getByText(/Signed in as/)).toBeInTheDocument();

    await user.click(acceptButton);

    await waitFor(() => {
      expect(apiMocks.acceptInvitation).toHaveBeenCalledWith('tok-1');
    });
    expect(await screen.findByText('Dashboard target')).toBeInTheDocument();
    expect(organization.refreshOrganizations).toHaveBeenCalled();
    expect(organization.switchOrganization).toHaveBeenCalledWith('org-team');
  });

  it('shows the mapped RPC error and a dashboard link when acceptance fails', async () => {
    const user = userEvent.setup();
    apiMocks.acceptInvitation.mockResolvedValue({
      ok: false,
      error: {
        code: 'invitation_email_mismatch',
        message:
          'This invitation was sent to a different email address. Sign in with the invited address and try again.',
      },
    });
    const { organization } = renderInvitation(true);

    await user.click(await screen.findByRole('button', { name: 'Accept invitation' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This invitation was sent to a different email address.',
    );
    const dashboardLinks = screen.getAllByRole('link', { name: 'Go to dashboard' });
    expect(dashboardLinks.length).toBeGreaterThan(0);
    expect(dashboardLinks[0]).toHaveAttribute('href', '/dashboard');
    expect(organization.switchOrganization).not.toHaveBeenCalled();
  });

  it('tells members they already belong and lets them open the organization', async () => {
    const user = userEvent.setup();
    const { organization } = renderInvitation(true, { isMember: true });

    expect(
      await screen.findByRole('heading', { name: 'You are already a member' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Open organization' }));

    expect(await screen.findByText('Dashboard target')).toBeInTheDocument();
    expect(organization.switchOrganization).toHaveBeenCalledWith('org-team');
    expect(apiMocks.acceptInvitation).not.toHaveBeenCalled();
  });

  it('shows an already-accepted and an expired state without an accept button', async () => {
    renderInvitation(true, { acceptedAt: '2026-12-15T10:00:00.000Z' });
    expect(
      await screen.findByRole('heading', { name: 'Invitation already accepted' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).toBeNull();
  });

  it('shows the expired state with a dashboard link', async () => {
    renderInvitation(false, { isExpired: true });
    expect(await screen.findByRole('heading', { name: 'Invitation expired' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to dashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).toBeNull();
  });

  it('shows an unavailable state for an invalid token', async () => {
    apiMocks.getInvitationPreview.mockResolvedValue({
      ok: false,
      error: {
        code: 'invitation_not_found',
        message: 'This invitation link is invalid or no longer exists.',
      },
    });
    const auth = createAuthValue({ user: null, session: null });

    const organization = createOrganizationValue({ organizations: [], activeOrganization: null });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={auth}>
          <OrganizationContext.Provider value={organization}>
            <MemoryRouter initialEntries={['/invitations/bad-token']}>
              <Routes>
                <Route path="/invitations/:token" element={<InvitationPage />} />
              </Routes>
            </MemoryRouter>
          </OrganizationContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Invitation unavailable' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('This invitation link is invalid or no longer exists.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to dashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });
});
