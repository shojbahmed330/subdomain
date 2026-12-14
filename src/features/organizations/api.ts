import { queryOptions } from '@tanstack/react-query';

import { envResult } from '@/config/env';
import { getSupabaseClient } from '@/lib/supabase/client';
import {
  INVITABLE_ROLES,
  ORGANIZATION_ROLES,
  type InvitableRole,
  type OrganizationRole,
} from '@/features/organizations/schemas';
import { invitationPath } from '@/routes/paths';
import type { Database } from '@/types/database';

/**
 * Organizations, members and invitations data access.
 *
 * Every request uses the typed browser client with the public anon key; RLS
 * and the RBAC triggers from Step 2.1 are the security boundary. Components
 * never call `supabase.from()` / `supabase.rpc()` directly — they go through
 * these functions. Raw database errors are mapped to static, user-friendly
 * messages and never surfaced verbatim.
 */

type SupabaseBrowserClient = ReturnType<typeof getSupabaseClient>;

export type Organization = Database['public']['Tables']['organizations']['Row'];
export type OrganizationMember = Database['public']['Tables']['organization_members']['Row'];
export type Invitation = Database['public']['Tables']['invitations']['Row'];

export interface OrganizationWithRole extends Organization {
  readonly role: OrganizationRole;
}

export interface OrganizationMemberView {
  readonly userId: string;
  readonly email: string | null;
  readonly fullName: string | null;
  readonly role: OrganizationRole;
  readonly membershipId: string;
  readonly joinedAt: string;
}

export interface InvitationSummary {
  readonly id: string;
  readonly organizationId: string;
  readonly email: string;
  readonly role: InvitableRole;
  readonly invitedBy: string;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface InvitationPreview {
  readonly organizationId: string;
  readonly organizationName: string;
  readonly role: InvitableRole;
  readonly inviterEmail: string | null;
  readonly expiresAt: string;
  readonly acceptedAt: string | null;
  readonly isExpired: boolean;
  readonly isMember: boolean;
}

export type OrganizationsErrorCode =
  | 'not_authenticated'
  | 'not_allowed'
  | 'not_found'
  | 'conflict'
  | 'network'
  | 'unknown'
  | 'invitation_not_found'
  | 'invitation_already_accepted'
  | 'invitation_expired'
  | 'invitation_email_mismatch';

export interface OrganizationsError {
  readonly code: OrganizationsErrorCode;
  readonly message: string;
}

export type OrganizationsResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: OrganizationsError };

export const ORGANIZATION_ERROR_MESSAGES = {
  notAllowed: 'You do not have permission to perform this action.',
  notAuthenticated: 'Sign in to continue.',
  network: 'Unable to reach the server. Please try again.',
  unknown: 'Something went wrong. Please try again.',
  invitationNotFound: 'This invitation link is invalid or no longer exists.',
  invitationAlreadyAccepted: 'This invitation has already been accepted.',
  invitationExpired: 'This invitation has expired. Ask an organization admin for a new one.',
  invitationEmailMismatch:
    'This invitation was sent to a different email address. Sign in with the invited address and try again.',
} as const;

interface DatabaseErrorLike {
  readonly code?: string | null;
  readonly message?: string | null;
  readonly name?: string | null;
  readonly status?: number | null;
}

