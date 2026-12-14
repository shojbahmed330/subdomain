import { cn } from '@/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';
export type ButtonSize = 'sm' | 'md';

const BASE =
  'inline-flex select-none items-center justify-center gap-2 rounded-lg font-medium no-underline transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-canvas hover:bg-accent-strong',
  secondary: 'border border-line bg-raised text-ink hover:border-accent/60 hover:text-accent',
  ghost: 'text-muted hover:bg-raised hover:text-ink',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-sm',
  md: 'h-11 px-5 text-sm',
};

export interface ButtonStyleOptions {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly className?: string;
}

/**
 * Shared styles for buttons and links that must look like buttons. Exported
 * separately from the component so React Fast Refresh stays component-only.
 */
export function buttonStyles(options: ButtonStyleOptions = {}): string {
  const { variant = 'primary', size = 'md', className } = options;
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}
