import { NavLink } from 'react-router';

import { Badge } from '@/components/ui/Badge';
import { dashboardNavItems } from '@/features/dashboard/navigation';
import { cn } from '@/lib/cn';

const ITEM_BASE =
  'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium no-underline transition-colors';

export interface DashboardNavProps {
  /** Called when a real link is followed, so the mobile drawer can close itself. */
  readonly onNavigate?: () => void;
}

export function DashboardNav({ onNavigate }: DashboardNavProps) {
  return (
    <nav aria-label="Dashboard sections">
      <ul className="flex flex-col gap-1">
        {dashboardNavItems.map((item) => {
          const Icon = item.icon;

          if (item.comingSoon === true) {
            return (
              <li key={item.label}>
                <span
                  aria-disabled="true"
                  className={cn(
                    ITEM_BASE,
                    'cursor-not-allowed text-muted opacity-70',
                    'border border-dashed border-line/70',
                  )}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  <span>{item.label}</span>
                  <Badge className="ml-auto">Coming soon</Badge>
                </span>
              </li>
            );
          }

          return (
            <li key={item.label}>
              <NavLink
                to={item.to}
                end
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    ITEM_BASE,
                    isActive
                      ? 'bg-raised text-ink ring-1 ring-line'
                      : 'text-muted hover:bg-raised hover:text-ink',
                  )
                }
              >
                <Icon aria-hidden="true" className="size-4" />
                <span>{item.label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
