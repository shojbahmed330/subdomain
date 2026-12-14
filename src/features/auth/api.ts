import type { Session } from '@supabase/supabase-js';

import { envResult } from '@/config/env';
import { getSupabaseClient } from '@/lib/supabase/client';
import { ROUTES } from '@/routes/paths';

/**
 * Auth API boundary. Every Supabase Auth call goes through this module;
 * components and feature code never touch `supabase.auth` directly.
 *
 * - Errors are mapped to static, user-facing strings. Raw Supabase messages are
 *   never returned to callers, so they can never be rendered or logged by UI.
 * - Redirect URLs are built from the configured dashboard origin
 *   (`VITE_DASHBOARD_URL`) — never hardcoded.
 */

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_in_use'
  | 'email_not_confirmed'
  | 'network'
  | 'not_configured'
  | 'unknown';

export interface AuthError {
  readonly code: AuthErrorCode;
  readonly message: string;
}

export type AuthResult<T = undefined> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: AuthError };

export const AUTH_ERROR_MESSAGES = {
  invalidCredentials: 'Incorrect email or password.',
  emailInUse: 'An account with this email already exists. Try signing in.',
  emailNotConfirmed: 'Please check your email and confirm your account before signing in.',
  network: 'Unable to reach the authentication service. Please try again.',
  notConfigured: 'The authentication service is not configured.',
  unknown: 'Something went wrong. Please try again.',
} as const;

interface SupabaseErrorLike {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
  readonly name?: string | undefined;
  readonly status?: number | undefined;
}

/** Maps any Supabase Auth error to a static message safe to show to users. */
export function classifyAuthError(error: SupabaseErrorLike | null): AuthError {
  const code = error?.code?.toLowerCase() ?? '';
  const message = error?.message?.toLowerCase() ?? '';
  const name = error?.name ?? '';
  const status = error?.status;

  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
    return { code: 'invalid_credentials', message: AUTH_ERROR_MESSAGES.invalidCredentials };
  }

  if (
    code === 'user_already_exists' ||
    message.includes('already registered') ||
    message.includes('already been registered')
  ) {
    return { code: 'email_in_use', message: AUTH_ERROR_MESSAGES.emailInUse };
  }

  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return { code: 'email_not_confirmed', message: AUTH_ERROR_MESSAGES.emailNotConfirmed };
  }

  if (
    name === 'AuthRetryableFetchError' ||
    status === 0 ||
    message.includes('failed to fetch') ||
    message.includes('fetch failed') ||
    message.includes('network')
  ) {
    return { code: 'network', message: AUTH_ERROR_MESSAGES.network };
  }

  return { code: 'unknown', message: AUTH_ERROR_MESSAGES.unknown };
}

function notConfigured<T>(): AuthResult<T> {
  return {
    ok: false,
    error: { code: 'not_configured', message: AUTH_ERROR_MESSAGES.notConfigured },
  };
}

/** Builds `<dashboard origin>/auth/callback[?next=…]` from validated config. */
function buildCallbackUrl(dashboardUrl: string, next?: string): string {
  const base = dashboardUrl.replace(/\/+$/, '');
  const url = `${base}${ROUTES.authCallback}`;
  return next === undefined ? url : `${url}?next=${encodeURIComponent(next)}`;
}

/**
 * Creates an account. When email confirmation is enabled on the project,
 * `requiresEmailConfirmation` is true and no session exists yet.
 */
export async function signUp(
  email: string,
  password: string,
): Promise<AuthResult<{ readonly requiresEmailConfirmation: boolean }>> {
  if (!envResult.ok) return notConfigured();

  const { data, error } = await getSupabaseClient().auth.signUp({
    email,
    password,
    options: { emailRedirectTo: buildCallbackUrl(envResult.config.dashboardUrl) },
  });

  if (error !== null) {
    return { ok: false, error: classifyAuthError(error) };
  }

  return { ok: true, data: { requiresEmailConfirmation: data.session === null } };
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  if (!envResult.ok) return notConfigured();

  const { error } = await getSupabaseClient().auth.signInWithPassword({ email, password });

  if (error !== null) {
    return { ok: false, error: classifyAuthError(error) };
  }

  return { ok: true, data: undefined };
}

export async function signOut(): Promise<AuthResult> {
  if (!envResult.ok) return notConfigured();

  const { error } = await getSupabaseClient().auth.signOut();

  if (error !== null) {
    return { ok: false, error: classifyAuthError(error) };
  }

  return { ok: true, data: undefined };
}

/** Sends a recovery link that lands on `/auth/callback?next=/reset-password`. */
export async function resetPassword(email: string): Promise<AuthResult> {
  if (!envResult.ok) return notConfigured();

  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email, {
    redirectTo: buildCallbackUrl(envResult.config.dashboardUrl, ROUTES.resetPassword),
  });

  if (error !== null) {
    return { ok: false, error: classifyAuthError(error) };
  }

  return { ok: true, data: undefined };
}

export async function updatePassword(newPassword: string): Promise<AuthResult> {
  if (!envResult.ok) return notConfigured();

  const { error } = await getSupabaseClient().auth.updateUser({ password: newPassword });

  if (error !== null) {
    return { ok: false, error: classifyAuthError(error) };
  }

  return { ok: true, data: undefined };
}

export async function getSession(): Promise<AuthResult<Session | null>> {
  if (!envResult.ok) return notConfigured();

  const { data, error } = await getSupabaseClient().auth.getSession();

  if (error !== null) {
    return { ok: false, error: classifyAuthError(error) };
  }

  return { ok: true, data: data.session };
}

/**
 * Subscribes to auth changes and returns an unsubscribe function.
 * Never log the session object passed to the handler.
 */
export function onAuthStateChange(handler: (session: Session | null) => void): () => void {
  if (!envResult.ok) return () => undefined;

  const { data } = getSupabaseClient().auth.onAuthStateChange((_event, session) => {
    handler(session);
  });

  return () => {
    data.subscription.unsubscribe();
  };
}

/** Completes the PKCE flow after email confirmation or password recovery. */
export async function exchangeCodeForSession(code: string): Promise<AuthResult> {
  if (!envResult.ok) return notConfigured();

  const { error } = await getSupabaseClient().auth.exchangeCodeForSession(code);

  if (error !== null) {
    return { ok: false, error: classifyAuthError(error) };
  }

  return { ok: true, data: undefined };
}