/** Maps Supabase/PostgREST/trigger errors to static, user-facing messages. */
export function mapOrganizationsError(error: DatabaseErrorLike | null): OrganizationsError {
  const code = error?.code ?? '';
  const message = (error?.message ?? '').toLowerCase();
  const name = error?.name ?? '';

  // Specific trigger/RPC messages first: several of them use SQLSTATE 42501,
  // which would otherwise be swallowed by the generic permission message.
  if (message.includes('only an organization owner can change ownership roles')) {
    return { code: 'not_allowed', message: 'Only an owner can change ownership roles.' };
  }
  if (message.includes('only an organization owner can remove an owner')) {
    return { code: 'not_allowed', message: 'Only an owner can remove another owner.' };
  }
  if (message.includes('only an organization owner can grant the owner role')) {
    return { code: 'not_allowed', message: 'Only an owner can grant the owner role.' };
  }
  if (message.includes('an organization must keep at least one owner')) {
    return { code: 'conflict', message: 'An organization must have at least one owner.' };
  }
  if (message.includes('only an organization admin can modify this invitation')) {
    return { code: 'not_allowed', message: 'Only an admin can modify invitations.' };
  }
  if (message.includes('invitation not found')) {
    return {
      code: 'invitation_not_found',
      message: ORGANIZATION_ERROR_MESSAGES.invitationNotFound,
    };
  }
  if (message.includes('invitation has already been accepted')) {
    return {
      code: 'invitation_already_accepted',
      message: ORGANIZATION_ERROR_MESSAGES.invitationAlreadyAccepted,
    };
  }
  if (message.includes('invitation has expired')) {
    return { code: 'invitation_expired', message: ORGANIZATION_ERROR_MESSAGES.invitationExpired };
  }
  if (message.includes('issued for a different email address')) {
    return {
      code: 'invitation_email_mismatch',
      message: ORGANIZATION_ERROR_MESSAGES.invitationEmailMismatch,
    };
  }
  if (message.includes('must be signed in to accept an invitation')) {
    return { code: 'not_authenticated', message: 'Sign in to accept this invitation.' };
  }
  if (
    code === '42501' ||
    message.includes('permission denied') ||
    message.includes('row-level security')
  ) {
    return { code: 'not_allowed', message: ORGANIZATION_ERROR_MESSAGES.notAllowed };
  }
  if (code === '23505') {
    if (message.includes('invitation')) {
      return { code: 'conflict', message: 'A pending invitation for this email already exists.' };
    }
    return { code: 'conflict', message: 'This item already exists.' };
  }
  if (
    name === 'AuthRetryableFetchError' ||
    error?.status === 0 ||
    message.includes('failed to fetch') ||
    message.includes('fetch failed') ||
    message.includes('network')
  ) {
    return { code: 'network', message: ORGANIZATION_ERROR_MESSAGES.network };
  }

  return { code: 'unknown', message: ORGANIZATION_ERROR_MESSAGES.unknown };
}

function mapUnexpectedError(cause: unknown): OrganizationsError {
  if (cause instanceof Error && /fetch|network/i.test(cause.message)) {
    return { code: 'network', message: ORGANIZATION_ERROR_MESSAGES.network };
  }
  return { code: 'unknown', message: ORGANIZATION_ERROR_MESSAGES.unknown };
}

function failure<T>(code: OrganizationsErrorCode, message: string): OrganizationsResult<T> {
  return { ok: false, error: { code, message } };
}

function isOrganizationRole(value: string): value is OrganizationRole {
  return (ORGANIZATION_ROLES as readonly string[]).includes(value);
}

function isInvitableRole(value: string): value is InvitableRole {
  return (INVITABLE_ROLES as readonly string[]).includes(value);
}

function slugBaseFromName(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return base === '' ? 'org' : base;
}

function randomHexSuffix(byteLength = 4): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates a URL-safe organization slug that satisfies the DB CHECK constraint
 * `^[a-z0-9]+(-[a-z0-9]+)*$` and includes a random suffix to avoid collisions.
 */
export function generateOrganizationSlug(name: string): string {
  return `${slugBaseFromName(name)}-${randomHexSuffix()}`;
}

/** Full invite link built from the configured dashboard origin (never hardcoded). */
export function buildInvitationUrl(token: string): string {
  const path = invitationPath(token);
  if (!envResult.ok) return path;
  return `${envResult.config.dashboardUrl.replace(/\/+$/, '')}${path}`;
}

async function requireUserId(
  client: SupabaseBrowserClient,
): Promise<{ readonly userId: string } | { readonly failure: OrganizationsResult<never> }> {
  const { data, error } = await client.auth.getUser();
  if (error !== null || data.user === null) {
    return { failure: failure('not_authenticated', ORGANIZATION_ERROR_MESSAGES.notAuthenticated) };
  }
  return { userId: data.user.id };
}

