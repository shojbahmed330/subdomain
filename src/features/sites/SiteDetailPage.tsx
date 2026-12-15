import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Globe2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useParams } from 'react-router';

import { useAppConfig } from '@/app/app-config-context';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import type { OrganizationWithRole } from '@/features/organizations/api';
import { useOrganization } from '@/features/organizations/organization-context';
import {
  createSubdomain,
  releaseSubdomain,
  siteQueryOptions,
  siteSubdomainsQueryOptions,
  sitesQueryKeys,
  type Site,
  type Subdomain,
} from '@/features/sites/api';
import { createSubdomainSchema, type CreateSubdomainValues } from '@/features/sites/schemas';
import { ROUTES } from '@/routes/paths';

function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(isoDate));
}

export function SiteDetailPage() {
  const { siteId } = useParams<{ siteId: string }>();
  const { activeOrganization, isLoading, error, refreshOrganizations } = useOrganization();

  if (activeOrganization === null) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <header>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Site</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Site</h1>
        </header>
        {isLoading ? (
          <p role="status" className="mt-6 text-sm text-muted">
            Loading organization…
          </p>
        ) : error !== null ? (
          <div className="mt-6 space-y-3">
            <Alert variant="error">{error}</Alert>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void refreshOrganizations();
              }}
            >
              Try again
            </Button>
          </div>
        ) : (
          <Alert variant="info" className="mt-6">
            You don&apos;t belong to any organization yet.
          </Alert>
        )}
      </div>
    );
  }

  if (siteId === undefined || siteId === '') {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <Alert variant="error">This site could not be found.</Alert>
      </div>
    );
  }

  return (
    <SiteDetailContent
      key={`${activeOrganization.id}:${siteId}`}
      organization={activeOrganization}
      siteId={siteId}
    />
  );
}

