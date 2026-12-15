import { createBrowserRouter, type RouteObject } from 'react-router';

import { RootLayout } from '@/app/RootLayout';
import { AuthCallbackPage } from '@/features/auth/AuthCallbackPage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { SignupPage } from '@/features/auth/SignupPage';
import { DashboardLayout } from '@/features/dashboard/DashboardLayout';
import { DashboardOverview } from '@/features/dashboard/DashboardOverview';
import { NotFoundPage } from '@/features/errors/NotFoundPage';
import { RouteErrorPage } from '@/features/errors/RouteErrorPage';
import { LandingPage } from '@/features/landing/LandingPage';
import { InvitationPage } from '@/features/organizations/InvitationPage';
import { TeamPage } from '@/features/organizations/TeamPage';
import { SiteDetailPage } from '@/features/sites/SiteDetailPage';
import { SitesPage } from '@/features/sites/SitesPage';
import { ROUTES } from '@/routes/paths';

/**
 * Route table, exported separately so tests can mount it in memory.
 *
 * Public routes: `/`, `/login`, `/signup`, `/forgot-password`,
 * `/reset-password` (requires a recovery session inside the page) and
 * `/auth/callback`. The `/dashboard` branch is wrapped in `<ProtectedRoute />`,
 * which redirects unauthenticated visitors to `/login`.
 */
export const appRoutes: RouteObject[] = [
  {
    path: ROUTES.home,
    element: <RootLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <LandingPage /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'signup', element: <SignupPage /> },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
      { path: 'reset-password', element: <ResetPasswordPage /> },
      { path: 'auth/callback', element: <AuthCallbackPage /> },
      { path: 'invitations/:token', element: <InvitationPage /> },
      {
        path: 'dashboard',
        element: (
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        ),
        children: [
          { index: true, element: <DashboardOverview /> },
          { path: 'team', element: <TeamPage /> },
          { path: 'sites', element: <SitesPage /> },
          { path: 'sites/:siteId', element: <SiteDetailPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const appRouter = createBrowserRouter(appRoutes);
