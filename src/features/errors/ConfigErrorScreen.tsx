import type { EnvIssue } from '@/config/env';
import { ENV_VARIABLES } from '@/config/env';

export interface ConfigErrorScreenProps {
  readonly issues: readonly EnvIssue[];
}

/**
 * Shown instead of the app when environment validation fails. It names the
 * variables and the rule that failed, and never prints the supplied values.
 */
export function ConfigErrorScreen({ issues }: ConfigErrorScreenProps) {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center px-4 py-16 sm:px-6"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-danger">
        Configuration error
      </p>
      <h1 className="mt-3 text-2xl font-semibold text-ink sm:text-3xl">This build cannot start</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
        One or more environment variables are missing or invalid. Fix them, then reload the page.
        Values are never displayed here.
      </p>

      <ul className="mt-6 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
        {issues.map((issue) => (
          <li
            key={issue.variable}
            className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
          >
            <code className="font-mono text-sm text-ink">{issue.variable}</code>
            <span className="text-sm text-muted">{issue.message}</span>
          </li>
        ))}
      </ul>

      <p className="mt-6 text-sm leading-relaxed text-muted">
        Expected variables: {ENV_VARIABLES.join(', ')}. For local development copy
        <code className="mx-1 rounded bg-raised px-1.5 py-0.5 font-mono text-xs text-ink">
          .env.example
        </code>
        to
        <code className="mx-1 rounded bg-raised px-1.5 py-0.5 font-mono text-xs text-ink">
          .env.local
        </code>
        and fill it in. In deployment, set the same variables in the hosting platform.
      </p>
    </main>
  );
}
