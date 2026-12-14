import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useAuth } from '@/features/auth/auth-context';
import { AuthShell } from '@/features/auth/AuthShell';
import { resetPasswordSchema, type ResetPasswordValues } from '@/features/auth/schemas';
import { ROUTES } from '@/routes/paths';

const LINK_CLASS = 'font-medium text-accent underline-offset-4 hover:underline';

export function ForgotPasswordPage() {
  const { resetPassword } = useAuth();
  const [status, setStatus] = useState<'idle' | 'sent' | 'network-error'>('idle');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ResetPasswordValues): Promise<void> => {
    const result = await resetPassword(values.email);

    // Any non-network outcome shows the same generic confirmation so the page
    // never reveals whether an account exists for the address.
    if (!result.ok && result.error.code === 'network') {
      setStatus('network-error');
      return;
    }

    setStatus('sent');
  };

  if (status === 'sent') {
    return (
      <AuthShell
        title="Check your email"
        footer={
          <p>
            Remembered your password?{' '}
            <Link to={ROUTES.login} className={LINK_CLASS}>
              Back to sign in
            </Link>
          </p>
        }
      >
        <Alert variant="success">
          If an account exists for that email address, a password reset link is on its way. Check
          your inbox.
        </Alert>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      description="Enter your email address and we will send you a link to choose a new password."
      footer={
        <p>
          Remembered your password?{' '}
          <Link to={ROUTES.login} className={LINK_CLASS}>
            Back to sign in
          </Link>
        </p>
      }
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          void handleSubmit(onSubmit)(event);
        }}
      >
        {status === 'network-error' ? (
          <Alert variant="error">
            Unable to reach the authentication service. Please try again.
          </Alert>
        ) : null}

        <TextField
          id="forgot-email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Sending…' : 'Send reset link'}
        </Button>
      </form>
    </AuthShell>
  );
}
