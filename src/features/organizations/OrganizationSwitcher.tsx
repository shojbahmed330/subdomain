import { zodResolver } from '@hookform/resolvers/zod';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useForm } from 'react-hook-form';

import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { createOrganization } from '@/features/organizations/api';
import { useOrganization } from '@/features/organizations/organization-context';
import {
  createOrganizationSchema,
  type CreateOrganizationValues,
} from '@/features/organizations/schemas';
import { cn } from '@/lib/cn';

/**
 * Shows the active organization and lets the user switch between their
 * organizations or create a new team organization. A disclosure-style popover
 * (plain buttons) keeps keyboard navigation predictable: Enter/Space open,
 * Tab walks the items, Escape closes and returns focus to the trigger.
 */
export function OrganizationSwitcher() {
  const { organizations, activeOrganization, isLoading, switchOrganization, refreshOrganizations } =
    useOrganization();
  const [isOpen, setIsOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const formTitleId = useId();
  const inputId = useId();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateOrganizationValues>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: { name: '' },
  });

  useEffect(() => {
    if (!isOpen && !isCreating) return;

    const handlePointerDown = (event: MouseEvent): void => {
      if (containerRef.current !== null && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isOpen, isCreating]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape') return;

    if (isOpen) {
      event.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (isCreating) {
      event.preventDefault();
      setIsCreating(false);
      setFormError(null);
      triggerRef.current?.focus();
    }
  };

  const onSubmit = async (values: CreateOrganizationValues): Promise<void> => {
    setFormError(null);
    const result = await createOrganization(values.name);

    if (!result.ok) {
      setFormError(result.error.message);
      return;
    }

    await refreshOrganizations();
    switchOrganization(result.data.id);
    reset();
    setIsCreating(false);
  };

  const activeName =
    activeOrganization?.name ?? (isLoading ? 'Loading organization…' : 'No organization');

  return (
    <div ref={containerRef} className="relative" onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-label="Switch organization"
        onClick={() => {
          setIsOpen((open) => !open);
          setIsCreating(false);
        }}
        className="flex w-full items-center gap-2 rounded-xl border border-line bg-raised/60 px-3 py-2 text-left transition-colors hover:border-accent/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[0.65rem] font-semibold uppercase tracking-wide text-muted">
            Organization
          </span>
          <span className="block truncate text-sm font-medium text-ink">{activeName}</span>
        </span>
        {activeOrganization !== null ? <Badge>{activeOrganization.role}</Badge> : null}
        <ChevronDown
          aria-hidden="true"
          className={cn('size-4 shrink-0 text-muted transition-transform', isOpen && 'rotate-180')}
        />
      </button>

      {isOpen ? (
        <div
          id={listId}
          className="glass-panel absolute left-0 right-0 z-40 mt-2 rounded-xl border p-1 shadow-lg"
        >
          <ul aria-label="Your organizations" className="flex flex-col">
            {organizations.length === 0 ? (
              <li className="px-2 py-2 text-sm text-muted">No organizations yet.</li>
            ) : null}
            {organizations.map((org) => {
              const isActive = org.id === activeOrganization?.id;
              return (
                <li key={org.id}>
                  <button
                    type="button"
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => {
                      switchOrganization(org.id);
                      setIsOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                      isActive ? 'bg-raised text-ink' : 'text-muted hover:bg-raised hover:text-ink',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{org.name}</span>
                    <Badge>{org.role}</Badge>
                    {isActive ? (
                      <Check aria-hidden="true" className="size-4 shrink-0 text-accent" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-1 border-t border-line pt-1">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setIsCreating(true);
                setFormError(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-medium text-accent transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <Plus aria-hidden="true" className="size-4" />
              <span>Create organization</span>
            </button>
          </div>
        </div>
      ) : null}

      {isCreating ? (
        <div
          role="dialog"
          aria-labelledby={formTitleId}
          className="mt-2 rounded-xl border border-line bg-raised/60 p-3"
        >
          <p id={formTitleId} className="text-xs font-semibold uppercase tracking-wide text-muted">
            Create organization
          </p>
          <form
            noValidate
            className="mt-2 space-y-3"
            onSubmit={(event) => {
              void handleSubmit(onSubmit)(event);
            }}
          >
            {formError !== null ? <Alert variant="error">{formError}</Alert> : null}
            <TextField
              id={inputId}
              label="Organization name"
              autoComplete="organization"
              error={errors.name?.message}
              {...register('name')}
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={isSubmitting}>
                {isSubmitting ? 'Creating…' : 'Create'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsCreating(false);
                  setFormError(null);
                  reset();
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
