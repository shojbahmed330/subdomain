import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Button } from '@/components/ui/Button';
import { buttonStyles } from '@/components/ui/button-styles';
import { ROUTES } from '@/routes/paths';

export interface ErrorBoundaryProps {
  readonly children: ReactNode;
  /** Optional hook for host-level recovery (for example a hard navigation). */
  readonly onReset?: () => void;
}

interface ErrorBoundaryState {
  readonly error: Error | null;
}

/**
 * Last line of defence for render-time failures. It shows a generic message
 * (never the raw error text) and offers a recovery action. Route-level errors
 * are handled separately by the router's errorElement.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Details stay in the console: the fallback UI must not expose internals.
    console.error('[Subdomain] unhandled render error', error, info.componentStack);
  }

  private readonly handleRetry = (): void => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  override render(): ReactNode {
    if (this.state.error === null) {
      return this.props.children;
    }

    return (
      <main
        id="main"
        className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center px-4 py-16"
      >
        <div role="alert" className="glass-panel rounded-2xl border p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-danger">
            Unexpected error
          </p>
          <h1 className="mt-3 text-2xl font-semibold sm:text-3xl">Something went wrong</h1>
          <p className="mt-3 text-muted">
            This screen failed to render. Nothing was submitted and no data was changed.
          </p>
          <p className="mt-1 text-sm text-muted">
            Technical details were written to the browser console.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button onClick={this.handleRetry}>Try again</Button>
            <a href={ROUTES.home} className={buttonStyles({ variant: 'secondary' })}>
              Return to the home page
            </a>
          </div>
        </div>
      </main>
    );
  }
}
