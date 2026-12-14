import { Link } from 'react-router';

import { buttonStyles } from '@/components/ui/button-styles';
import { ROUTES } from '@/routes/paths';

export function NotFoundPage() {
  return (
    <main id="main" className="mx-auto flex w-full max-w-2xl flex-col px-4 py-16 sm:px-6 sm:py-24">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Error 404</p>
      <h1 className="mt-3 text-3xl font-semibold text-ink sm:text-4xl">Page not found</h1>
      <p className="mt-4 text-muted">
        This address does not match any page in the dashboard. Check the link, or start again from
        the home page.
      </p>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link to={ROUTES.home} className={buttonStyles()}>
          Back to the home page
        </Link>
        <Link to={ROUTES.dashboard} className={buttonStyles({ variant: 'secondary' })}>
          Open the dashboard
        </Link>
      </div>
    </main>
  );
}
