/**
 * Route paths. Components must import these instead of writing URL strings, so
 * a future move to a different dashboard origin is a config change, not a
 * find-and-replace across the UI.
 */
export const ROUTES = {
  home: '/',
  dashboard: '/dashboard',
  login: '/login',
  signup: '/signup',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  authCallback: '/auth/callback',
} as const;

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];
