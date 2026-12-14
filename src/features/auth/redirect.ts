import { ROUTES } from '@/routes/paths';

/**
 * Returns a same-origin path to navigate to after authentication.
 * Anything that is not an absolute in-app path (external URLs, protocol-relative
 * URLs like `//evil.example`, unknown shapes) falls back to the dashboard.
 */
export function resolveSafeRedirect(
  candidate: unknown,
  fallback: string = ROUTES.dashboard,
): string {
  if (typeof candidate !== 'string') return fallback;
  if (!candidate.startsWith('/')) return fallback;
  if (candidate.startsWith('//') || candidate.startsWith('/\\')) return fallback;
  return candidate;
}

/** Reads the preserved target path from a router location state object. */
export function readRedirectFromState(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'from' in state) {
    return resolveSafeRedirect((state as { readonly from?: unknown }).from);
  }
  return ROUTES.dashboard;
}

/** Reads an optional one-off status message from a router location state object. */
export function readMessageFromState(state: unknown): string | null {
  if (typeof state === 'object' && state !== null && 'message' in state) {
    const message = (state as { readonly message?: unknown }).message;
    return typeof message === 'string' && message.length > 0 ? message : null;
  }
  return null;
}
