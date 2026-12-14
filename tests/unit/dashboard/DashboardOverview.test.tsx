import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { DashboardOverview } from '@/features/dashboard/DashboardOverview';
import { OrganizationContext } from '@/features/organizations/organization-context';
import type { OrganizationContextValue } from '@/features/organizations/organization-context';
import { createOrganizationValue, makeOrganization } from '../organizations/test-organization';

function renderOverview(overrides: Partial<OrganizationContextValue> = {}) {
  const value = createOrganizationValue(overrides);
  render(
    <MemoryRouter>
      <OrganizationContext.Provider value={value}>
        <DashboardOverview />
      </OrganizationContext.Provider>
    </MemoryRouter>,
  );
  return value;
}

const TEAM_ORG = makeOrganization({
  id: 'org-team',
  name: 'Acme Team',
  slug: 'acme-team-22222222',
  is_personal: false,
  role: 'owner',
});

describe('DashboardOverview', () => {
  it('renders the active organization name and role from OrganizationProvider with real-route links and no fake data', () => {
    renderOverview({ organizations: [TEAM_ORG], activeOrganization: TEAM_ORG });

    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByText('Acme Team')).toBeInTheDocument();
    expect(screen.getByText('Your role')).toBeInTheDocument();
    expect(screen.getByText('owner')).toBeInTheDocument();

    // Clearly marked placeholder, not invented data.
    expect(screen.getByText(/Placeholder — no workspace data exists yet\./)).toBeInTheDocument();
    expect(screen.getByText('Placeholder')).toBeInTheDocument();
    expect(screen.getByText(/Nothing on this page is simulated data\./)).toBeInTheDocument();

    // Links only to built routes.
    const teamLink = screen.getByRole('link', { name: 'Manage members' });
    expect(teamLink).toHaveAttribute('href', '/dashboard/team');

    // No fabricated counts or metrics.
    expect(
      screen.queryByText(/\b\d+\s*(sites|websites|domains|deployments|members|projects)\b/i),
    ).toBeNull();
    expect(screen.queryByText(/storage used|deployments this month|uptime/i)).toBeNull();

    // Future sections are disabled with a "Coming soon" label and no numbers.
    for (const label of ['Sites', 'Domains', 'Deploys', 'Billing']) {
      const item = screen.getByText(label);
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item.closest('li')).toHaveTextContent('Coming soon');
    }
  });

  it('renders the member role badge for a member viewer', () => {
    const memberOrg = makeOrganization({ ...TEAM_ORG, role: 'member' });
    renderOverview({ organizations: [memberOrg], activeOrganization: memberOrg });

    expect(screen.getByText('Acme Team')).toBeInTheDocument();
    expect(screen.getByText('member')).toBeInTheDocument();
  });

  it('shows a neutral loading state while the organization is loading', () => {
    renderOverview({ organizations: [], activeOrganization: null, isLoading: true });

    const section = screen.getByRole('region', { name: 'Active organization' });
    expect(within(section).getByRole('status')).toHaveTextContent('Loading organization…');
    expect(screen.queryByText('Acme Team')).toBeNull();
  });

  it('shows an error with a retry action when loading organizations failed', async () => {
    const user = userEvent.setup();
    const refreshOrganizations = vi.fn(() => Promise.resolve([]));
    renderOverview({
      organizations: [],
      activeOrganization: null,
      error: 'Unable to reach the server. Please try again.',
      refreshOrganizations,
    });

    const section = screen.getByRole('region', { name: 'Active organization' });
    expect(within(section).getByRole('alert')).toHaveTextContent(
      'Unable to reach the server. Please try again.',
    );
    await user.click(within(section).getByRole('button', { name: 'Try again' }));
    expect(refreshOrganizations).toHaveBeenCalledTimes(1);
  });

  it('shows a clear note instead of a fake organization when the user has none', () => {
    renderOverview({ organizations: [], activeOrganization: null, error: null });

    expect(screen.getByText(/You don't belong to any organization yet/)).toBeInTheDocument();
    expect(screen.getByText(/organization switcher/)).toBeInTheDocument();
  });
});
