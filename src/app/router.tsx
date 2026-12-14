import { createBrowserRouter, type RouteObject } from 'react-router';

import { RootLayout } from '@/app/RootLayout';
import { DashboardLayout } from '@/features/dashboard/DashboardLayout';
import { DashboardOverview } from '@/features/dashboard/DashboardOverview';
import { NotFoundPage } from '@/features/errors/NotFoundPage';
import { RouteErrorPage } from '@/features/errors/RouteErrorPage';
import { LandingPage } from '@/features/landing/LandingPage';
import { ROUTES } from '@/routes/paths';

/**
 * Route table, exported separately so tests can mount it in memory.
 *
 * The `/dashboard` branch is intentionally NOT protected: authentication lands
 * in Step 1.3. Until then this build must not be deployed as a working product.
 */
export const appRoutes: RouteObject[] = [
  {
    path: ROUTES.home,
    element: <RootLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <LandingPage /> },
      {
        path: 'dashboard',
        element: <DashboardLayout />,
        children: [{ index: true, element: <DashboardOverview /> }],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const appRouter = createBrowserRouter(appRoutes);
