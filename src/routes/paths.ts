/**
 * Route paths. Components must import these instead of writing URL strings, so
 * a future move to a different dashboard origin is a config change, not a
 * find-and-replace across the UI.
 */
export const ROUTES = {
  home: '/',
  dashboard: '/dashboard',
} as const;

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];
