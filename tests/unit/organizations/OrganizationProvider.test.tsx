import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthContext } from '@/features/auth/auth-context';
import {
  OrganizationContext,
  useOrganization,
} from '@/features/organizations/organization-context';
import { OrganizationProvider } from '@/features/organizations/OrganizationProvider';
import { createAuthValue, makeSession, makeUser } from '../auth/test-auth';
import { makeOrganization } from './test-organization';

const api = vi.hoisted(() => ({ listMyOrganizations: vi.fn() }));

vi.mock('@/features/organizations/api', () => ({
  listMyOrganizations: api.listMyOrganizations,
}));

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
const THIRD = makeOrganization({
  id: 'org-third',
  name: 'Third Team',
  slug: 'third-team-33333333',
  is_personal: false,
  role: 'member',
});

function Probe() {
  const {
    organizations,
    activeOrganization,
    isLoading,
    error,
    switchOrganization,
    refreshOrganizations,
  } = useOrganization();
  const refreshAndSwitch = async (): Promise<void> => {
    await refreshOrganizations();
    switchOrganization('org-third');
  };

  return (
    <div>
      <p data-testid="loading">{String(isLoading)}</p>
      <p data-testid="error">{error ?? 'none'}</p>
      <p data-testid="active">{activeOrganization?.name ?? 'none'}</p>
      <p data-testid="orgs">{organizations.map((org) => org.name).join(', ')}</p>
      <button
        type="button"
        onClick={() => {
          switchOrganization('org-team');
        }}
      >
        switch-team
      </button>
      <button
        type="button"
        onClick={() => {
          switchOrganization('org-missing');
        }}
      >
        switch-missing
      </button>
      <button
        type="button"
        onClick={() => {
          void refreshAndSwitch();
        }}
      >
        refresh-and-switch
      </button>
    </div>
  );
}

function renderProvider(authenticated = true) {
  const user = makeUser();
  const auth = authenticated
    ? createAuthValue({ user, session: makeSession(user), isLoading: false })
    : createAuthValue({ user: null, session: null, isLoading: false });

  return render(
    <AuthContext.Provider value={auth}>
      <OrganizationProvider>
        <Probe />
      </OrganizationProvider>
    </AuthContext.Provider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.localStorage.clear();
  api.listMyOrganizations.mockResolvedValue({ ok: true, data: [PERSONAL, TEAM] });
});

describe('OrganizationProvider', () => {
  it('loads organizations, selects the personal organization and persists only its id', async () => {
    renderProvider();

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('active')).toHaveTextContent('Ada Personal');
    expect(screen.getByTestId('orgs')).toHaveTextContent('Ada Personal, Acme Team');
    expect(globalThis.localStorage.getItem('livocal:active-org-id')).toBe('org-personal');
    expect(globalThis.localStorage.length).toBe(1);
  });

  it('restores a valid stored active organization id', async () => {
    globalThis.localStorage.setItem('livocal:active-org-id', 'org-team');
    renderProvider();

    await waitFor(() => {
      expect(screen.getByTestId('active')).toHaveTextContent('Acme Team');
    });
  });

  it('falls back to the personal organization when the stored id is not in the list', async () => {
    globalThis.localStorage.setItem('livocal:active-org-id', 'org-deleted');
    renderProvider();

    await waitFor(() => {
      expect(screen.getByTestId('active')).toHaveTextContent('Ada Personal');
    });
    expect(globalThis.localStorage.getItem('livocal:active-org-id')).toBe('org-personal');
  });

  it('switches the active organization and persists the id, ignoring unknown orgs', async () => {
    const user = userEvent.setup();
    renderProvider();
    await waitFor(() => {
      expect(screen.getByTestId('active')).toHaveTextContent('Ada Personal');
    });

    await user.click(screen.getByRole('button', { name: 'switch-team' }));
    expect(screen.getByTestId('active')).toHaveTextContent('Acme Team');
    expect(globalThis.localStorage.getItem('livocal:active-org-id')).toBe('org-team');

    await user.click(screen.getByRole('button', { name: 'switch-missing' }));
    expect(screen.getByTestId('active')).toHaveTextContent('Acme Team');
    expect(globalThis.localStorage.getItem('livocal:active-org-id')).toBe('org-team');
  });

  it('refreshOrganizations picks up new memberships so callers can switch to them immediately', async () => {
    const user = userEvent.setup();
    api.listMyOrganizations
      .mockResolvedValueOnce({ ok: true, data: [PERSONAL] })
      .mockResolvedValueOnce({ ok: true, data: [PERSONAL, THIRD] });
    renderProvider();

    await waitFor(() => {
      expect(screen.getByTestId('orgs')).toHaveTextContent('Ada Personal');
    });

    await user.click(screen.getByRole('button', { name: 'refresh-and-switch' }));

    await waitFor(() => {
      expect(screen.getByTestId('active')).toHaveTextContent('Third Team');
    });
    expect(screen.getByTestId('orgs')).toHaveTextContent('Ada Personal, Third Team');
    expect(api.listMyOrganizations).toHaveBeenCalledTimes(2);
  });

  it('does not fetch organizations while signed out', () => {
    renderProvider(false);

    expect(api.listMyOrganizations).not.toHaveBeenCalled();
    expect(screen.getByTestId('loading')).toHaveTextContent('false');
    expect(screen.getByTestId('active')).toHaveTextContent('none');
    expect(globalThis.localStorage.getItem('livocal:active-org-id')).toBeNull();
  });

  it('exposes a readable error and stops loading when loading fails', async () => {
    api.listMyOrganizations.mockResolvedValue({
      ok: false,
      error: { code: 'network', message: 'Unable to reach the server. Please try again.' },
    });
    renderProvider();

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('error')).toHaveTextContent(
      'Unable to reach the server. Please try again.',
    );
    expect(screen.getByTestId('active')).toHaveTextContent('none');
  });
});

describe('useOrganization', () => {
  it('throws when used outside the provider', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow(
      'useOrganization() must be used inside <OrganizationProvider>.',
    );
    consoleError.mockRestore();
  });

  it('exposes a context object that can be provided directly', () => {
    expect(OrganizationContext).toBeDefined();
  });
});
