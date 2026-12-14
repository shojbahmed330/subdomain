import { forwardRef, type InputHTMLAttributes } from 'react';

import { cn } from '@/lib/cn';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  readonly id: string;
  readonly label: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
}

/**
 * Labelled text input with error and hint wiring for screen readers. Forwards
 * its ref to the <input> so it works with React Hook Form's `register`.
 */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { id, label, error, hint, className, ...rest },
  ref,
) {
  const descriptionId =
    error !== undefined ? `${id}-error` : hint !== undefined ? `${id}-hint` : undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        aria-invalid={error !== undefined ? true : undefined}
        aria-describedby={descriptionId}
        className={cn(
          'h-11 w-full rounded-lg border bg-surface px-3 text-sm text-ink transition-colors',
          'placeholder:text-muted/60',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          'disabled:cursor-not-allowed disabled:opacity-55',
          error !== undefined ? 'border-danger/70' : 'border-line hover:border-accent/50',
          className,
        )}
        {...rest}
      />
      {hint !== undefined && error === undefined ? (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
      {error !== undefined ? (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
});
