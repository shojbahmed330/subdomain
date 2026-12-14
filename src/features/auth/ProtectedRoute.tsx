import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';

import { useAuth } from '@/features/auth/auth-context';
import { AuthLoading } from '@/features/auth/AuthLoading';
import { ROUTES } from '@/routes/paths';

/**
 * Guards a route: unauthenticated visitors are sent to /login with the path
 * they wanted preserved in `location.state.from`. While the session is being
 * resolved a minimal loading state is shown instead of the login page.
 */
export function ProtectedRoute({ children }: { readonly children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AuthLoading />;
  }

  if (user === null) {
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={ROUTES.login} replace state={{ from }} />;
  }

  return <>{children}</>;
}
