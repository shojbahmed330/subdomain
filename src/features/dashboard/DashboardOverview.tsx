import { Link } from 'react-router';

import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { buttonStyles } from '@/components/ui/button-styles';
import { useOrganization } from '@/features/organizations/organization-context';
import { ROUTES } from '@/routes/paths';

const FUTURE_SECTIONS = ['Domains', 'Deploys', 'Billing'] as const;

/**
 * Organization-scoped overview. Shows only real data that exists today — the
 * active organization and the viewer's role — plus a clearly marked static
 * placeholder and links to built routes. No counts, charts or simulated data.
 */
export function DashboardOverview() {
  const { activeOrganization, isLoading, error, refreshOrganizations } = useOrganization();

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Dashboard</p>
        <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Overview</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
          Your websites, subdomains, and deployments will appear here.
        </p>
      </header>

      <section aria-labelledby="organization-title" className="mt-8">
        <h2
          id="organization-title"
          className="text-sm font-semibold uppercase tracking-wide text-muted"
        >
          Active organization
        </h2>

        {isLoading && activeOrganization === null ? (
          <p role="status" className="mt-3 text-sm text-muted">
            Loading organization…
          </p>
        ) : activeOrganization === null ? (
          <div className="mt-3 space-y-3">
            {error !== null ? (
              <>
                <Alert variant="error">{error}</Alert>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void refreshOrganizations();
                  }}
                >
                  Try again
                </Button>
              </>
            ) : (
              <Alert variant="info">
                You don&apos;t belong to any organization yet. Use the organization switcher to
                create one.
              </Alert>
            )}
          </div>
        ) : (
          <dl className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
              <dt className="text-sm text-muted">Organization</dt>
              <dd className="text-sm font-medium text-ink">{activeOrganization.name}</dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
              <dt className="text-sm text-muted">Your role</dt>
              <dd>
                <Badge>{activeOrganization.role}</Badge>
              </dd>
            </div>
          </dl>
        )}
      </section>

      <section aria-labelledby="workspace-title" className="mt-8">
        <h2
          id="workspace-title"
          className="text-sm font-semibold uppercase tracking-wide text-muted"
        >
          Workspace
        </h2>
        <div className="mt-3 rounded-2xl border border-dashed border-line bg-surface/40 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-ink">
              Placeholder — no workspace data exists yet.
            </p>
            <Badge>Placeholder</Badge>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Your websites, subdomains, and deployments will appear here once those features are
            built. Nothing on this page is simulated data.
          </p>
        </div>
      </section>

      <section aria-labelledby="shortcuts-title" className="mt-8">
        <h2
          id="shortcuts-title"
          className="text-sm font-semibold uppercase tracking-wide text-muted"
        >
          Shortcuts
        </h2>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <Link to={ROUTES.sites} className={buttonStyles({ variant: 'secondary' })}>
            Manage sites
          </Link>
          <Link to={ROUTES.team} className={buttonStyles({ variant: 'secondary' })}>
            Manage members
          </Link>
        </div>
      </section>

      <section aria-labelledby="coming-soon-title" className="mt-8">
        <h2
          id="coming-soon-title"
          className="text-sm font-semibold uppercase tracking-wide text-muted"
        >
          Coming soon
        </h2>
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
          {FUTURE_SECTIONS.map((label) => (
            <li key={label} className="flex items-center justify-between gap-3 px-4 py-3">
              <span aria-disabled="true" className="text-sm text-muted">
                {label}
              </span>
              <Badge>Coming soon</Badge>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
