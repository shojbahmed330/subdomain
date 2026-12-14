import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useAuth } from '@/features/auth/auth-context';
import {
  buildInvitationUrl,
  createInvitation,
  organizationInvitationsQueryOptions,
  organizationMembersQueryOptions,
  organizationsQueryKeys,
  removeMember,
  revokeInvitation,
  updateMemberRole,
  type Invitation,
  type InvitationSummary,
  type OrganizationsResult,
  type OrganizationMember,
  type OrganizationMemberView,
} from '@/features/organizations/api';
import { useOrganization } from '@/features/organizations/organization-context';
import {
  inviteMemberSchema,
  updateRoleSchema,
  type InviteMemberValues,
  type OrganizationRole,
} from '@/features/organizations/schemas';

const NO_ORGANIZATION_RESULT = {
  ok: false,
  error: { code: 'not_allowed', message: 'No active organization.' },
} as const;

function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(isoDate));
}

function failureResult<T>(result: OrganizationsResult<T>): OrganizationsResult<T> {
  return result;
}

export function TeamPage() {
  const { activeOrganization, isLoading: orgLoading, refreshOrganizations } = useOrganization();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const orgId = activeOrganization?.id ?? null;
  const viewerRole = activeOrganization?.role ?? null;
  const isOwner = viewerRole === 'owner';
  const isAdmin = viewerRole === 'owner' || viewerRole === 'admin';

  const [actionError, setActionError] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdInvitation, setCreatedInvitation] = useState<Invitation | null>(null);
  const [copied, setCopied] = useState(false);

  const membersQuery = useQuery({
    ...organizationMembersQueryOptions(orgId ?? 'none'),
    enabled: orgId !== null,
  });
  const invitationsQuery = useQuery({
    ...organizationInvitationsQueryOptions(orgId ?? 'none'),
    enabled: orgId !== null && isAdmin,
  });

  const inviteForm = useForm<InviteMemberValues>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { email: '', role: 'member' },
  });

  const invalidateOrganizationData = async (targetOrgId: string): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: organizationsQueryKeys.members(targetOrgId) }),
      queryClient.invalidateQueries({ queryKey: organizationsQueryKeys.invitations(targetOrgId) }),
    ]);
  };

  const roleMutation = useMutation({
    mutationFn: (input: { readonly userId: string; readonly role: OrganizationRole }) =>
      orgId === null
        ? Promise.resolve(failureResult<OrganizationMember>(NO_ORGANIZATION_RESULT))
        : updateMemberRole(orgId, input.userId, input.role),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) =>
      orgId === null
        ? Promise.resolve(failureResult<undefined>(NO_ORGANIZATION_RESULT))
        : removeMember(orgId, userId),
  });

  const inviteMutation = useMutation({
    mutationFn: (values: InviteMemberValues) =>
      orgId === null
        ? Promise.resolve(failureResult<Invitation>(NO_ORGANIZATION_RESULT))
        : createInvitation(orgId, values.email, values.role),
  });

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) => revokeInvitation(invitationId),
  });

  const handleRoleChange = async (member: OrganizationMemberView, role: string): Promise<void> => {
    if (orgId === null) return;
    const parsed = updateRoleSchema.safeParse({ role });
    if (!parsed.success) {
      setActionError('Choose a valid role.');
      return;
    }

    setActionError(null);
    const result = await roleMutation.mutateAsync({
      userId: member.userId,
      role: parsed.data.role,
    });
    if (!result.ok) {
      setActionError(result.error.message);
      return;
    }

    await invalidateOrganizationData(orgId);
    await refreshOrganizations();
  };

  const handleRemoveMember = async (member: OrganizationMemberView): Promise<void> => {
    if (orgId === null) return;
    setActionError(null);
    const result = await removeMutation.mutateAsync(member.userId);
    if (!result.ok) {
      setActionError(result.error.message);
      return;
    }

    await invalidateOrganizationData(orgId);
    await refreshOrganizations();
  };

  const handleInvite = async (values: InviteMemberValues): Promise<void> => {
    if (orgId === null) return;
    setInviteError(null);
    setCopied(false);
    const result = await inviteMutation.mutateAsync(values);
    if (!result.ok) {
      setInviteError(result.error.message);
      return;
    }

    setCreatedInvitation(result.data);
    inviteForm.reset({ email: '', role: 'member' });
    await queryClient.invalidateQueries({ queryKey: organizationsQueryKeys.invitations(orgId) });
  };

  const handleRevoke = async (invitation: InvitationSummary): Promise<void> => {
    if (orgId === null) return;
    setActionError(null);
    const result = await revokeMutation.mutateAsync(invitation.id);
    if (!result.ok) {
      setActionError(result.error.message);
      return;
    }

    await queryClient.invalidateQueries({ queryKey: organizationsQueryKeys.invitations(orgId) });
  };

  const handleCopyLink = async (link: string): Promise<void> => {
    try {
      if (globalThis.navigator.clipboard === undefined) return;
      await globalThis.navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (activeOrganization === null) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <header>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Team</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Team</h1>
        </header>
        {orgLoading ? (
          <p role="status" className="mt-6 text-sm text-muted">
            Loading organization…
          </p>
        ) : (
          <div className="mt-6 space-y-3">
            <Alert variant="error">No organization is available for your account.</Alert>
            <Button
              variant="secondary"
              onClick={() => {
                void refreshOrganizations();
              }}
            >
              Try again
            </Button>
          </div>
        )}
      </div>
    );
  }

  const members = membersQuery.data ?? [];
  const invitations = invitationsQuery.data ?? [];
  const ownerCount = members.filter((member) => member.role === 'owner').length;
  const pendingAction =
    roleMutation.isPending || removeMutation.isPending || revokeMutation.isPending;
  const inviteLink =
    createdInvitation !== null ? buildInvitationUrl(createdInvitation.token) : null;

  return (
    <div className="mx-auto w-full max-w-4xl">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Team</p>
        <h1 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">Team</h1>
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
          <span>Organization:</span>
          <span className="font-medium text-ink">{activeOrganization.name}</span>
          <span aria-hidden="true">&middot;</span>
          <span>Your role:</span>
          <Badge>{activeOrganization.role}</Badge>
        </p>
      </header>

      {actionError !== null ? (
        <Alert variant="error" className="mt-6">
          {actionError}
        </Alert>
      ) : null}

      <section aria-labelledby="members-title" className="mt-8">
        <h2 id="members-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
          Members
        </h2>

        {membersQuery.isLoading ? (
          <p role="status" className="mt-3 text-sm text-muted">
            Loading members…
          </p>
        ) : membersQuery.isError ? (
          <div className="mt-3 space-y-3">
            <Alert variant="error">{membersQuery.error.message}</Alert>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void membersQuery.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : (
          <ul
            aria-label="Members"
            className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60"
          >
            {members.map((member) => {
              const isSelf = member.userId === user?.id;
              const label = member.email ?? member.fullName ?? 'Member';
              const isLastOwner = member.role === 'owner' && ownerCount <= 1;
              const canManageRow = isOwner || (isAdmin && member.role !== 'owner');
              const roleOptions: readonly OrganizationRole[] = isOwner
                ? ['member', 'admin', 'owner']
                : ['member', 'admin'];

              return (
                <li
                  key={member.membershipId}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">
                      {label}
                      {isSelf ? ' (you)' : ''}
                    </p>
                    {member.fullName !== null && member.fullName !== '' ? (
                      <p className="truncate text-xs text-muted">{member.fullName}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{member.role}</Badge>

                    {canManageRow ? (
                      <>
                        <select
                          aria-label={`Role for ${label}`}
                          value={member.role}
                          disabled={pendingAction || isLastOwner}
                          title={
                            isLastOwner
                              ? 'An organization must have at least one owner.'
                              : undefined
                          }
                          onChange={(event) => {
                            void handleRoleChange(member, event.target.value);
                          }}
                          className="h-9 rounded-lg border border-line bg-surface px-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          {roleOptions.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>

                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove ${label}`}
                          disabled={pendingAction || isLastOwner}
                          title={
                            isLastOwner
                              ? 'An organization must have at least one owner.'
                              : undefined
                          }
                          onClick={() => {
                            void handleRemoveMember(member);
                          }}
                        >
                          Remove
                        </Button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {isAdmin ? (
        <>
          <section aria-labelledby="invite-title" className="mt-10">
            <h2
              id="invite-title"
              className="text-sm font-semibold uppercase tracking-wide text-muted"
            >
              Invite member
            </h2>

            <form
              noValidate
              className="mt-3 space-y-4 rounded-2xl border border-line bg-surface/60 p-4 sm:p-5"
              onSubmit={(event) => {
                void inviteForm.handleSubmit(handleInvite)(event);
              }}
            >
              {inviteError !== null ? <Alert variant="error">{inviteError}</Alert> : null}

              <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
                <TextField
                  id="invite-email"
                  label="Email"
                  type="email"
                  autoComplete="off"
                  error={inviteForm.formState.errors.email?.message}
                  {...inviteForm.register('email')}
                />

                <div className="space-y-1.5">
                  <label htmlFor="invite-role" className="block text-sm font-medium text-ink">
                    Role
                  </label>
                  <select
                    id="invite-role"
                    className="h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    {...inviteForm.register('role')}
                  >
                    <option value="member">member</option>
                    <option value="admin">admin</option>
                  </select>
                  {inviteForm.formState.errors.role?.message !== undefined ? (
                    <p className="text-xs text-danger">
                      {inviteForm.formState.errors.role.message}
                    </p>
                  ) : null}
                </div>
              </div>

              <Button type="submit" disabled={inviteForm.formState.isSubmitting}>
                {inviteForm.formState.isSubmitting ? 'Sending…' : 'Send invitation'}
              </Button>
            </form>

            {createdInvitation !== null && inviteLink !== null ? (
              <Alert variant="success" className="mt-4">
                <p className="font-medium text-ink">
                  Invitation created for {createdInvitation.email}.
                </p>
                <p className="mt-1 text-muted">
                  Share this link with them. It expires on{' '}
                  {formatDate(createdInvitation.expires_at)}.
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    readOnly
                    aria-label="Invitation link"
                    value={inviteLink}
                    onFocus={(event) => {
                      event.currentTarget.select();
                    }}
                    className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 font-mono text-xs text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void handleCopyLink(inviteLink);
                    }}
                  >
                    {copied ? 'Copied' : 'Copy link'}
                  </Button>
                </div>
              </Alert>
            ) : null}
          </section>

          <section aria-labelledby="invitations-title" className="mt-10">
            <h2
              id="invitations-title"
              className="text-sm font-semibold uppercase tracking-wide text-muted"
            >
              Pending invitations
            </h2>

            {invitationsQuery.isLoading ? (
              <p role="status" className="mt-3 text-sm text-muted">
                Loading invitations…
              </p>
            ) : invitationsQuery.isError ? (
              <div className="mt-3 space-y-3">
                <Alert variant="error">{invitationsQuery.error.message}</Alert>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void invitationsQuery.refetch();
                  }}
                >
                  Try again
                </Button>
              </div>
            ) : invitations.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No pending invitations.</p>
            ) : (
              <ul
                aria-label="Pending invitations"
                className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/60"
              >
                {invitations.map((invitation) => (
                  <li
                    key={invitation.id}
                    className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{invitation.email}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                        <Badge>{invitation.role}</Badge>
                        <span>
                          Expires{' '}
                          <time dateTime={invitation.expiresAt}>
                            {formatDate(invitation.expiresAt)}
                          </time>
                        </span>
                      </p>
                    </div>

                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Revoke invitation for ${invitation.email}`}
                      disabled={pendingAction}
                      onClick={() => {
                        void handleRevoke(invitation);
                      }}
                    >
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <Alert variant="info" className="mt-10">
          Only admins can invite members. You can view the team above.
        </Alert>
      )}
    </div>
  );
}
