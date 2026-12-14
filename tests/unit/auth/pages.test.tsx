import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UserEvent } from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContextValue } from '@/features/auth/auth-context';
import { AuthContext } from '@/features/auth/auth-context';
import { AuthCallbackPage } from '@/features/auth/AuthCallbackPage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { SignupPage } from '@/features/auth/SignupPage';
import { authenticatedAuth, createAuthValue, makeSession } from './test-auth';
import type * as AuthApi from '@/features/auth/api';

const apiMocks = vi.hoisted(() => ({
  updatePassword: vi.fn(),
  exchangeCodeForSession: vi.fn(),
}));

vi.mock('@/features/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof AuthApi>();
  return {
    ...actual,
    updatePassword: apiMocks.updatePassword,
    exchangeCodeForSession: apiMocks.exchangeCodeForSession,
  };
});

type Entry = string | { readonly pathname: string; readonly state?: unknown };

function renderPage(entry: Entry, authOverrides: Partial<AuthContextValue> = {}) {
  const auth = createAuthValue(authOverrides);

  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/" element={<div>Landing target</div>} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/dashboard" element={<div>Dashboard target</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );

  return auth;
}

async function fillSignUp(user: UserEvent, email: string, password: string, confirm = password) {
  await user.type(screen.getByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.type(screen.getByLabelText('Confirm password'), confirm);
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.updatePassword.mockResolvedValue({ ok: true, data: undefined });
  apiMocks.exchangeCodeForSession.mockResolvedValue({ ok: true, data: undefined });
});

