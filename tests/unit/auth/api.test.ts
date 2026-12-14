import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';

import {
  AUTH_ERROR_MESSAGES,
  classifyAuthError,
  exchangeCodeForSession,
  getSession,
  onAuthStateChange,
  resetPassword,
  signIn,
  signOut,
  signUp,
  updatePassword,
} from '@/features/auth/api';
import { makeSession } from './test-auth';

const mocks = vi.hoisted(() => ({
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  exchangeCodeForSession: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({ auth: mocks }),
}));

const DASHBOARD_URL = 'http://localhost:5173';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('signIn', () => {
  it('calls signInWithPassword and returns ok on success', async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: null,
    });

    const result = await signIn('ada@example.test', 'secret-password');

    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: 'ada@example.test',
      password: 'secret-password',
    });
    expect(result).toEqual({ ok: true, data: undefined });
  });

  it('maps invalid login credentials to a friendly message without leaking the raw text', async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: {
        code: 'invalid_credentials',
        message: 'Invalid login credentials',
        status: 400,
        name: 'AuthApiError',
      },
    });

    const result = await signIn('ada@example.test', 'wrong');

    expect(result).toEqual({
      ok: false,
      error: { code: 'invalid_credentials', message: 'Incorrect email or password.' },
    });
    if (result.ok) return;
    expect(result.error.message).not.toContain('Invalid login credentials');
  });

  it('maps email not confirmed', async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: { code: 'email_not_confirmed', message: 'Email not confirmed', status: 400 },
    });

    const result = await signIn('ada@example.test', 'secret-password');

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'email_not_confirmed',
        message: 'Please check your email and confirm your account before signing in.',
      },
    });
  });

  it('maps network failures', async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 },
    });

    const result = await signIn('ada@example.test', 'secret-password');

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'network',
        message: 'Unable to reach the authentication service. Please try again.',
      },
    });
  });

  it('maps unknown errors to a generic message', async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: { message: 'Database error saving new user', status: 500, name: 'AuthApiError' },
    });

    const result = await signIn('ada@example.test', 'secret-password');

    expect(result).toEqual({
      ok: false,
      error: { code: 'unknown', message: 'Something went wrong. Please try again.' },
    });
  });
});

describe('signUp', () => {
  it('passes the configured callback URL and reports confirmation requirement', async () => {
    mocks.signUp.mockResolvedValue({
      data: { user: { id: 'user-1' }, session: null },
      error: null,
    });

    const result = await signUp('ada@example.test', 'password123');

    expect(mocks.signUp).toHaveBeenCalledWith({
      email: 'ada@example.test',
      password: 'password123',
      options: { emailRedirectTo: `${DASHBOARD_URL}/auth/callback` },
    });
    expect(result).toEqual({ ok: true, data: { requiresEmailConfirmation: true } });
  });

  it('reports an immediate session when confirmation is disabled', async () => {
    mocks.signUp.mockResolvedValue({
      data: { user: { id: 'user-1' }, session: { access_token: 'token' } },
      error: null,
    });

    const result = await signUp('ada@example.test', 'password123');

    expect(result).toEqual({ ok: true, data: { requiresEmailConfirmation: false } });
  });

  it('maps "User already registered"', async () => {
    mocks.signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: {
        code: 'user_already_exists',
        message: 'User already registered',
        status: 422,
        name: 'AuthApiError',
      },
    });

    const result = await signUp('ada@example.test', 'password123');

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'email_in_use',
        message: 'An account with this email already exists. Try signing in.',
      },
    });
  });
});

describe('signOut', () => {
  it('calls auth.signOut and reports errors', async () => {
    mocks.signOut.mockResolvedValueOnce({ error: null });
    expect(await signOut()).toEqual({ ok: true, data: undefined });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);

    mocks.signOut.mockResolvedValueOnce({
      error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
    });
    const failed = await signOut();
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.error.code).toBe('network');
  });
});

describe('resetPassword', () => {
  it('sends the recovery redirect through /auth/callback to /reset-password', async () => {
    mocks.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });

    const result = await resetPassword('ada@example.test');

    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith('ada@example.test', {
      redirectTo: `${DASHBOARD_URL}/auth/callback?next=%2Freset-password`,
    });
    expect(result).toEqual({ ok: true, data: undefined });
  });
});

describe('updatePassword', () => {
  it('calls updateUser with the new password', async () => {
    mocks.updateUser.mockResolvedValue({ data: { user: null }, error: null });

    const result = await updatePassword('new-password-123');

    expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'new-password-123' });
    expect(result).toEqual({ ok: true, data: undefined });
  });
});

describe('getSession', () => {
  it('returns the current session', async () => {
    const session = makeSession();
    mocks.getSession.mockResolvedValue({ data: { session }, error: null });

    const result = await getSession();

    expect(result).toEqual({ ok: true, data: session });
  });

  it('returns null when there is no session', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    expect(await getSession()).toEqual({ ok: true, data: null });
  });
});

describe('onAuthStateChange', () => {
  it('forwards sessions to the handler and unsubscribes on demand', () => {
    const unsubscribe = vi.fn();
    let registered: ((event: string, session: Session | null) => void) | undefined;
    mocks.onAuthStateChange.mockImplementation(
      (callback: (event: string, session: Session | null) => void) => {
        registered = callback;
        return { data: { subscription: { unsubscribe } } };
      },
    );

    const handler = vi.fn();
    const stop = onAuthStateChange(handler);
    const session = makeSession();

    registered?.('SIGNED_IN', session);
    expect(handler).toHaveBeenCalledWith(session);

    registered?.('SIGNED_OUT', null);
    expect(handler).toHaveBeenLastCalledWith(null);

    stop();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('exchangeCodeForSession', () => {
  it('exchanges the PKCE code and maps errors', async () => {
    mocks.exchangeCodeForSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    expect(await exchangeCodeForSession('code-123')).toEqual({ ok: true, data: undefined });
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith('code-123');

    mocks.exchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null },
      error: { message: 'Invalid flow state', status: 400, name: 'AuthApiError' },
    });
    const failed = await exchangeCodeForSession('expired-code');
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.error.message).toBe(AUTH_ERROR_MESSAGES.unknown);
  });
});

describe('classifyAuthError', () => {
  it('never returns raw Supabase text', () => {
    expect(classifyAuthError({ message: 'raw internal detail', status: 500 })).toEqual({
      code: 'unknown',
      message: 'Something went wrong. Please try again.',
    });
  });
});
