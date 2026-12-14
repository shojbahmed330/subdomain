import {
  CreditCard,
  GitBranch,
  Globe2,
  LayoutDashboard,
  Network,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { ROUTES } from '@/routes/paths';

interface BaseNavItem {
  readonly label: string;
  readonly icon: LucideIcon;
}

/** A built route. */
export interface NavLinkItem extends BaseNavItem {
  readonly to: string;
  readonly comingSoon?: false;
}

/** Deliberately inert: rendered as text with a "Coming soon" badge, never a link. */
export interface NavComingSoonItem extends BaseNavItem {
  readonly comingSoon: true;
}

export type DashboardNavItem = NavLinkItem | NavComingSoonItem;

export const dashboardNavItems: readonly DashboardNavItem[] = [
  { label: 'Overview', icon: LayoutDashboard, to: ROUTES.dashboard },
  { label: 'Team', icon: Users, to: ROUTES.team },
  { label: 'Sites', icon: Globe2, comingSoon: true },
  { label: 'Domains', icon: Network, comingSoon: true },
  { label: 'Deploys', icon: GitBranch, comingSoon: true },
  { label: 'Billing', icon: CreditCard, comingSoon: true },
];
