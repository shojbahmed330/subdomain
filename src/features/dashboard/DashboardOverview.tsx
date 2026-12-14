import { useAppConfig } from '@/app/app-config-context';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useOrganization } from '@/features/organizations/organization-context';

export function DashboardOverview() {
  const { environment, sitesRootDomain, dashboardUrl } = useAppConfig();
  const {
    activeOrganization,
    isLoading: orgLoading,
    error: orgError,
    refreshOrganizations,
  } = useOrganization();

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Dashboard</p>
        <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Overview</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
          This is the Phase 1 foundation shell. Account management works; site management, domains,
          deploys and billing are not built yet.
        </p>
      </header>

      <section aria-labelledby="organization-title" className="mt-8">
        <h2
          id="organization-title"
          className="text-sm font-semibold uppercase tracking-wide text-muted"
        >
          Active organization
        </h2>

        {orgLoading && activeOrganization === null ? (
          <p role="status" className="mt-3 text-sm text-muted">
            Loading organization…
          </p>
        ) : activeOrganization === null ? (
          <div className="mt-3 space-y-3">
            <Alert variant="error">
              {orgError ?? 'No organization is available for your account.'}
            </Alert>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void refreshOrganizations();
              }}
            >
              Try again
            </Button>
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

      <section aria-labelledby="config-title" className="mt-8">
        <h2 id="config-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
          Active configuration
        </h2>
        <dl className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
            <dt className="text-sm text-muted">Environment</dt>
            <dd className="font-mono text-sm text-ink">{environment}</dd>
          </div>
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
            <dt className="text-sm text-muted">Sites root domain</dt>
            <dd className="font-mono text-sm text-ink">{sitesRootDomain}</dd>
          </div>
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
            <dt className="text-sm text-muted">Dashboard origin</dt>
            <dd className="font-mono text-sm break-all text-ink">{dashboardUrl}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="next-title" className="mt-8">
        <h2 id="next-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
          Actions
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled aria-describedby="new-site-hint">
            New site
          </Button>
          <p id="new-site-hint" className="flex items-center gap-2 text-sm text-muted">
            <Badge>Coming soon</Badge>
            Site creation arrives with the sites feature.
          </p>
        </div>
      </section>

      <aside
        aria-labelledby="phase-note-title"
        className="mt-8 rounded-2xl border border-line bg-raised/40 p-5"
      >
        <h2 id="phase-note-title" className="text-base font-semibold text-ink">
          Phase 1 foundation
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Accounts, email sign-in and the control-plane database are in place. Sites, domains,
          deploys and billing are still planned; roles and organizations arrive in Phase 2.
        </p>
      </aside>
    </div>
  );
}
