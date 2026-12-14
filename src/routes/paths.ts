/**
 * Route paths. Components must import these instead of writing URL strings, so
 * a future move to a different dashboard origin is a config change, not a
 * find-and-replace across the UI.
 */
export const ROUTES = {
  home: '/',
  dashboard: '/dashboard',
  team: '/dashboard/team',
  login: '/login',
  signup: '/signup',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  authCallback: '/auth/callback',
  invitation: '/invitations/:token',
} as const;

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];

/**
 * Builds the invitation acceptance path. The token lives in the path (not a
 * query string) so it is not sent in Referer headers or captured by typical
 * page analytics; analytics must be configured to exclude /invitations/*.
 */
export function invitationPath(token: string): string {
  return `/invitations/${encodeURIComponent(token)}`;
}
