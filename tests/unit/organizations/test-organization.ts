import { vi } from 'vitest';

import type { OrganizationWithRole } from '@/features/organizations/api';
import type { OrganizationContextValue } from '@/features/organizations/organization-context';

export function makeOrganization(
  overrides: Partial<OrganizationWithRole> = {},
): OrganizationWithRole {
  return {
    id: 'org-1',
    name: 'Ada Workspace',
    slug: 'ada-workspace-1234abcd',
    is_personal: true,
    plan_id: 'free',
    plan_started_at: '2026-01-01T00:00:00.000Z',
    plan_expires_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    role: 'owner',
    ...overrides,
  };
}

export function createOrganizationValue(
  overrides: Partial<OrganizationContextValue> = {},
): OrganizationContextValue {
  const organizations = overrides.organizations ?? [makeOrganization()];
  const activeOrganization =
    overrides.activeOrganization !== undefined
      ? overrides.activeOrganization
      : (organizations[0] ?? null);

  return {
    organizations,
    activeOrganization,
    isLoading: false,
    error: null,
    switchOrganization: vi.fn(() => true),
    refreshOrganizations: vi.fn(() => Promise.resolve(organizations)),
    ...overrides,
  };
}
