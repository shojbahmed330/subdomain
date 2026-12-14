import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router';

import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { updatePassword } from '@/features/auth/api';
import { useAuth } from '@/features/auth/auth-context';
import { AuthLoading } from '@/features/auth/AuthLoading';
import { AuthShell } from '@/features/auth/AuthShell';
import { updatePasswordSchema, type UpdatePasswordValues } from '@/features/auth/schemas';
import { ROUTES } from '@/routes/paths';

const LINK_CLASS = 'font-medium text-accent underline-offset-4 hover:underline';

/**
 * Only reachable with a recovery session created by the email link through
 * /auth/callback. Without a session the visitor is sent to /forgot-password.
 */
export function ResetPasswordPage() {
  const { session, isLoading, signOut } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<UpdatePasswordValues>({
    resolver: zodResolver(updatePasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  if (isLoading) {
    return <AuthLoading />;
  }

  if (session === null) {
    return <Navigate to={ROUTES.forgotPassword} replace />;
  }

  const onSubmit = async (values: UpdatePasswordValues): Promise<void> => {
    setFormError(null);
    const result = await updatePassword(values.password);

    if (!result.ok) {
      setFormError(result.error.message);
      return;
    }

    // End the recovery session so the next visitor state is a clean sign-in.
    await signOut();
    await navigate(ROUTES.login, {
      replace: true,
      state: { message: 'Your password has been updated. Sign in with your new password.' },
    });
  };

  return (
    <AuthShell
      title="Choose a new password"
      description="Your recovery link was accepted. Set a new password for your account."
      footer={
        <p>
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
        {formError !== null ? <Alert variant="error">{formError}</Alert> : null}

        <TextField
          id="reset-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters."
          error={errors.password?.message}
          {...register('password')}
        />
        <TextField
          id="reset-confirm-password"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Updating…' : 'Update password'}
        </Button>
      </form>
    </AuthShell>
  );
}