function SiteDetailContent({
  organization,
  siteId,
}: {
  readonly organization: OrganizationWithRole;
  readonly siteId: string;
}) {
  const { sitesRootDomain } = useAppConfig();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [subdomainError, setSubdomainError] = useState<string | null>(null);
  const canManage = organization.role !== 'member';

  const siteQuery = useQuery(siteQueryOptions(organization.id, siteId));
  const subdomainsQuery = useQuery(siteSubdomainsQueryOptions(organization.id, siteId));

  const form = useForm<CreateSubdomainValues>({
    resolver: zodResolver(createSubdomainSchema),
    defaultValues: { label: '' },
  });
  const labelValue = useWatch({ control: form.control, name: 'label' });
  const labelPreview = labelValue.trim().toLowerCase() || 'yourname';

  const createMutation = useMutation({
    mutationFn: (values: CreateSubdomainValues) =>
      createSubdomain({
        organizationId: organization.id,
        siteId,
        label: values.label,
        rootDomain: sitesRootDomain,
        isPrimary: (subdomainsQuery.data ?? []).length === 0,
      }),
  });

  const releaseMutation = useMutation({
    mutationFn: (subdomainId: string) => releaseSubdomain(subdomainId),
  });

  const handleCreate = async (values: CreateSubdomainValues): Promise<void> => {
    setSubdomainError(null);
    const result = await createMutation.mutateAsync(values);
    if (!result.ok) {
      setSubdomainError(result.error.message);
      return;
    }
    form.reset({ label: '' });
    await queryClient.invalidateQueries({
      queryKey: sitesQueryKeys.subdomains(organization.id, siteId),
    });
  };

  const handleRelease = async (subdomain: Subdomain): Promise<void> => {
    setActionError(null);
    const result = await releaseMutation.mutateAsync(subdomain.id);
    if (!result.ok) {
      setActionError(result.error.message);
      return;
    }
    await queryClient.invalidateQueries({
      queryKey: sitesQueryKeys.subdomains(organization.id, siteId),
    });
  };

  if (siteQuery.isLoading) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <p role="status" className="text-sm text-muted">
          Loading site…
        </p>
      </div>
    );
  }

  if (siteQuery.isError || siteQuery.data === undefined) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-3">
        <Alert variant="error">{siteQuery.error?.message ?? 'This site could not be found.'}</Alert>
        <Link className="text-sm font-medium text-accent hover:underline" to={ROUTES.sites}>
          Back to sites
        </Link>
      </div>
    );
  }

  const site: Site = siteQuery.data;
  if (site.organization_id !== organization.id) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-3">
        <Alert variant="error">This site belongs to a different organization.</Alert>
        <Link className="text-sm font-medium text-accent hover:underline" to={ROUTES.sites}>
          Back to sites
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <Link
        to={ROUTES.sites}
        className="inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All sites
      </Link>

      <header className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Site</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-ink sm:text-3xl">{site.name}</h1>
          <Badge>{site.status}</Badge>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
          Reserved subdomains appear here. Content, uploads and deployments arrive in later phases;
          nothing on this page is simulated data.
        </p>
      </header>

      <section aria-labelledby="site-details-title" className="mt-8">
        <h2
          id="site-details-title"
          className="text-sm font-semibold uppercase tracking-wide text-muted"
        >
          Details
        </h2>
        <dl className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
            <dt className="text-sm text-muted">Slug</dt>
            <dd className="text-sm font-medium text-ink">{site.slug}</dd>
          </div>
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
            <dt className="text-sm text-muted">Status</dt>
            <dd className="text-sm font-medium text-ink">{site.status}</dd>
          </div>
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
            <dt className="text-sm text-muted">Created</dt>
            <dd className="text-sm font-medium text-ink">{formatDate(site.created_at)}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="subdomains-title" className="mt-10">
        <h2
          id="subdomains-title"
          className="text-sm font-semibold uppercase tracking-wide text-muted"
        >
          Subdomains
        </h2>

        {actionError !== null ? (
          <Alert variant="error" className="mt-3">
            {actionError}
          </Alert>
        ) : null}

        {subdomainsQuery.isLoading ? (
          <p role="status" className="mt-3 text-sm text-muted">
            Loading subdomains…
          </p>
        ) : subdomainsQuery.isError ? (
          <div className="mt-3 space-y-3">
            <Alert variant="error">{subdomainsQuery.error.message}</Alert>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void subdomainsQuery.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : (subdomainsQuery.data ?? []).length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-line bg-surface/40 p-5">
            <div className="flex items-center gap-2">
              <Globe2 aria-hidden="true" className="size-4 text-muted" />
              <p className="text-sm font-medium text-ink">No subdomain yet.</p>
            </div>
            <p className="mt-2 text-sm text-muted">
              Reserve one below. This creates database metadata only — no DNS record is created per
              subdomain.
            </p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
            {(subdomainsQuery.data ?? []).map((subdomain) => (
              <li
                key={subdomain.id}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium text-ink">{subdomain.hostname}</p>
                    <Badge>{subdomain.status}</Badge>
                    {subdomain.is_primary ? <Badge>primary</Badge> : null}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    Reserved {formatDate(subdomain.created_at)}
                  </p>
                </div>
                {canManage && subdomain.status !== 'disabled' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={releaseMutation.isPending}
                    onClick={() => {
                      void handleRelease(subdomain);
                    }}
                  >
                    Release
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canManage ? (
          <form
            className="mt-6 space-y-4 rounded-2xl border border-line bg-surface/60 p-5"
            onSubmit={(event) => {
              void form.handleSubmit(handleCreate)(event);
            }}
            noValidate
          >
            <TextField
              id="subdomain-label"
              label="Subdomain"
              placeholder="myshop"
              autoComplete="off"
              hint={`Your site will be at ${labelPreview}.${sitesRootDomain}`}
              error={form.formState.errors.label?.message}
              {...form.register('label')}
            />
            {subdomainError !== null ? <Alert variant="error">{subdomainError}</Alert> : null}
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Reserving…' : 'Reserve subdomain'}
            </Button>
          </form>
        ) : (
          <Alert variant="info" className="mt-6">
            Only organization owners and admins can reserve subdomains.
          </Alert>
        )}
      </section>
    </div>
  );
}
