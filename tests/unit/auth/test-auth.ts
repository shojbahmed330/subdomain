import type { Session, User } from '@supabase/supabase-js';
import { vi } from 'vitest';

import type { AuthResult } from '@/features/auth/api';
import type { AuthContextValue } from '@/features/auth/auth-context';

/** Minimal User-shaped fixture for tests. Not a real Supabase object. */
export function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'ada@example.test',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    phone: '',
    confirmed_at: '2026-01-01T00:00:00.000Z',
    last_sign_in_at: '2026-01-01T00:00:00.000Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    identities: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    is_anonymous: false,
    ...overrides,
  };
}

export function makeSession(user: User = makeUser(), overrides: Partial<Session> = {}): Session {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_in: 3600,
    expires_at: 1_900_000_000,
    token_type: 'bearer',
    user,
    ...overrides,
  } as unknown as Session;
}

const OK_RESULT: AuthResult = { ok: true, data: undefined };

export function createAuthValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    user: null,
    session: null,
    isLoading: false,
    signIn: vi.fn(() => Promise.resolve(OK_RESULT)),
    signUp: vi.fn(() =>
      Promise.resolve({ ok: true as const, data: { requiresEmailConfirmation: false } }),
    ),
    signOut: vi.fn(() => Promise.resolve(OK_RESULT)),
    resetPassword: vi.fn(() => Promise.resolve(OK_RESULT)),
    ...overrides,
  };
}

export function authenticatedAuth(email = 'ada@example.test'): AuthContextValue {
  const user = makeUser({ email });
  return createAuthValue({ user, session: makeSession(user) });
}
