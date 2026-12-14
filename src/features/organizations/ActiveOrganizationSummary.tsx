import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useOrganization } from '@/features/organizations/organization-context';
import { cn } from '@/lib/cn';

/**
 * Compact, non-intrusive display of the active organization and the signed-in
 * user's role, shared by the desktop sidebar and the mobile drawer. Shows a
 * neutral loading placeholder, a retryable error, or a zero-organization note
 * instead of inventing an organization.
 */
export function ActiveOrganizationSummary({ className }: { readonly className?: string }) {
  const { activeOrganization, isLoading, error, refreshOrganizations } = useOrganization();

  if (isLoading) {
    return (
      <p role="status" className={cn('text-xs text-muted', className)}>
        Loading organization…
      </p>
    );
  }

  return (
    <div className={cn('space-y-2 text-xs text-muted', className)}>
      {error !== null ? (
        <Alert variant="error" className="text-xs">
          <p>{error}</p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => {
              void refreshOrganizations();
            }}
          >
            Try again
          </Button>
        </Alert>
      ) : null}

      {activeOrganization !== null ? (
        <div className="space-y-0.5">
          <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-muted">
            Active organization
          </p>
          <p className="truncate text-sm font-medium text-ink">{activeOrganization.name}</p>
          <p className="flex items-center gap-2">
            <span>Your role:</span>
            <Badge>{activeOrganization.role}</Badge>
          </p>
        </div>
      ) : error === null ? (
        <p>
          You don&apos;t belong to any organization yet. Use the organization switcher above to
          create one.
        </p>
      ) : null}
    </div>
  );
}
