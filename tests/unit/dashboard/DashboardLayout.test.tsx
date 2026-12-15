import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { authenticatedAuth } from '../auth/test-auth';
import { makeOrganization } from '../organizations/test-organization';
import { renderAtPath } from '../test-utils';

const MEMBER_ORG = makeOrganization({
  id: 'org-team',
  name: 'Acme Team',
  slug: 'acme-team-22222222',
  is_personal: false,
  role: 'member',
});

describe('dashboard shell organization context', () => {
  it('shows the active organization name and role in the sidebar for every role', () => {
    renderAtPath('/dashboard', {
      auth: authenticatedAuth(),
      organization: { organizations: [MEMBER_ORG], activeOrganization: MEMBER_ORG },
    });

    const sidebar = screen.getByRole('complementary', { name: 'Dashboard sidebar' });
    expect(within(sidebar).getAllByText('Acme Team')[0]).toBeInTheDocument();
    expect(within(sidebar).getByText(/Your role:/)).toBeInTheDocument();
    expect(within(sidebar).getAllByText('member')[0]).toBeInTheDocument();

    // Team link is available for members too (the page itself is read-only).
    expect(within(sidebar).getByRole('link', { name: 'Team' })).toHaveAttribute(
      'href',
      '/dashboard/team',
    );
    expect(within(sidebar).getByRole('link', { name: 'Overview' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Sites' })).toHaveAttribute(
      'href',
      '/dashboard/sites',
    );

    // Unbuilt sections stay disabled and labelled.
    expect(sidebar.querySelectorAll('[aria-disabled="true"]')).toHaveLength(3);
    for (const label of ['Domains', 'Deploys', 'Billing']) {
      expect(within(sidebar).queryByRole('link', { name: label })).toBeNull();
    }
    expect(within(sidebar).getAllByText('Coming soon')).toHaveLength(3);

    // The shell never renders admin-only actions itself.
    expect(within(sidebar).queryByText(/Invite member/i)).toBeNull();
    expect(within(sidebar).queryByRole('button', { name: /invite/i })).toBeNull();
    expect(within(sidebar).queryByRole('button', { name: /^Remove / })).toBeNull();
  });

  it('shows a neutral loading placeholder in the shell while organizations load', () => {
    renderAtPath('/dashboard', {
      auth: authenticatedAuth(),
      organization: { organizations: [], activeOrganization: null, isLoading: true },
    });

    const sidebar = screen.getByRole('complementary', { name: 'Dashboard sidebar' });
    expect(within(sidebar).getByRole('status')).toHaveTextContent('Loading organization…');
    expect(within(sidebar).queryByText('Acme Team')).toBeNull();
  });

  it('shows a readable error with a retry action in the shell when loading organizations fails', async () => {
    const user = userEvent.setup();
    const refreshOrganizations = vi.fn(() => Promise.resolve([]));
    renderAtPath('/dashboard', {
      auth: authenticatedAuth(),
      organization: {
        organizations: [],
        activeOrganization: null,
        error: 'Unable to reach the server. Please try again.',
        refreshOrganizations,
      },
    });

    const sidebar = screen.getByRole('complementary', { name: 'Dashboard sidebar' });
    expect(within(sidebar).getByRole('alert')).toHaveTextContent(
      'Unable to reach the server. Please try again.',
    );

    await user.click(within(sidebar).getByRole('button', { name: 'Try again' }));
    expect(refreshOrganizations).toHaveBeenCalledTimes(1);
  });

  it('shows a neutral note with the switcher still available when the user has no organizations', () => {
    renderAtPath('/dashboard', {
      auth: authenticatedAuth(),
      organization: { organizations: [], activeOrganization: null, error: null },
    });

    const sidebar = screen.getByRole('complementary', { name: 'Dashboard sidebar' });
    expect(
      within(sidebar).getByRole('button', { name: 'Switch organization' }),
    ).toBeInTheDocument();
    expect(
      within(sidebar).getByText(/You don't belong to any organization yet/),
    ).toBeInTheDocument();
    // The overview shows the same neutral state instead of a fake organization.
    const main = screen.getByRole('main');
    expect(within(main).getByText(/You don't belong to any organization yet/)).toBeInTheDocument();
  });
});
