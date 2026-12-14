import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { listMyOrganizations, type OrganizationWithRole } from '@/features/organizations/api';
import {
  activeOrganizationStorageKey,
  LEGACY_ACTIVE_ORGANIZATION_STORAGE_KEY,
  OrganizationContext,
  resolveActiveOrganizationId,
  type OrganizationContextValue,
} from '@/features/organizations/organization-context';

export const SWITCH_ORGANIZATION_ERROR =
  'That organization is no longer available for your account. Try refreshing.';

function readStoredActiveOrganizationId(userId: string): string | null {
  try {
    // Remove the pre-Step-2.3 unscoped key so it cannot leak across users.
    globalThis.localStorage.removeItem(LEGACY_ACTIVE_ORGANIZATION_STORAGE_KEY);
    return globalThis.localStorage.getItem(activeOrganizationStorageKey(userId));
  } catch {
    return null;
  }
}

function writeStoredActiveOrganizationId(userId: string, id: string | null): void {
  try {
    const key = activeOrganizationStorageKey(userId);
    if (id === null) {
      globalThis.localStorage.removeItem(key);
    } else {
      globalThis.localStorage.setItem(key, id);
    }
  } catch {
    // Storage can be unavailable (private mode); the selection then lasts for
    // the current page session only.
  }
}

/**
 * Loads the signed-in user's organizations and tracks the active one. Only the
 * active organization id is persisted, under a key scoped to the user id.
 * Nothing is fetched while signed out. Switching clears cached organization
 * queries so data from the previous organization is never shown as current.
 */
export function OrganizationProvider({ children }: { readonly children: ReactNode }) {
  const { user, isLoading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();

  const [loadedForUserId, setLoadedForUserId] = useState<string | null>(null);
  const [organizations, setOrganizations] = useState<readonly OrganizationWithRole[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const organizationsRef = useRef<readonly OrganizationWithRole[]>([]);
  const activeIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (userId === null) {
      organizationsRef.current = [];
      activeIdRef.current = null;
      return;
    }

    let cancelled = false;

    const loadOrganizations = async (): Promise<void> => {
      const result = await listMyOrganizations();
      if (cancelled) return;

      if (!result.ok) {
        organizationsRef.current = [];
        activeIdRef.current = null;
        setOrganizations([]);
        setActiveId(null);
        setError(result.error.message);
        setLoadedForUserId(userId);
        return;
      }

      const preferredId = activeIdRef.current ?? readStoredActiveOrganizationId(userId);
      const nextActiveId = resolveActiveOrganizationId(result.data, preferredId);
      organizationsRef.current = result.data;
      activeIdRef.current = nextActiveId;
      writeStoredActiveOrganizationId(userId, nextActiveId);
      setOrganizations(result.data);
      setActiveId(nextActiveId);
      setError(null);
      setLoadedForUserId(userId);
    };

    void loadOrganizations();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const refreshOrganizations = useCallback(async (): Promise<readonly OrganizationWithRole[]> => {
    if (userId === null) return [];

    const result = await listMyOrganizations();
    if (!result.ok) {
      organizationsRef.current = [];
      activeIdRef.current = null;
      setOrganizations([]);
      setActiveId(null);
      setError(result.error.message);
      setLoadedForUserId(userId);
      return [];
    }

    const preferredId = activeIdRef.current ?? readStoredActiveOrganizationId(userId);
    const nextActiveId = resolveActiveOrganizationId(result.data, preferredId);
    organizationsRef.current = result.data;
    activeIdRef.current = nextActiveId;
    writeStoredActiveOrganizationId(userId, nextActiveId);
    setOrganizations(result.data);
    setActiveId(nextActiveId);
    setError(null);
    setLoadedForUserId(userId);
    return result.data;
  }, [userId]);

  const switchOrganization = useCallback(
    (orgId: string): boolean => {
      if (userId === null) return false;

      const match = organizationsRef.current.find((org) => org.id === orgId);
      if (match === undefined) {
        // Keep the previous active organization selected and surface a mapped error.
        setError(SWITCH_ORGANIZATION_ERROR);
        return false;
      }

      activeIdRef.current = match.id;
      writeStoredActiveOrganizationId(userId, match.id);
      setActiveId(match.id);
      setError(null);

      // Organization-scoped TanStack Query caches (keys start with
      // ['organizations', orgId, ...]) are dropped so the next screen always
      // fetches fresh data for the newly active organization.
      queryClient.removeQueries({ queryKey: ['organizations'] });

      return true;
    },
    [queryClient, userId],
  );

  const loaded = userId !== null && loadedForUserId === userId;
  const visibleOrganizations = useMemo(
    () => (loaded ? organizations : []),
    [loaded, organizations],
  );
  const visibleActiveId = loaded ? activeId : null;
  const activeOrganization = visibleOrganizations.find((org) => org.id === visibleActiveId) ?? null;
  const isLoading = authLoading || (userId !== null && !loaded);

  const value = useMemo<OrganizationContextValue>(
    () => ({
      organizations: visibleOrganizations,
      activeOrganization,
      isLoading,
      error: loaded ? error : null,
      switchOrganization,
      refreshOrganizations,
    }),
    [
      visibleOrganizations,
      activeOrganization,
      isLoading,
      loaded,
      error,
      switchOrganization,
      refreshOrganizations,
    ],
  );

  return <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>;
}
