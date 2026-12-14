import { useState } from 'react';

import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/auth-context';
import { ROUTES } from '@/routes/paths';

export interface DashboardAccountProps {
  /** Called before leaving the page, e.g. to close the mobile drawer. */
  readonly onSignedOut?: () => void;
}

/**
 * Shows who is signed in (email from AuthProvider, not the profiles table yet)
 * and signs the user out.
 *
 * After a successful sign-out the browser performs a full document navigation
 * to the landing page. That resets every in-memory provider (including the
 * Router and Query caches) and removes any race with ProtectedRoute redirecting
 * the now-unauthenticated dashboard to /login.
 */
export function DashboardAccount({ onSignedOut }: DashboardAccountProps) {
  const { user, signOut } = useAuth();
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignOut = async (): Promise<void> => {
    setIsPending(true);
    setError(null);

    const result = await signOut();

    if (!result.ok) {
      setError(result.error.message);
      setIsPending(false);
      return;
    }

    onSignedOut?.();
    globalThis.location.replace(ROUTES.home);
  };

  return (
    <div className="space-y-3 rounded-xl border border-line bg-raised/50 p-3">
      <div className="space-y-0.5">
        <p className="text-xs text-muted">Signed in as</p>
        <p className="truncate text-sm font-medium text-ink" title={user?.email ?? undefined}>
          {user?.email ?? 'Unknown user'}
        </p>
      </div>

      <Button
        variant="secondary"
        size="sm"
        className="w-full"
        disabled={isPending}
        onClick={() => {
          void handleSignOut();
        }}
      >
        {isPending ? 'Signing out…' : 'Sign out'}
      </Button>

      {error !== null ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
