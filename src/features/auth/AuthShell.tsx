import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { APP_NAME } from '@/config/app';
import { ROUTES } from '@/routes/paths';

export interface AuthShellProps {
  readonly title: string;
  readonly description?: string | undefined;
  readonly children: ReactNode;
  readonly footer?: ReactNode | undefined;
}

/** Shared frame for the public authentication pages. */
export function AuthShell({ title, description, children, footer }: AuthShellProps) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="px-4 py-5 sm:px-6">
        <div className="mx-auto flex w-full max-w-5xl">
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
        </div>
      </header>

      <main
        id="main"
        className="flex flex-1 items-start justify-center px-4 pb-16 pt-2 sm:items-center sm:px-6"
      >
        <div className="glass-panel w-full max-w-md rounded-2xl border p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Account</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">{title}</h1>
          {description !== undefined ? (
            <p className="mt-2 text-sm leading-relaxed text-muted">{description}</p>
          ) : null}

          <div className="mt-6">{children}</div>

          {footer !== undefined ? (
            <div className="mt-6 border-t border-line pt-4 text-sm text-muted">{footer}</div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
