import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OrganizationContext } from '@/features/organizations/organization-context';
import { OrganizationSwitcher } from '@/features/organizations/OrganizationSwitcher';
import { createOrganizationValue, makeOrganization } from './test-organization';
import type { OrganizationContextValue } from '@/features/organizations/organization-context';
import type * as OrganizationsApi from '@/features/organizations/api';

const api = vi.hoisted(() => ({ createOrganization: vi.fn() }));

vi.mock('@/features/organizations/api', async (importOriginal) => {
  const actual = await importOriginal<typeof OrganizationsApi>();
  return { ...actual, createOrganization: api.createOrganization };
});

const PERSONAL = makeOrganization({
  id: 'org-personal',
  name: 'Ada Personal',
  slug: 'ada-personal-11111111',
  is_personal: true,
  role: 'owner',
});
const TEAM = makeOrganization({
  id: 'org-team',
  name: 'Acme Team',
  slug: 'acme-team-22222222',
  is_personal: false,
  role: 'admin',
});

function renderSwitcher(overrides: Partial<OrganizationContextValue> = {}) {
  const value = createOrganizationValue({
    organizations: [PERSONAL, TEAM],
    activeOrganization: PERSONAL,
    ...overrides,
  });
  render(
    <OrganizationContext.Provider value={value}>
      <OrganizationSwitcher />
    </OrganizationContext.Provider>,
  );
  return value;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('OrganizationSwitcher', () => {
  it('shows the active organization and role, and switches on click', async () => {
    const user = userEvent.setup();
    const value = renderSwitcher();

    const trigger = screen.getByRole('button', { name: 'Switch organization' });
    expect(trigger).toHaveTextContent('Ada Personal');
    expect(trigger).toHaveTextContent('owner');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const list = screen.getByRole('list', { name: 'Your organizations' });
    expect(within(list).getByText('Ada Personal')).toBeInTheDocument();
    expect(within(list).getByText('Acme Team')).toBeInTheDocument();

    await user.click(within(list).getByRole('button', { name: /Acme Team/ }));

    expect(value.switchOrganization).toHaveBeenCalledWith('org-team');
    expect(screen.queryByRole('list', { name: 'Your organizations' })).toBeNull();
  });

  it('closes the dropdown with Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    renderSwitcher();
    const trigger = screen.getByRole('button', { name: 'Switch organization' });

    await user.click(trigger);
    expect(screen.getByRole('list', { name: 'Your organizations' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('list', { name: 'Your organizations' })).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('updates the displayed organization name and role when the provider switches', async () => {
    const user = userEvent.setup();
    const organizations = [PERSONAL, TEAM];

    function StatefulSwitcher() {
      const [active, setActive] = useState(PERSONAL);
      return (
        <OrganizationContext.Provider
          value={createOrganizationValue({
            organizations,
            activeOrganization: active,
            switchOrganization: (orgId: string) => {
              const found = organizations.find((org) => org.id === orgId);
              if (found === undefined) return false;
              setActive(found);
              return true;
            },
          })}
        >
          <OrganizationSwitcher />
        </OrganizationContext.Provider>
      );
    }

    render(<StatefulSwitcher />);
    const trigger = screen.getByRole('button', { name: 'Switch organization' });
    expect(trigger).toHaveTextContent('Ada Personal');
    expect(trigger).toHaveTextContent('owner');

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: /Acme Team/ }));

    expect(trigger).toHaveTextContent('Acme Team');
    expect(trigger).toHaveTextContent('admin');
    expect(screen.queryByRole('list', { name: 'Your organizations' })).toBeNull();
  });

  it('shows a neutral empty-state message when the user has no organizations yet', async () => {
    const user = userEvent.setup();
    renderSwitcher({ organizations: [], activeOrganization: null });

    const trigger = screen.getByRole('button', { name: 'Switch organization' });
    expect(trigger).toHaveTextContent('No organization');
    await user.click(trigger);

    const list = screen.getByRole('list', { name: 'Your organizations' });
    expect(within(list).getByText('No organizations yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create organization' })).toBeInTheDocument();
  });

  it('creates an organization from the inline form and switches to it', async () => {
    const user = userEvent.setup();
    const created = makeOrganization({
      id: 'org-new',
      name: 'New Team',
      slug: 'new-team-33333333',
      is_personal: false,
      role: 'owner',
    });
    api.createOrganization.mockResolvedValue({ ok: true, data: created });
    const value = renderSwitcher();

    await user.click(screen.getByRole('button', { name: 'Switch organization' }));
    await user.click(screen.getByRole('button', { name: 'Create organization' }));

    const dialog = screen.getByRole('dialog', { name: 'Create organization' });
    const submit = within(dialog).getByRole('button', { name: 'Create' });
    await user.click(submit);
    expect(
      await screen.findByText('Organization name must be at least 2 characters.'),
    ).toBeInTheDocument();
    expect(api.createOrganization).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText('Organization name'), 'New Team');
    await user.click(submit);

    await waitFor(() => {
      expect(api.createOrganization).toHaveBeenCalledWith('New Team');
    });
    expect(value.refreshOrganizations).toHaveBeenCalledTimes(1);
    expect(value.switchOrganization).toHaveBeenCalledWith('org-new');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Create organization' })).toBeNull();
    });
  });

  it('shows the mapped error when creating an organization fails', async () => {
    const user = userEvent.setup();
    api.createOrganization.mockResolvedValue({
      ok: false,
      error: { code: 'not_allowed', message: 'You do not have permission to perform this action.' },
    });
    const value = renderSwitcher();

    await user.click(screen.getByRole('button', { name: 'Switch organization' }));
    await user.click(screen.getByRole('button', { name: 'Create organization' }));
    const dialog = screen.getByRole('dialog', { name: 'Create organization' });
    await user.type(within(dialog).getByLabelText('Organization name'), 'Blocked Team');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You do not have permission to perform this action.',
    );
    expect(value.switchOrganization).not.toHaveBeenCalled();
  });
});