/** Organizations the current user belongs to, with the user's role. */
export async function listMyOrganizations(): Promise<OrganizationsResult<OrganizationWithRole[]>> {
  try {
    const client = getSupabaseClient();
    const auth = await requireUserId(client);
    if ('failure' in auth) return auth.failure;

    const { data, error } = await client
      .from('organization_members')
      .select('role, organization_id, organizations(*)')
      .eq('user_id', auth.userId);

    if (error !== null) {
      return { ok: false, error: mapOrganizationsError(error) };
    }

    const organizations: OrganizationWithRole[] = [];
    for (const row of data ?? []) {
      const organization = row.organizations as Organization | null;
      if (organization !== null && isOrganizationRole(row.role)) {
        organizations.push({ ...organization, role: row.role });
      }
    }

    organizations.sort((a, b) => {
      if (a.is_personal !== b.is_personal) return a.is_personal ? -1 : 1;
      return a.created_at.localeCompare(b.created_at);
    });

    return { ok: true, data: organizations };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export async function getOrganization(orgId: string): Promise<OrganizationsResult<Organization>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('organizations')
      .select('*')
      .eq('id', orgId)
      .maybeSingle();

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };
    if (data === null) return failure('not_found', 'Organization not found.');
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

const CREATE_ORGANIZATION_ATTEMPTS = 4;

/**
 * Creates a team organization. The creator's owner membership is added by an
 * AFTER INSERT trigger, so the row is inserted without RETURNING and fetched
 * afterwards with a SELECT (README: "INSERT without RETURNING").
 */
export async function createOrganization(
  name: string,
): Promise<OrganizationsResult<OrganizationWithRole>> {
  try {
    const client = getSupabaseClient();
    const auth = await requireUserId(client);
    if ('failure' in auth) return auth.failure;

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      return failure('unknown', 'Organization name must be between 2 and 100 characters.');
    }

    for (let attempt = 0; attempt < CREATE_ORGANIZATION_ATTEMPTS; attempt += 1) {
      const slug = generateOrganizationSlug(trimmedName);
      const insert = await client
        .from('organizations')
        .insert({ name: trimmedName, slug, is_personal: false });

      if (insert.error !== null) {
        if (insert.error.code === '23505') continue; // slug collision: retry with a new suffix
        return { ok: false, error: mapOrganizationsError(insert.error) };
      }

      const created = await client.from('organizations').select('*').eq('slug', slug).maybeSingle();
      if (created.error !== null) {
        return { ok: false, error: mapOrganizationsError(created.error) };
      }
      if (created.data === null) {
        return failure('unknown', ORGANIZATION_ERROR_MESSAGES.unknown);
      }

      return { ok: true, data: { ...created.data, role: 'owner' } };
    }

    return failure('conflict', 'Could not create the organization. Please try again.');
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

/** Members of an organization with profile email/full_name (via security-definer RPC). */
export async function listMembers(
  orgId: string,
): Promise<OrganizationsResult<OrganizationMemberView[]>> {
  try {
    const { data, error } = await getSupabaseClient().rpc('list_organization_members', {
      p_org_id: orgId,
    });

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };

    const members: OrganizationMemberView[] = [];
    for (const row of data ?? []) {
      members.push({
        userId: row.user_id,
        email: row.email ?? null,
        fullName: row.full_name ?? null,
        role: isOrganizationRole(row.role) ? row.role : 'member',
        membershipId: row.membership_id,
        joinedAt: row.joined_at,
      });
    }

    return { ok: true, data: members };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export async function updateMemberRole(
  orgId: string,
  userId: string,
  role: OrganizationRole,
): Promise<OrganizationsResult<OrganizationMember>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('organization_members')
      .update({ role })
      .eq('organization_id', orgId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };
    if (data === null) {
      return failure('not_allowed', ORGANIZATION_ERROR_MESSAGES.notAllowed);
    }
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

export async function removeMember(
  orgId: string,
  userId: string,
): Promise<OrganizationsResult<undefined>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('organization_members')
      .delete()
      .eq('organization_id', orgId)
      .eq('user_id', userId)
      .select('id');

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };
    if ((data ?? []).length === 0) {
      return failure('not_found', 'Member not found.');
    }
    return { ok: true, data: undefined };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

/**
 * Creates a pending invitation and returns the row including its secret token
 * (needed to build the invite link). Callers must never log the token.
 */
export async function createInvitation(
  orgId: string,
  email: string,
  role: InvitableRole,
): Promise<OrganizationsResult<Invitation>> {
  try {
    const client = getSupabaseClient();
    const auth = await requireUserId(client);
    if ('failure' in auth) return auth.failure;

    const { data, error } = await client
      .from('invitations')
      .insert({
        organization_id: orgId,
        email: email.trim().toLowerCase(),
        role,
        invited_by: auth.userId,
      })
      .select('*')
      .single();

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };
    return { ok: true, data };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

/** Pending invitations of an organization (owners/admins only via RLS). Never selects tokens. */
export async function listInvitations(
  orgId: string,
): Promise<OrganizationsResult<InvitationSummary[]>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('invitations')
      .select('id, organization_id, email, role, invited_by, expires_at, created_at')
      .eq('organization_id', orgId)
      .is('accepted_at', null)
      .order('created_at', { ascending: false });

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };

    const invitations: InvitationSummary[] = [];
    for (const row of data ?? []) {
      invitations.push({
        id: row.id,
        organizationId: row.organization_id,
        email: row.email,
        role: isInvitableRole(row.role) ? row.role : 'member',
        invitedBy: row.invited_by,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      });
    }
    return { ok: true, data: invitations };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

/** Revokes (deletes) a pending invitation. Owners/admins only via RLS. */
export async function revokeInvitation(
  invitationId: string,
): Promise<OrganizationsResult<undefined>> {
  try {
    const { data, error } = await getSupabaseClient()
      .from('invitations')
      .delete()
      .eq('id', invitationId)
      .select('id');

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };
    if ((data ?? []).length === 0) {
      return failure('not_found', 'This invitation could not be found or was already revoked.');
    }
    return { ok: true, data: undefined };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

/** Accepts an invitation through the `accept_invitation` RPC; returns the organization id. */
export async function acceptInvitation(
  token: string,
): Promise<OrganizationsResult<{ readonly organizationId: string }>> {
  try {
    const { data, error } = await getSupabaseClient().rpc('accept_invitation', {
      p_token: token,
    });

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };
    if (typeof data !== 'string' || data === '') {
      return failure('unknown', ORGANIZATION_ERROR_MESSAGES.unknown);
    }
    return { ok: true, data: { organizationId: data } };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

/** Public preview of an invitation by token (limited fields, no invitee email). */
export async function getInvitationPreview(
  token: string,
): Promise<OrganizationsResult<InvitationPreview>> {
  try {
    const { data, error } = await getSupabaseClient().rpc('get_invitation_preview', {
      p_token: token,
    });

    if (error !== null) return { ok: false, error: mapOrganizationsError(error) };
    const row = data?.[0];
    if (row === undefined) {
      return failure('invitation_not_found', ORGANIZATION_ERROR_MESSAGES.invitationNotFound);
    }

    const acceptedAt: string | null = row.accepted_at;
    const inviterEmail: string | null = row.inviter_email;
    return {
      ok: true,
      data: {
        organizationId: row.organization_id,
        organizationName: row.organization_name,
        role: isInvitableRole(row.role) ? row.role : 'member',
        inviterEmail,
        expiresAt: row.expires_at,
        acceptedAt,
        isExpired: row.is_expired,
        isMember: row.is_member,
      },
    };
  } catch (cause) {
    return { ok: false, error: mapUnexpectedError(cause) };
  }
}

/** Error thrown by query helpers so TanStack Query can surface the mapped message. */
export class OrganizationsRequestError extends Error {
  readonly code: OrganizationsErrorCode;

  constructor(error: OrganizationsError) {
    super(error.message);
    this.name = 'OrganizationsRequestError';
    this.code = error.code;
  }
}

export function unwrapOrganizationsResult<T>(result: OrganizationsResult<T>): T {
  if (!result.ok) throw new OrganizationsRequestError(result.error);
  return result.data;
}

export const organizationsQueryKeys = {
  members: (orgId: string) => ['organizations', orgId, 'members'] as const,
  invitations: (orgId: string) => ['organizations', orgId, 'invitations'] as const,
  invitationPreview: (token: string) => ['invitations', 'preview', token] as const,
};

export function organizationMembersQueryOptions(orgId: string) {
  return queryOptions({
    queryKey: organizationsQueryKeys.members(orgId),
    queryFn: async () => unwrapOrganizationsResult(await listMembers(orgId)),
  });
}

export function organizationInvitationsQueryOptions(orgId: string) {
  return queryOptions({
    queryKey: organizationsQueryKeys.invitations(orgId),
    queryFn: async () => unwrapOrganizationsResult(await listInvitations(orgId)),
  });
}

export function invitationPreviewQueryOptions(token: string) {
  return queryOptions({
    queryKey: organizationsQueryKeys.invitationPreview(token),
    queryFn: async () => unwrapOrganizationsResult(await getInvitationPreview(token)),
  });
}
