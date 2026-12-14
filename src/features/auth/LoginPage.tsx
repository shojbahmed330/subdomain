import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useAuth } from '@/features/auth/auth-context';
import { AuthShell } from '@/features/auth/AuthShell';
import { readMessageFromState, readRedirectFromState } from '@/features/auth/redirect';
import { signInSchema, type SignInValues } from '@/features/auth/schemas';
import { ROUTES } from '@/routes/paths';

const LINK_CLASS = 'font-medium text-accent underline-offset-4 hover:underline';

export function LoginPage() {
  const { signIn, user, isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  });

  const redirectTo = readRedirectFromState(location.state);
  const statusMessage = readMessageFromState(location.state);

  if (!isLoading && user !== null) {
    return <Navigate to={redirectTo} replace />;
  }

  const onSubmit = async (values: SignInValues): Promise<void> => {
    setFormError(null);
    const result = await signIn(values.email, values.password);

    if (!result.ok) {
      setFormError(result.error.message);
      return;
    }

    await navigate(redirectTo, { replace: true });
  };

  return (
    <AuthShell
      title="Sign in"
      description="Welcome back. Enter your email and password to open the dashboard."
      footer={
        <p>
          New here?{' '}
          <Link to={ROUTES.signup} state={{ from: redirectTo }} className={LINK_CLASS}>
            Create an account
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
        {statusMessage !== null ? <Alert variant="success">{statusMessage}</Alert> : null}
        {formError !== null ? <Alert variant="error">{formError}</Alert> : null}

        <TextField
          id="login-email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>

        <p className="text-sm">
          <Link
            to={ROUTES.forgotPassword}
            className="text-muted underline-offset-4 hover:text-ink hover:underline"
          >
            Forgot your password?
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
