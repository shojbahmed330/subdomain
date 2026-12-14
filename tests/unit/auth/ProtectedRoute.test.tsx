import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';

import type { AuthContextValue } from '@/features/auth/auth-context';
import { AuthContext } from '@/features/auth/auth-context';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { authenticatedAuth, createAuthValue } from './test-auth';

function LoginProbe() {
  const location = useLocation();
  const state = location.state as { readonly from?: string } | null;
  return <div>Login page from={state?.from ?? 'none'}</div>;
}

function renderProtected(auth: AuthContextValue, entry = '/dashboard?tab=1') {
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/login" element={<LoginProbe />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <div>Secret dashboard</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('ProtectedRoute', () => {
  it('shows a loading state while the session is being resolved', () => {
    renderProtected(createAuthValue({ isLoading: true }));

    expect(screen.getByRole('status')).toHaveTextContent('Checking your session');
    expect(screen.queryByText('Secret dashboard')).toBeNull();
    expect(screen.queryByText(/Login page/)).toBeNull();
  });

  it('redirects signed-out visitors to /login and preserves the intended path', () => {
    renderProtected(createAuthValue({ user: null, session: null }));

    expect(screen.getByText('Login page from=/dashboard?tab=1')).toBeInTheDocument();
    expect(screen.queryByText('Secret dashboard')).toBeNull();
  });

  it('renders children when a user is present', () => {
    renderProtected(authenticatedAuth());

    expect(screen.getByText('Secret dashboard')).toBeInTheDocument();
    expect(screen.queryByText(/Login page/)).toBeNull();
  });
});