describe('LoginPage', () => {
  it('validates required fields and email format', async () => {
    const user = userEvent.setup();
    renderPage('/login');

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.type(screen.getByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
  });

  it('calls signIn and redirects to the intended path from location state', async () => {
    const user = userEvent.setup();
    const auth = renderPage({ pathname: '/login', state: { from: '/dashboard' } });

    await user.type(screen.getByLabelText('Email'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'secret-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Dashboard target')).toBeInTheDocument();
    expect(auth.signIn).toHaveBeenCalledWith('ada@example.test', 'secret-password');
  });

  it('shows the mapped error message returned by signIn', async () => {
    const user = userEvent.setup();
    const signIn = vi.fn(() =>
      Promise.resolve({
        ok: false as const,
        error: { code: 'invalid_credentials' as const, message: 'Incorrect email or password.' },
      }),
    );
    renderPage('/login', { signIn });

    await user.type(screen.getByLabelText('Email'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.');
    expect(screen.queryByText('Dashboard target')).toBeNull();
  });

  it('shows a one-off success message from location state', async () => {
    renderPage(
      { pathname: '/login', state: { message: 'Your password has been updated.' } },
      { user: null, session: null },
    );

    expect(await screen.findByText('Your password has been updated.')).toBeInTheDocument();
  });
});

describe('SignupPage', () => {
  it('validates email, password length and confirmation without calling the API', async () => {
    const user = userEvent.setup();
    const auth = renderPage('/signup');

    await user.type(screen.getByLabelText('Email'), 'bad');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.type(screen.getByLabelText('Confirm password'), 'different');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 8 characters.')).toBeInTheDocument();
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('shows a check-your-email message when confirmation is required', async () => {
    const user = userEvent.setup();
    const signUp = vi.fn(() =>
      Promise.resolve({ ok: true as const, data: { requiresEmailConfirmation: true } }),
    );
    renderPage('/signup', { signUp });

    await fillSignUp(user, 'new@example.test', 'password123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByText(/new@example\.test/)).toBeInTheDocument();
    expect(signUp).toHaveBeenCalledWith('new@example.test', 'password123');
    expect(screen.queryByText('Dashboard target')).toBeNull();
  });

  it('redirects to the dashboard when sign-up returns a session', async () => {
    const user = userEvent.setup();
    const auth = renderPage('/signup');

    await fillSignUp(user, 'new@example.test', 'password123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Dashboard target')).toBeInTheDocument();
    expect(auth.signUp).toHaveBeenCalledWith('new@example.test', 'password123');
  });

  it('shows the mapped sign-up error', async () => {
    const user = userEvent.setup();
    const signUp = vi.fn(() =>
      Promise.resolve({
        ok: false as const,
        error: {
          code: 'email_in_use' as const,
          message: 'An account with this email already exists. Try signing in.',
        },
      }),
    );
    renderPage('/signup', { signUp });

    await fillSignUp(user, 'taken@example.test', 'password123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email already exists. Try signing in.',
    );
  });
});

describe('ForgotPasswordPage', () => {
  it('validates the email and shows a generic confirmation after submitting', async () => {
    const user = userEvent.setup();
    const auth = renderPage('/forgot-password');

    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email'), 'ada@example.test');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByText(/If an account exists for that email address/)).toBeInTheDocument();
    expect(auth.resetPassword).toHaveBeenCalledWith('ada@example.test');
  });

  it('shows the same generic confirmation for a non-network failure (no enumeration)', async () => {
    const user = userEvent.setup();
    const resetPassword = vi.fn(() =>
      Promise.resolve({
        ok: false as const,
        error: { code: 'unknown' as const, message: 'Something went wrong. Please try again.' },
      }),
    );
    renderPage('/forgot-password', { resetPassword });

    await user.type(screen.getByLabelText('Email'), 'missing@example.test');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
  });

  it('shows a network error message instead of a false confirmation', async () => {
    const user = userEvent.setup();
    const resetPassword = vi.fn(() =>
      Promise.resolve({
        ok: false as const,
        error: {
          code: 'network' as const,
          message: 'Unable to reach the authentication service. Please try again.',
        },
      }),
    );
    renderPage('/forgot-password', { resetPassword });

    await user.type(screen.getByLabelText('Email'), 'ada@example.test');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to reach the authentication service. Please try again.',
    );
    expect(screen.queryByRole('heading', { name: 'Check your email' })).toBeNull();
  });
});

describe('ResetPasswordPage', () => {
  it('shows a loading state while the session is resolving', () => {
    renderPage('/reset-password', { isLoading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Checking your session');
  });

  it('redirects to /forgot-password when there is no recovery session', () => {
    renderPage('/reset-password', { session: null, user: null });
    expect(screen.getByRole('heading', { name: 'Reset your password' })).toBeInTheDocument();
  });

  it('updates the password, signs out and returns to /login with a success message', async () => {
    const user = userEvent.setup();
    const signOut = vi.fn(() => Promise.resolve({ ok: true as const, data: undefined }));
    renderPage('/reset-password', { session: makeSession(), user: null, signOut });

    expect(screen.getByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('New password'), 'newpassword123');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpassword123');
    await user.click(screen.getByRole('button', { name: 'Update password' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your password has been updated. Sign in with your new password.',
    );
    expect(apiMocks.updatePassword).toHaveBeenCalledWith('newpassword123');
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('validates mismatched passwords and shows mapped API errors', async () => {
    const user = userEvent.setup();
    renderPage('/reset-password', { session: makeSession(), user: null });

    await user.type(screen.getByLabelText('New password'), 'newpassword123');
    await user.type(screen.getByLabelText('Confirm new password'), 'different123');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(apiMocks.updatePassword).not.toHaveBeenCalled();

    apiMocks.updatePassword.mockResolvedValue({
      ok: false,
      error: { code: 'unknown', message: 'Something went wrong. Please try again.' },
    });

    await user.clear(screen.getByLabelText('Confirm new password'));
    await user.type(screen.getByLabelText('Confirm new password'), 'newpassword123');
    await user.click(screen.getByRole('button', { name: 'Update password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    );
  });
});

describe('AuthCallbackPage', () => {
  it('exchanges the code and redirects to the next path', async () => {
    const auth = authenticatedAuth();
    renderPage('/auth/callback?code=abc123&next=/dashboard', {
      user: auth.user,
      session: auth.session,
    });

    expect(await screen.findByText('Dashboard target')).toBeInTheDocument();
    expect(apiMocks.exchangeCodeForSession).toHaveBeenCalledWith('abc123');
  });

  it('shows an error page with a link to /login when the code is missing', async () => {
    renderPage('/auth/callback');

    expect(
      await screen.findByRole('heading', { name: 'This link did not work' }),
    ).toBeInTheDocument();
    expect(apiMocks.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  });

  it('shows an error page when the code exchange fails', async () => {
    apiMocks.exchangeCodeForSession.mockResolvedValue({
      ok: false,
      error: { code: 'unknown', message: 'Something went wrong. Please try again.' },
    });
    const auth = authenticatedAuth();
    renderPage('/auth/callback?code=expired', { user: auth.user, session: auth.session });

    expect(
      await screen.findByRole('heading', { name: 'This link did not work' }),
    ).toBeInTheDocument();
  });

  it('ignores external next targets and falls back to the dashboard', async () => {
    const auth = authenticatedAuth();
    renderPage('/auth/callback?code=abc123&next=https://evil.example/phish', {
      user: auth.user,
      session: auth.session,
    });

    expect(await screen.findByText('Dashboard target')).toBeInTheDocument();
  });

  it('ignores protocol-relative next targets', async () => {
    const auth = authenticatedAuth();
    renderPage('/auth/callback?code=abc123&next=//evil.example', {
      user: auth.user,
      session: auth.session,
    });

    expect(await screen.findByText('Dashboard target')).toBeInTheDocument();
  });
});
