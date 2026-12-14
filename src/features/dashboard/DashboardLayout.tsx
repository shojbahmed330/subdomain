import { useCallback, useRef, useState } from 'react';
import { Link, Outlet } from 'react-router';
import { Menu } from 'lucide-react';

import { useAppConfig } from '@/app/app-config-context';
import { Button } from '@/components/ui/Button';
import { APP_NAME } from '@/config/app';
import { DashboardAccount } from '@/features/dashboard/DashboardAccount';
import { DashboardNav } from '@/features/dashboard/DashboardNav';
import { MobileNavDrawer } from '@/features/dashboard/MobileNavDrawer';
import { ActiveOrganizationSummary } from '@/features/organizations/ActiveOrganizationSummary';
import { OrganizationSwitcher } from '@/features/organizations/OrganizationSwitcher';
import { ROUTES } from '@/routes/paths';

const NAV_ID = 'dashboard-nav';

/**
 * Dashboard shell: persistent sidebar from the `lg` breakpoint up, accessible
 * drawer below it. Needs no data and shows no counts or activity.
 */
export function DashboardLayout() {
  const { environment, sitesRootDomain } = useAppConfig();
  const [isNavOpen, setIsNavOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeNav = useCallback(() => {
    setIsNavOpen(false);
    // Returning focus to the opener is what makes the drawer keyboard-friendly.
    triggerRef.current?.focus();
  }, []);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside
        aria-label="Dashboard sidebar"
        className="glass-panel hidden border-r lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:gap-6 lg:p-4"
      >
        <Link
          to={ROUTES.dashboard}
          className="flex items-center gap-2 rounded-lg px-1 py-2 text-base font-semibold text-ink no-underline"
        >
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-lg border border-line bg-raised text-sm text-accent"
          >
            S
          </span>
          {APP_NAME}
        </Link>

        <OrganizationSwitcher />

        <ActiveOrganizationSummary className="rounded-xl border border-line bg-raised/40 p-3" />

        <DashboardNav />

        <div className="mt-auto space-y-3">
          <div className="space-y-2 rounded-xl border border-line bg-raised/50 p-3 text-xs text-muted">
            <p>
              Customer sites publish under{' '}
              <span className="font-mono text-ink">{sitesRootDomain}</span>
            </p>
            <p>
              Environment: <span className="text-ink">{environment}</span>
            </p>
          </div>
          <DashboardAccount />
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="glass-panel sticky top-0 z-30 flex items-center gap-3 border-b px-4 py-3 lg:hidden">
          <Button
            ref={triggerRef}
            variant="secondary"
            size="sm"
            aria-expanded={isNavOpen}
            aria-controls={NAV_ID}
            aria-label="Open navigation"
            onClick={() => {
              setIsNavOpen(true);
            }}
          >
            <Menu aria-hidden="true" className="size-4" />
          </Button>

          <span className="text-sm font-semibold text-ink">{APP_NAME}</span>
          <span className="ml-auto text-xs uppercase tracking-wide text-muted">{environment}</span>
        </header>

        <main id="main" className="flex-1 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
          <Outlet />
        </main>
      </div>

      {isNavOpen ? <MobileNavDrawer id={NAV_ID} onClose={closeNav} /> : null}
    </div>
  );
}
