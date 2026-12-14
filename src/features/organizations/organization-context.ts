import { createContext, useContext } from 'react';

import type { OrganizationWithRole } from '@/features/organizations/api';

/**
 * localStorage key prefix for the active organization id. The key is scoped by
 * user id (`livocal:active-org-id:<userId>`) so a shared device never carries
 * one user's selection over to another. Only the id is stored, never the object.
 */
export const ACTIVE_ORGANIZATION_STORAGE_KEY_PREFIX = 'livocal:active-org-id:';
/** Unscoped key used before Step 2.3; removed when encountered. */
export const LEGACY_ACTIVE_ORGANIZATION_STORAGE_KEY = 'livocal:active-org-id';

export function activeOrganizationStorageKey(userId: string): string {
  return `${ACTIVE_ORGANIZATION_STORAGE_KEY_PREFIX}${userId}`;
}

export interface OrganizationContextValue {
  readonly organizations: readonly OrganizationWithRole[];
  readonly activeOrganization: OrganizationWithRole | null;
  readonly isLoading: boolean;
  readonly error: string | null;
  /**
   * Switches to one of the user's organizations. Returns false (and keeps the
   * previous active organization) when the id is not in the current list.
   */
  readonly switchOrganization: (orgId: string) => boolean;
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
