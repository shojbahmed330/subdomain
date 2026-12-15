import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';

import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useOrganization } from '@/features/organizations/organization-context';
import type { OrganizationWithRole } from '@/features/organizations/api';
import { createSite, sitesQueryKeys, sitesQueryOptions, type Site } from '@/features/sites/api';
import {
  createSiteSchema,
  generateSiteSlug,
  type CreateSiteValues,
} from '@/features/sites/schemas';
import { sitePath } from '@/routes/paths';
function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(isoDate));
}

export function SitesPage() {
  const { activeOrganization, isLoading, error, refreshOrganizations } = useOrganization();

  if (activeOrganization === null) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <header>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Sites</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Sites</h1>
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
            You don&apos;t belong to any organization yet. Use the organization switcher to create
            one.
          </Alert>
        )}
      </div>
    );
  }

  return <SitesContent key={activeOrganization.id} organization={activeOrganization} />;
}

function SitesContent({ organization }: { readonly organization: OrganizationWithRole }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [createError, setCreateError] = useState<string | null>(null);
  const canManage = organization.role !== 'member';

  const sitesQuery = useQuery(sitesQueryOptions(organization.id));
  const form = useForm<CreateSiteValues>({
    resolver: zodResolver(createSiteSchema),
    defaultValues: { name: '' },
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateSiteValues) =>
      createSite(organization.id, {
        name: values.name,
        slug: generateSiteSlug(values.name),
      }),
  });

  const handleCreate = async (values: CreateSiteValues): Promise<void> => {
    setCreateError(null);
    const result = await createMutation.mutateAsync(values);
    if (!result.ok) {
      setCreateError(result.error.message);
      return;
    }

    form.reset({ name: '' });
    await queryClient.invalidateQueries({ queryKey: sitesQueryKeys.list(organization.id) });
    await navigate(sitePath(result.data.id));
  };

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Sites</p>
        <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Sites</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
          Websites you publish from {organization.name}. Each site gets a unique one-level
          subdomain; content and deployments arrive in later phases.
        </p>
      </header>

      {canManage ? (
        <section aria-labelledby="create-site-title" className="mt-8">
          <h2
            id="create-site-title"
            className="text-sm font-semibold uppercase tracking-wide text-muted"
          >
            Create a site
          </h2>
          <form
            className="mt-3 space-y-4 rounded-2xl border border-line bg-surface/60 p-5"
            onSubmit={(event) => {
              void form.handleSubmit(handleCreate)(event);
            }}
            noValidate
          >
            <TextField
              id="site-name"
              label="Site name"
              placeholder="My portfolio"
              autoComplete="off"
              error={form.formState.errors.name?.message}
              {...form.register('name')}
            />
            {createError !== null ? <Alert variant="error">{createError}</Alert> : null}
            <Button type="submit" disabled={createMutation.isPending || sitesQuery.isLoading}>
              {createMutation.isPending ? 'Creating…' : 'Create site'}
            </Button>
          </form>
        </section>
      ) : (
        <Alert variant="info" className="mt-8">
          Only organization owners and admins can create sites.
        </Alert>
      )}

      <section aria-labelledby="site-list-title" className="mt-10">
        <h2
          id="site-list-title"
          className="text-sm font-semibold uppercase tracking-wide text-muted"
        >
          Your sites
        </h2>

        {sitesQuery.isLoading ? (
          <p role="status" className="mt-3 text-sm text-muted">
            Loading sites…
          </p>
        ) : sitesQuery.isError ? (
          <div className="mt-3 space-y-3">
            <Alert variant="error">{sitesQuery.error.message}</Alert>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void sitesQuery.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : (sitesQuery.data ?? []).length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-line bg-surface/40 p-5">
            <div className="flex items-center gap-2">
              <Globe2 aria-hidden="true" className="size-4 text-muted" />
              <p className="text-sm font-medium text-ink">No sites yet.</p>
            </div>
            <p className="mt-2 text-sm text-muted">
              Create your first site above. Nothing on this page is simulated data.
            </p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60">
            {(sitesQuery.data ?? []).map((site) => (
              <SiteRow key={site.id} site={site} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SiteRow({ site }: { readonly site: Site }) {
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium text-ink">{site.name}</p>
          <Badge>{site.status}</Badge>
        </div>
        <p className="mt-1 text-xs text-muted">
          Slug: {site.slug} · Created {formatDate(site.created_at)}
        </p>
      </div>
      <Link
        to={sitePath(site.id)}
        className="shrink-0 text-sm font-medium text-accent underline-offset-4 hover:underline"
      >
        Open site
      </Link>
    </li>
  );
}
