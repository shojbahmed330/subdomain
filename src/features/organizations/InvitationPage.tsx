import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';

import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { buttonStyles } from '@/components/ui/button-styles';
import { useAuth } from '@/features/auth/auth-context';
import { AuthLoading } from '@/features/auth/AuthLoading';
import { AuthShell } from '@/features/auth/AuthShell';
import {
  acceptInvitation,
  invitationPreviewQueryOptions,
  type InvitationPreview,
} from '@/features/organizations/api';
import { useOrganization } from '@/features/organizations/organization-context';
import { ROUTES } from '@/routes/paths';

const LINK_CLASS = 'font-medium text-accent underline-offset-4 hover:underline';

function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(isoDate));
}

function InvitationDetails({ preview }: { readonly preview: InvitationPreview }) {
  return (
    <dl className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface/60 text-sm">
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <dt className="text-muted">Organization</dt>
        <dd className="font-medium text-ink">{preview.organizationName}</dd>
      </div>
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <dt className="text-muted">Role</dt>
        <dd>
          <Badge>{preview.role}</Badge>
        </dd>
      </div>
      {preview.inviterEmail !== null && preview.inviterEmail !== '' ? (
        <div className="flex items-center justify-between gap-3 px-3 py-2">
          <dt className="text-muted">Invited by</dt>
          <dd className="truncate text-ink">{preview.inviterEmail}</dd>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <dt className="text-muted">Expires</dt>
        <dd>
          <time dateTime={preview.expiresAt} className="text-ink">
            {formatDate(preview.expiresAt)}
          </time>
        </dd>
      </div>
    </dl>
  );
}

function InvitationUnavailable({ message }: { readonly message: string }) {
  return (
    <AuthShell
      title="Invitation unavailable"
      footer={
        <p>
          <Link to={ROUTES.dashboard} className={LINK_CLASS}>
            Go to dashboard
          </Link>
        </p>
      }
    >
      <Alert variant="error">{message}</Alert>
    </AuthShell>
  );
}

/**
 * Public invitation acceptance page (`/invitations/:token`). The token is read
 * from the path, validated server-side by `accept_invitation`, and never logged.
 */
export function InvitationPage() {
  const params = useParams<{ readonly token: string }>();
  const token = params.token ?? '';
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isLoading: authLoading } = useAuth();
  const { refreshOrganizations, switchOrganization } = useOrganization();
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const previewQuery = useQuery({
    ...invitationPreviewQueryOptions(token),
    enabled: token !== '',
  });
  const acceptMutation = useMutation({
    mutationFn: () => acceptInvitation(token),
  });

  if (authLoading) {
    return <AuthLoading />;
  }

  if (token === '') {
    return <InvitationUnavailable message="This invitation link is incomplete." />;
  }

  if (previewQuery.isLoading) {
    return <AuthLoading />;
  }

  const preview = previewQuery.data;
  if (preview === undefined) {
    return (
      <InvitationUnavailable
        message={
          previewQuery.error?.message ?? 'This invitation link is invalid or no longer exists.'
        }
      />
    );
  }

  const openOrganization = async (): Promise<void> => {
    await refreshOrganizations();
    switchOrganization(preview.organizationId);
    await navigate(ROUTES.dashboard, { replace: true });
  };

  if (user !== null && preview.isMember) {
    return (
      <AuthShell
        title="You are already a member"
        description={`You already belong to ${preview.organizationName}.`}
        footer={
          <p>
            <Link to={ROUTES.dashboard} className={LINK_CLASS}>
              Go to dashboard
            </Link>
          </p>
        }
      >
        <div className="space-y-4">
          <InvitationDetails preview={preview} />
          <Button
            className="w-full"
            onClick={() => {
              void openOrganization();
            }}
          >
            Open organization
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (preview.acceptedAt !== null) {
    return (
      <AuthShell
        title="Invitation already accepted"
        footer={
          <p>
            <Link to={ROUTES.dashboard} className={LINK_CLASS}>
              Go to dashboard
            </Link>
          </p>
        }
      >
        <Alert variant="error">This invitation has already been accepted.</Alert>
      </AuthShell>
    );
  }

  if (preview.isExpired) {
    return (
      <AuthShell
        title="Invitation expired"
        footer={
          <p>
            <Link to={ROUTES.dashboard} className={LINK_CLASS}>
              Go to dashboard
            </Link>
          </p>
        }
      >
        <Alert variant="error">
          This invitation has expired. Ask an organization admin for a new one.
        </Alert>
      </AuthShell>
    );
  }

  if (user === null) {
    return (
      <AuthShell
        title={`You're invited to join ${preview.organizationName}`}
        description="Sign in or create an account with the invited email address to accept this invitation."
      >
        <div className="space-y-4">
          <InvitationDetails preview={preview} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link
              to={ROUTES.login}
              state={{ from: location.pathname }}
              className={buttonStyles({ className: 'flex-1' })}
            >
              Sign in to accept
            </Link>
            <Link
              to={ROUTES.signup}
              state={{ from: location.pathname }}
              className={buttonStyles({ variant: 'secondary', className: 'flex-1' })}
            >
              Create account
            </Link>
          </div>
        </div>
      </AuthShell>
    );
  }

  const handleAccept = async (): Promise<void> => {
    setAcceptError(null);
    const result = await acceptMutation.mutateAsync();
    if (!result.ok) {
      setAcceptError(result.error.message);
      return;
    }

    await refreshOrganizations();
    switchOrganization(result.data.organizationId);
    await navigate(ROUTES.dashboard, { replace: true });
  };

  return (
    <AuthShell
      title={`You're invited to join ${preview.organizationName}`}
      description="Accept the invitation to add this organization to your account."
      footer={
        <p>
          <Link to={ROUTES.dashboard} className={LINK_CLASS}>
            Go to dashboard
          </Link>
        </p>
      }
    >
      <div className="space-y-4">
        <InvitationDetails preview={preview} />

        <p className="text-sm text-muted">
          Signed in as <span className="font-medium text-ink">{user.email ?? 'your account'}</span>
        </p>

        {acceptError !== null ? (
          <Alert variant="error">
            <p>{acceptError}</p>
            <p className="mt-2">
              <Link to={ROUTES.dashboard} className={LINK_CLASS}>
                Go to dashboard
              </Link>
            </p>
          </Alert>
        ) : null}

        <Button
          className="w-full"
          disabled={acceptMutation.isPending}
          onClick={() => {
            void handleAccept();
          }}
        >
          {acceptMutation.isPending ? 'Accepting…' : 'Accept invitation'}
        </Button>
      </div>
    </AuthShell>
  );
}
