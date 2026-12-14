import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export function Badge({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border border-line bg-raised px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wide text-muted',
        className,
      )}
    >
      {children}
    </span>
  );
}
