import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { listMyOrganizations, type OrganizationWithRole } from '@/features/organizations/api';
import {
  ACTIVE_ORGANIZATION_STORAGE_KEY,
  OrganizationContext,
  resolveActiveOrganizationId,
  type OrganizationContextValue,
} from '@/features/organizations/organization-context';

function readStoredActiveOrganizationId(): string | null {
  try {
    return globalThis.localStorage.getItem(ACTIVE_ORGANIZATION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredActiveOrganizationId(id: string | null): void {
  try {
    if (id === null) {
      globalThis.localStorage.removeItem(ACTIVE_ORGANIZATION_STORAGE_KEY);
    } else {
      globalThis.localStorage.setItem(ACTIVE_ORGANIZATION_STORAGE_KEY, id);
    }
  } catch {
    // Storage can be unavailable (private mode); the selection then lasts for
    // the current page session only.
  }
}

/**
 * Loads the signed-in user's organizations and tracks the active one. Only the
 * active organization id is persisted (localStorage), never the organization
 * object. Nothing is fetched while signed out.
 */
export function OrganizationProvider({ children }: { readonly children: ReactNode }) {
  const { user, isLoading: authLoading } = useAuth();
  const userId = user?.id ?? null;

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

      const preferredId = activeIdRef.current ?? readStoredActiveOrganizationId();
      const nextActiveId = resolveActiveOrganizationId(result.data, preferredId);
      organizationsRef.current = result.data;
      activeIdRef.current = nextActiveId;
      writeStoredActiveOrganizationId(nextActiveId);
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

    const preferredId = activeIdRef.current ?? readStoredActiveOrganizationId();
    const nextActiveId = resolveActiveOrganizationId(result.data, preferredId);
    organizationsRef.current = result.data;
    activeIdRef.current = nextActiveId;
    writeStoredActiveOrganizationId(nextActiveId);
    setOrganizations(result.data);
    setActiveId(nextActiveId);
    setError(null);
    setLoadedForUserId(userId);
    return result.data;
  }, [userId]);

  const switchOrganization = useCallback((orgId: string): void => {
    const match = organizationsRef.current.find((org) => org.id === orgId);
    if (match === undefined) return;
    activeIdRef.current = match.id;
    writeStoredActiveOrganizationId(match.id);
    setActiveId(match.id);
  }, []);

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
