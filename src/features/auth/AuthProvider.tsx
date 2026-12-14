import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';

import {
  getSession,
  onAuthStateChange,
  resetPassword as apiResetPassword,
  signIn as apiSignIn,
  signOut as apiSignOut,
  signUp as apiSignUp,
  type AuthResult,
} from '@/features/auth/api';
import {
  AuthContext,
  type AuthContextValue,
  type SignUpOutcome,
} from '@/features/auth/auth-context';

/**
 * Holds the Supabase session in memory for the React tree. Token persistence
 * is handled by supabase-js itself; nothing here writes to localStorage or
 * sessionStorage, and the session is never logged.
 */
export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChange((nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setIsLoading(false);
    });

    const loadInitialSession = async (): Promise<void> => {
      const result = await getSession();
      if (!active) return;
      if (result.ok) {
        setSession(result.data);
      }
      setIsLoading(false);
    };

    void loadInitialSession();

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    const result = await apiSignIn(email, password);
    if (result.ok) {
      // Resolve the session explicitly so navigation after sign-in never races
      // the provider's state update.
      const refreshed = await getSession();
      if (refreshed.ok) {
        setSession(refreshed.data);
      }
    }
    return result;
  }, []);

  const signUp = useCallback(
    async (email: string, password: string): Promise<AuthResult<SignUpOutcome>> =>
      apiSignUp(email, password),
    [],
  );

  const signOut = useCallback(async (): Promise<AuthResult> => {
    const result = await apiSignOut();
    if (result.ok) {
      setSession(null);
    }
    return result;
  }, []);

  const resetPassword = useCallback(
    async (email: string): Promise<AuthResult> => apiResetPassword(email),
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      isLoading,
      signIn,
      signUp,
      signOut,
      resetPassword,
    }),
    [session, isLoading, signIn, signUp, signOut, resetPassword],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
