import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';

import type { AuthResult } from '@/features/auth/api';

export interface SignUpOutcome {
  readonly requiresEmailConfirmation: boolean;
}

export interface AuthContextValue {
  readonly user: User | null;
  readonly session: Session | null;
  readonly isLoading: boolean;
  readonly signIn: (email: string, password: string) => Promise<AuthResult>;
  readonly signUp: (email: string, password: string) => Promise<AuthResult<SignUpOutcome>>;
  readonly signOut: () => Promise<AuthResult>;
  readonly resetPassword: (email: string) => Promise<AuthResult>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === null) {
    throw new Error('useAuth() must be used inside <AuthProvider>.');
  }
  return value;
}
