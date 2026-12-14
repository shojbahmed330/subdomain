import { useAppConfig } from '@/app/app-config-context';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

export function DashboardOverview() {
  const { environment, sitesRootDomain, dashboardUrl } = useAppConfig();

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Dashboard</p>
        <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Overview</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
          This is the Phase 1 foundation shell. Site management, domains, deploys and billing are
          not built yet, so nothing on this page is interactive.
        </p>
      </header>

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
            Site creation needs the Step 1.2 control plane.
          </p>
        </div>
      </section>

      <aside
        aria-labelledby="auth-warning-title"
        className="mt-8 rounded-2xl border border-danger/40 bg-danger/5 p-5"
      >
        <h2 id="auth-warning-title" className="text-base font-semibold text-ink">
          Authentication is not wired yet
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Step 1.3 adds sign-in and tenant scoping. Until then this dashboard is publicly reachable
          and must not be deployed as a working product.
        </p>
      </aside>
    </div>
  );
}
