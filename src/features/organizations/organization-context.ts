import { createContext, useContext } from 'react';

import type { OrganizationWithRole } from '@/features/organizations/api';

/** localStorage key for the active organization id (id only, never the object). */
export const ACTIVE_ORGANIZATION_STORAGE_KEY = 'livocal:active-org-id';

export interface OrganizationContextValue {
  readonly organizations: readonly OrganizationWithRole[];
  readonly activeOrganization: OrganizationWithRole | null;
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly switchOrganization: (orgId: string) => void;
  readonly refreshOrganizations: () => Promise<readonly OrganizationWithRole[]>;
}

export const OrganizationContext = createContext<OrganizationContextValue | null>(null);

export function useOrganization(): OrganizationContextValue {
  const value = useContext(OrganizationContext);
  if (value === null) {
    throw new Error('useOrganization() must be used inside <OrganizationProvider>.');
  }
  return value;
}

/**
 * Chooses the active organization: the preferred id if the user still belongs
 * to it, otherwise the personal organization, otherwise the first one.
 */
export function resolveActiveOrganizationId(
  organizations: readonly OrganizationWithRole[],
  preferredId: string | null,
): string | null {
  if (organizations.length === 0) return null;
  if (preferredId !== null && organizations.some((org) => org.id === preferredId)) {
    return preferredId;
  }
  const personal = organizations.find((org) => org.is_personal);
  return (personal ?? organizations[0])?.id ?? null;
}
