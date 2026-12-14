import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useAuth } from '@/features/auth/auth-context';
import { AuthShell } from '@/features/auth/AuthShell';
import { readRedirectFromState } from '@/features/auth/redirect';
import { signUpSchema, type SignUpValues } from '@/features/auth/schemas';
import { ROUTES } from '@/routes/paths';

const LINK_CLASS = 'font-medium text-accent underline-offset-4 hover:underline';

export function SignupPage() {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = readRedirectFromState(location.state);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { email: '', password: '', confirmPassword: '' },
  });

  const onSubmit = async (values: SignUpValues): Promise<void> => {
    setFormError(null);
    const result = await signUp(values.email, values.password);

    if (!result.ok) {
      setFormError(result.error.message);
      return;
    }

    if (result.data.requiresEmailConfirmation) {
      setConfirmationEmail(values.email);
      return;
    }

    await navigate(redirectTo, { replace: true });
  };

  if (confirmationEmail !== null) {
    return (
      <AuthShell
        title="Check your email"
        footer={
          <p>
            Already confirmed?{' '}
            <Link to={ROUTES.login} state={{ from: redirectTo }} className={LINK_CLASS}>
              Sign in
            </Link>
          </p>
        }
      >
        <Alert variant="success">
          We sent a confirmation link to <span className="font-medium">{confirmationEmail}</span>.
          Follow it to finish creating your account.
        </Alert>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      description="Start publishing customer sites on their own subdomains."
      footer={
        <p>
          Already have an account?{' '}
          <Link to={ROUTES.login} state={{ from: redirectTo }} className={LINK_CLASS}>
            Sign in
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
        {formError !== null ? <Alert variant="error">{formError}</Alert> : null}

        <TextField
          id="signup-email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          id="signup-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters."
          error={errors.password?.message}
          {...register('password')}
        />
        <TextField
          id="signup-confirm-password"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthShell>
  );
}
