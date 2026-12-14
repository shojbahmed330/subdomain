import { isRouteErrorResponse, Link, useRouteError } from 'react-router';

import { buttonStyles } from '@/components/ui/button-styles';
import { ROUTES } from '@/routes/paths';

/**
 * Router-level error element. Like the global boundary it renders a generic
 * message: raw error text is logged by React Router, never printed to users.
 */
export function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <main id="main" className="mx-auto flex w-full max-w-2xl flex-col px-4 py-16 sm:px-6 sm:py-24">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-danger">
        {notFound ? 'Error 404' : 'Unexpected error'}
      </p>
      <h1 className="mt-3 text-3xl font-semibold text-ink sm:text-4xl">
        {notFound ? 'Page not found' : 'This page could not be loaded'}
      </h1>
      <p className="mt-4 text-muted">
        {notFound
          ? 'This address does not match any page in the dashboard.'
          : 'A navigation error interrupted this page. No data was changed.'}
      </p>

      <div className="mt-8">
        <Link to={ROUTES.home} className={buttonStyles()}>
          Back to the home page
        </Link>
      </div>
    </main>
  );
}
