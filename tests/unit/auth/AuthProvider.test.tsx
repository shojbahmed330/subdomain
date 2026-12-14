import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Session } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuth } from '@/features/auth/auth-context';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { makeSession, makeUser } from './test-auth';

const api = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  resetPassword: vi.fn(),
}));

vi.mock('@/features/auth/api', () => api);

function Probe() {
  const { user, session, isLoading, signIn, signOut } = useAuth();

  return (
    <div>
      <p data-testid="loading">{String(isLoading)}</p>
      <p data-testid="email">{user?.email ?? 'none'}</p>
      <p data-testid="session">{session === null ? 'no' : 'yes'}</p>
      <button
        type="button"
        onClick={() => {
          void signIn('ada@example.test', 'secret-password');
        }}
      >
        do-sign-in
      </button>
      <button
        type="button"
        onClick={() => {
          void signOut();
        }}
      >
        do-sign-out
      </button>
    </div>
  );
}

let authChangeHandler: ((session: Session | null) => void) | null = null;
let unsubscribe = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  authChangeHandler = null;
  unsubscribe = vi.fn();
  api.getSession.mockResolvedValue({ ok: true, data: null });
  api.onAuthStateChange.mockImplementation((handler: (session: Session | null) => void) => {
    authChangeHandler = handler;
    return unsubscribe;
  });
});

describe('AuthProvider', () => {
  it('renders children and settles to a signed-out state when there is no session', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('loading')).toHaveTextContent('true');
    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('email')).toHaveTextContent('none');
    expect(screen.getByTestId('session')).toHaveTextContent('no');
    expect(api.getSession).toHaveBeenCalledTimes(1);
  });

  it('unsubscribes from auth state changes on unmount', async () => {
    const { unmount } = render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('loads an existing session from getSession', async () => {
    api.getSession.mockResolvedValue({
      ok: true,
      data: makeSession(makeUser({ email: 'existing@example.test' })),
    });

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('email')).toHaveTextContent('existing@example.test');
    });
    expect(screen.getByTestId('session')).toHaveTextContent('yes');
  });

  it('updates state when Supabase emits an auth state change', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    act(() => {
      authChangeHandler?.(makeSession(makeUser({ email: 'live@example.test' })));
    });

    expect(screen.getByTestId('email')).toHaveTextContent('live@example.test');
    expect(screen.getByTestId('session')).toHaveTextContent('yes');

    act(() => {
      authChangeHandler?.(null);
    });

    expect(screen.getByTestId('email')).toHaveTextContent('none');
    expect(screen.getByTestId('session')).toHaveTextContent('no');
  });

  it('signs in and exposes the resolved session', async () => {
    const session = makeSession(makeUser({ email: 'signed-in@example.test' }));
    api.signIn.mockResolvedValue({ ok: true, data: undefined });
    api.getSession
      .mockResolvedValueOnce({ ok: true, data: null })
      .mockResolvedValue({ ok: true, data: session });

    const user = userEvent.setup();
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    await user.click(screen.getByRole('button', { name: 'do-sign-in' }));

    await waitFor(() => {
      expect(screen.getByTestId('email')).toHaveTextContent('signed-in@example.test');
    });
    expect(api.signIn).toHaveBeenCalledWith('ada@example.test', 'secret-password');
  });

  it('clears the session after signOut', async () => {
    api.getSession.mockResolvedValue({
      ok: true,
      data: makeSession(makeUser({ email: 'leaving@example.test' })),
    });
    api.signOut.mockResolvedValue({ ok: true, data: undefined });

    const user = userEvent.setup();
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('email')).toHaveTextContent('leaving@example.test');
    });

    await user.click(screen.getByRole('button', { name: 'do-sign-out' }));

    await waitFor(() => {
      expect(screen.getByTestId('email')).toHaveTextContent('none');
    });
    expect(screen.getByTestId('session')).toHaveTextContent('no');
    expect(api.signOut).toHaveBeenCalledTimes(1);
  });

  it('keeps the session when signOut fails', async () => {
    api.getSession.mockResolvedValue({
      ok: true,
      data: makeSession(makeUser({ email: 'still-here@example.test' })),
    });
    api.signOut.mockResolvedValue({
      ok: false,
      error: {
        code: 'network',
        message: 'Unable to reach the authentication service. Please try again.',
      },
    });

    const user = userEvent.setup();
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('email')).toHaveTextContent('still-here@example.test');
    });

    await user.click(screen.getByRole('button', { name: 'do-sign-out' }));

    await waitFor(() => {
      expect(api.signOut).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('email')).toHaveTextContent('still-here@example.test');
  });
});
