import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { Alert } from '@/components/ui/Alert';
import { buttonStyles } from '@/components/ui/button-styles';
import { exchangeCodeForSession } from '@/features/auth/api';
import { useAuth } from '@/features/auth/auth-context';
import { AuthLoading } from '@/features/auth/AuthLoading';
import { AuthShell } from '@/features/auth/AuthShell';
import { resolveSafeRedirect } from '@/features/auth/redirect';
import { ROUTES } from '@/routes/paths';

/**
 * Completes the PKCE flow for email confirmation and password-recovery links.
 * `next` is validated as an in-app path so the callback cannot be used as an
 * open redirect.
 */
export function AuthCallbackPage() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [exchangeResult, setExchangeResult] = useState<'pending' | 'exchanged' | 'error'>(
    'pending',
  );
  const startedRef = useRef(false);

  const code = searchParams.get('code');
  const next = resolveSafeRedirect(searchParams.get('next'), ROUTES.dashboard);
  const hasCode = code !== null && code !== '';

  useEffect(() => {
    if (startedRef.current || code === null || code === '') return;
    startedRef.current = true;

    const exchange = async (): Promise<void> => {
      const result = await exchangeCodeForSession(code);
      setExchangeResult(result.ok ? 'exchanged' : 'error');
    };

    void exchange();
  }, [code]);

  useEffect(() => {
    if (exchangeResult === 'exchanged' && user !== null) {
      void navigate(next, { replace: true });
    }
  }, [exchangeResult, user, next, navigate]);

  const status: 'pending' | 'exchanged' | 'error' = hasCode ? exchangeResult : 'error';

  if (status === 'error') {
    return (
      <AuthShell
        title="This link did not work"
        description="The sign-in link is invalid or has expired."
        footer={
          <p>
            Need a new link?{' '}
            <Link
              to={ROUTES.forgotPassword}
              className="font-medium text-accent underline-offset-4 hover:underline"
            >
              Request a password reset
            </Link>
          </p>
        }
      >
        <div className="space-y-4">
          <Alert variant="error">
            We could not verify this link. Request a new one and try again.
          </Alert>
          <Link
            to={ROUTES.login}
            className={buttonStyles({ variant: 'secondary', className: 'w-full' })}
          >
            Back to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }

  // 'pending' and 'exchanged' both show the loading state; 'exchanged' waits
  // for the provider to expose the user before the redirect effect fires.
  return <AuthLoading />;
}
