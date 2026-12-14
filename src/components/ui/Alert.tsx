import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export type AlertVariant = 'error' | 'success' | 'info';

export interface AlertProps {
  readonly variant: AlertVariant;
  readonly children: ReactNode;
  readonly className?: string;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  error: 'border-danger/50 bg-danger/10 text-ink',
  success: 'border-accent/50 bg-accent/10 text-ink',
  info: 'border-line bg-raised text-muted',
};

/** Inline status message. Errors are announced as alerts; the rest as status. */
export function Alert({ variant, children, className }: AlertProps) {
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-xl border px-4 py-3 text-sm leading-relaxed',
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {children}
    </div>
  );
}
