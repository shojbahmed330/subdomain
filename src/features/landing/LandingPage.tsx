import { Link } from 'react-router';
import { ArrowRight, Layers, ShieldCheck, Route as RouteIcon } from 'lucide-react';

import { Badge } from '@/components/ui/Badge';
import { buttonStyles } from '@/components/ui/button-styles';
import { useAppConfig } from '@/app/app-config-context';
import { APP_NAME, APP_TAGLINE } from '@/config/app';
import { ROUTES } from '@/routes/paths';

const FOUNDATION_ITEMS = [
  {
    icon: ShieldCheck,
    title: 'Validated configuration',
    body: 'Environment variables are parsed with Zod before the app starts. Invalid values show a named error screen instead of a blank page.',
  },
  {
    icon: RouteIcon,
    title: 'Accounts and protected routes',
    body: 'Email sign-up, sign-in, password reset and a protected dashboard. Every session is checked in Postgres with row level security.',
  },
  {
    icon: Layers,
    title: 'Failure handling',
    body: 'A global error boundary and a route-level error page keep render failures readable and recoverable.',
  },
] as const;

const PLANNED_ITEMS = [
  { phase: 'Step 1.4', title: 'Continuous integration' },
  { phase: 'Later', title: 'Site uploads, builds and publishing' },
  { phase: 'Later', title: 'Custom domains and DNS' },
  { phase: 'Later', title: 'GitHub deploys and billing' },
  { phase: 'Later', title: 'Roles and organizations' },
] as const;

export function LandingPage() {
  const { environment, sitesRootDomain, dashboardUrl } = useAppConfig();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="glass-panel sticky top-0 z-40 border-b">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link
            to={ROUTES.home}
            className="flex items-center gap-2 rounded-lg text-base font-semibold text-ink no-underline"
          >
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-lg border border-line bg-raised text-sm text-accent"
            >
              S
            </span>
            {APP_NAME}
          </Link>

          <nav aria-label="Primary">
            <ul className="flex items-center gap-2">
              <li>
                <Link
                  to={ROUTES.login}
                  className={buttonStyles({ variant: 'secondary', size: 'sm' })}
                >
                  Sign in
                </Link>
              </li>
              <li>
                <Link to={ROUTES.signup} className={buttonStyles({ size: 'sm' })}>
                  Get started
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <section aria-labelledby="hero-title" className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
            Phase 1 &middot; Foundation
          </p>
          <h1
            id="hero-title"
            className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl lg:text-5xl"
          >
            Give every customer site its own subdomain.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
            {APP_TAGLINE} Each published site will answer on
            <code className="mx-1 rounded bg-raised px-1.5 py-0.5 font-mono text-[0.9em] text-ink">
              &lt;handle&gt;.{sitesRootDomain}
            </code>
            while this dashboard stays on its own origin.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link to={ROUTES.signup} className={buttonStyles({ size: 'md' })}>
              Get started
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link to={ROUTES.login} className={buttonStyles({ variant: 'secondary' })}>
              Sign in
            </Link>
          </div>

          <p className="mt-6 text-sm text-muted">
            Environment: <span className="text-ink">{environment}</span>
          </p>
        </section>

        <section aria-labelledby="foundation-title" className="mt-16">
          <h2 id="foundation-title" className="text-xl font-semibold text-ink sm:text-2xl">
            Foundation in place
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-muted sm:text-base">
            This build contains structure and guard rails only. Accounts are real, but there is no
            site data, no charts and no simulated activity anywhere in the interface.
          </p>

          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FOUNDATION_ITEMS.map((item) => (
              <li key={item.title} className="glass-panel rounded-2xl border p-5">
                <item.icon aria-hidden="true" className="size-5 text-accent" />
                <h3 className="mt-3 text-base font-semibold text-ink">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{item.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="roadmap-title" id="roadmap" className="mt-16 scroll-mt-24">
          <h2 id="roadmap-title" className="text-xl font-semibold text-ink sm:text-2xl">
            Planned, not built
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-muted sm:text-base">
            Every item below is marked PLANNED in the architecture notes. None of it is available in
            this build.
          </p>

          <ul className="mt-6 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
            {PLANNED_ITEMS.map((item) => (
              <li
                key={item.title}
                className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="text-sm font-medium text-ink">{item.title}</span>
                <span className="flex items-center gap-3">
                  <span className="text-xs uppercase tracking-wide text-muted">{item.phase}</span>
                  <Badge>Planned</Badge>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <aside
          aria-labelledby="warning-title"
          className="mt-12 rounded-2xl border border-line bg-raised/40 p-5"
        >
          <h2 id="warning-title" className="text-base font-semibold text-ink">
            Phase 1 foundation, not a finished product
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            You can create an account and open the protected dashboard today. Publishing sites,
            custom domains, deploys and billing are still planned, and roles and organizations
            arrive in Phase 2.
          </p>
        </aside>
      </main>

      <footer className="mt-8 border-t border-line px-4 py-6 sm:px-6">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>
            {APP_NAME} &middot; Phase 1 foundation &middot; dashboard origin{' '}
            <span className="text-ink">{dashboardUrl}</span>
          </p>
          <p>
            Customer sites: <span className="text-ink">{sitesRootDomain}</span>
          </p>
        </div>
      </footer>
    </div>
  );
}
