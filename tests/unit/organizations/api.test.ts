import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  acceptInvitation,
  buildInvitationUrl,
  createInvitation,
  createOrganization,
  generateOrganizationSlug,
  getInvitationPreview,
  getOrganization,
  listInvitations,
  listMembers,
  listMyOrganizations,
  mapOrganizationsError,
  removeMember,
  revokeInvitation,
  updateMemberRole,
} from '@/features/organizations/api';

const mocks = vi.hoisted((): { client: unknown } => ({ client: null }));

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => mocks.client,
}));

interface QueryResult {
  readonly data?: unknown;
  readonly error?: unknown;
}

/** Minimal thenable PostgREST-style query builder for tests. */
function query(result: QueryResult = {}): Record<string, unknown> {
  const resolved = { data: null, error: null, ...result };
  const builder: Record<string, unknown> = {};
  const self = (): Record<string, unknown> => builder;
  for (const method of ['select', 'eq', 'is', 'order', 'update', 'insert', 'delete']) {
    builder[method] = vi.fn(self);
  }
  builder.maybeSingle = vi.fn(() => Promise.resolve(resolved));
  builder.single = vi.fn(() => Promise.resolve(resolved));
  builder.then = (
    onFulfilled?: (value: typeof resolved) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(resolved).then(onFulfilled, onRejected);
  return builder;
}

function createClientMock(
  options: {
    readonly user?: { readonly id: string; readonly email?: string } | null;
    readonly from?: unknown;
    readonly rpc?: unknown;
  } = {},
): Record<string, unknown> {
  const user =
    options.user === undefined ? { id: 'user-1', email: 'ada@example.test' } : options.user;
  return {
    auth: {
      getUser: vi.fn(() =>
        Promise.resolve(
          user === null
            ? { data: { user: null }, error: { message: 'not signed in' } }
            : { data: { user }, error: null },
        ),
      ),
    },
    from: options.from ?? vi.fn(),
    rpc: options.rpc ?? vi.fn(),
  };
}

const ORG_A = {
  id: 'org-1',
  name: 'Ada Personal',
  slug: 'ada-personal-1234abcd',
  is_personal: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const ORG_B = {
  id: 'org-2',
  name: 'Acme Team',
  slug: 'acme-team-abcd1234',
  is_personal: false,
  created_at: '2026-02-01T00:00:00.000Z',
  updated_at: '2026-02-01T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client = undefined;
});

describe('mapOrganizationsError', () => {
  it.each([
    [
      'Only an organization owner can change ownership roles',
      { code: 'not_allowed', message: 'Only an owner can change ownership roles.' },
    ],
    [
      'Only an organization owner can remove an owner',
      { code: 'not_allowed', message: 'Only an owner can remove another owner.' },
    ],
    [
      'Only an organization owner can grant the owner role',
      { code: 'not_allowed', message: 'Only an owner can grant the owner role.' },
    ],
    [
      'An organization must keep at least one owner',
      { code: 'conflict', message: 'An organization must have at least one owner.' },
    ],
    [
      'Only an organization admin can modify this invitation',
      { code: 'not_allowed', message: 'Only an admin can modify invitations.' },
    ],
    [
      'Invitation not found',
      {
        code: 'invitation_not_found',
        message: 'This invitation link is invalid or no longer exists.',
      },
    ],
    [
      'Invitation has already been accepted',
      {
        code: 'invitation_already_accepted',
        message: 'This invitation has already been accepted.',
      },
    ],
    [
      'Invitation has expired',
      {
        code: 'invitation_expired',
        message: 'This invitation has expired. Ask an organization admin for a new one.',
      },
    ],
    [
      'This invitation was issued for a different email address',
      {
        code: 'invitation_email_mismatch',
        message:
          'This invitation was sent to a different email address. Sign in with the invited address and try again.',
      },
    ],
  ])('maps trigger/RPC message "%s"', (message, expected) => {
    expect(mapOrganizationsError({ code: '42501', message })).toEqual(expected);
  });

  it('maps generic RLS violations', () => {
    expect(
      mapOrganizationsError({
        code: '42501',
        message: 'new row violates row-level security policy',
      }),
    ).toEqual({
      code: 'not_allowed',
      message: 'You do not have permission to perform this action.',
    });
    expect(
      mapOrganizationsError({
        code: '42501',
        message: 'permission denied for table organizations',
      }),
    ).toEqual({
      code: 'not_allowed',
      message: 'You do not have permission to perform this action.',
    });
  });

  it('maps duplicate pending invitations', () => {
    expect(
      mapOrganizationsError({
        code: '23505',
        message:
          'duplicate key value violates unique constraint "invitations_pending_org_email_idx"',
      }),
    ).toEqual({ code: 'conflict', message: 'A pending invitation for this email already exists.' });
  });

  it('maps network and unknown errors', () => {
    expect(mapOrganizationsError({ message: 'TypeError: Failed to fetch', status: 0 })).toEqual({
      code: 'network',
      message: 'Unable to reach the server. Please try again.',
    });
    expect(
      mapOrganizationsError({ message: 'some internal database detail', code: 'XX000' }),
    ).toEqual({
      code: 'unknown',
      message: 'Something went wrong. Please try again.',
    });
    expect(mapOrganizationsError(null)).toEqual({
      code: 'unknown',
      message: 'Something went wrong. Please try again.',
    });
  });
});

describe('listMyOrganizations', () => {
  it('queries memberships for the current user and returns organizations with role, personal first', async () => {
    const from = vi.fn();
    const builder = query({
      data: [
        { role: 'member', organization_id: ORG_B.id, organizations: ORG_B },
        { role: 'owner', organization_id: ORG_A.id, organizations: ORG_A },
      ],
    });
    from.mockReturnValue(builder);
    mocks.client = createClientMock({ from, user: { id: 'user-1' } });

    const result = await listMyOrganizations();

    expect(from).toHaveBeenCalledWith('organization_members');
    expect(builder.select).toHaveBeenCalledWith('role, organization_id, organizations(*)');
    expect(builder.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(result).toEqual({
      ok: true,
      data: [
        { ...ORG_A, role: 'owner' },
        { ...ORG_B, role: 'member' },
      ],
    });
  });

  it('returns not_authenticated when there is no user', async () => {
    mocks.client = createClientMock({ user: null });
    const result = await listMyOrganizations();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('not_authenticated');
  });
});

describe('getOrganization', () => {
  it('returns the organization or not_found', async () => {
    const found = vi.fn().mockReturnValue(query({ data: ORG_A }));
    mocks.client = createClientMock({ from: found });
    expect(await getOrganization('org-1')).toEqual({ ok: true, data: ORG_A });

    const missing = vi.fn().mockReturnValue(query({ data: null }));
    mocks.client = createClientMock({ from: missing });
    const result = await getOrganization('missing');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('not_found');
  });
});

describe('createOrganization', () => {
  it('inserts without RETURNING, retries on a slug collision and selects the created row', async () => {
    const collisionInsert = query({ error: { code: '23505', message: 'duplicate key value' } });
    const okInsert = query({ error: null });
    const selectBuilder = query({ data: ORG_B });
    const from = vi
      .fn()
      .mockReturnValueOnce(collisionInsert)
      .mockReturnValueOnce(okInsert)
      .mockReturnValueOnce(selectBuilder);
    mocks.client = createClientMock({ from });

    const result = await createOrganization('  Acme Team  ');

    expect(result).toEqual({ ok: true, data: { ...ORG_B, role: 'owner' } });
    expect(from).toHaveBeenCalledTimes(3);
    expect(okInsert.insert).toHaveBeenCalledWith({
      name: 'Acme Team',
      slug: expect.stringMatching(/^acme-team-[0-9a-f]{8}$/) as unknown,
      is_personal: false,
    });
    expect(okInsert.select).not.toHaveBeenCalled();
    expect(selectBuilder.eq).toHaveBeenCalledWith('slug', expect.any(String) as unknown);
  });

  it('maps permission errors', async () => {
    const insert = query({
      error: { code: '42501', message: 'new row violates row-level security policy' },
    });
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(insert) });

    const result = await createOrganization('Acme Team');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: 'not_allowed',
      message: 'You do not have permission to perform this action.',
    });
  });
});

describe('listMembers', () => {
  it('calls the list_organization_members RPC and maps rows', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        {
          user_id: 'user-1',
          email: 'ada@example.test',
          full_name: 'Ada Lovelace',
          role: 'owner',
          membership_id: 'm-1',
          joined_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      error: null,
    });
    mocks.client = createClientMock({ rpc });

    const result = await listMembers('org-1');

    expect(rpc).toHaveBeenCalledWith('list_organization_members', { p_org_id: 'org-1' });
    expect(result).toEqual({
      ok: true,
      data: [
        {
          userId: 'user-1',
          email: 'ada@example.test',
          fullName: 'Ada Lovelace',
          role: 'owner',
          membershipId: 'm-1',
          joinedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
  });
});

describe('updateMemberRole', () => {
  it('updates the role and maps trigger errors', async () => {
    const updated = query({ data: { id: 'm-2', role: 'admin' } });
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(updated) });
    expect(await updateMemberRole('org-1', 'user-2', 'admin')).toEqual({
      ok: true,
      data: { id: 'm-2', role: 'admin' },
    });
    expect(updated.update).toHaveBeenCalledWith({ role: 'admin' });

    const blocked = query({
      error: { code: '42501', message: 'Only an organization owner can change ownership roles' },
    });
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(blocked) });
    const result = await updateMemberRole('org-1', 'user-1', 'member');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: 'not_allowed',
      message: 'Only an owner can change ownership roles.',
    });
  });

  it('returns not_allowed when no row was updated (RLS filtered)', async () => {
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(query({ data: null })) });
    const result = await updateMemberRole('org-1', 'user-2', 'owner');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('not_allowed');
  });
});

describe('removeMember', () => {
  it('deletes the membership and surfaces last-owner errors', async () => {
    const removed = query({ data: [{ id: 'm-2' }] });
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(removed) });
    expect(await removeMember('org-1', 'user-2')).toEqual({ ok: true, data: undefined });

    const lastOwner = query({
      error: { code: '23514', message: 'An organization must keep at least one owner' },
    });
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(lastOwner) });
    const result = await removeMember('org-1', 'user-1');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe('An organization must have at least one owner.');

    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(query({ data: [] })) });
    const missing = await removeMember('org-1', 'user-9');
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.error.code).toBe('not_found');
  });
});

describe('invitations', () => {
  const INVITATION = {
    id: 'inv-1',
    organization_id: 'org-1',
    email: 'new@example.test',
    role: 'member',
    token: 'a'.repeat(64),
    invited_by: 'user-1',
    expires_at: '2026-12-22T00:00:00.000Z',
    accepted_at: null,
    created_at: '2026-12-15T00:00:00.000Z',
  };

  it('createInvitation inserts with invited_by = current user and returns the token', async () => {
    const builder = query({ data: INVITATION });
    const from = vi.fn().mockReturnValue(builder);
    mocks.client = createClientMock({ from, user: { id: 'user-1' } });

    const result = await createInvitation('org-1', '  New@Example.test ', 'member');

    expect(result).toEqual({ ok: true, data: INVITATION });
    expect(builder.insert).toHaveBeenCalledWith({
      organization_id: 'org-1',
      email: 'new@example.test',
      role: 'member',
      invited_by: 'user-1',
    });
  });

  it('createInvitation maps duplicate pending invitations', async () => {
    mocks.client = createClientMock({
      from: vi.fn().mockReturnValue(
        query({
          error: {
            code: '23505',
            message:
              'duplicate key value violates unique constraint "invitations_pending_org_email_idx"',
          },
        }),
      ),
    });
    const result = await createInvitation('org-1', 'new@example.test', 'member');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe('A pending invitation for this email already exists.');
  });

  it('listInvitations returns pending invitations without selecting tokens', async () => {
    const row = { ...INVITATION };
    const builder = query({ data: [row] });
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(builder) });

    const result = await listInvitations('org-1');

    expect(builder.select).toHaveBeenCalledWith(
      'id, organization_id, email, role, invited_by, expires_at, created_at',
    );
    expect(builder.is).toHaveBeenCalledWith('accepted_at', null);
    expect(result).toEqual({
      ok: true,
      data: [
        {
          id: 'inv-1',
          organizationId: 'org-1',
          email: 'new@example.test',
          role: 'member',
          invitedBy: 'user-1',
          expiresAt: INVITATION.expires_at,
          createdAt: INVITATION.created_at,
        },
      ],
    });
  });

  it('revokeInvitation deletes the row and maps non-admin errors', async () => {
    const builder = query({ data: [{ id: 'inv-1' }] });
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(builder) });
    expect(await revokeInvitation('inv-1')).toEqual({ ok: true, data: undefined });
    expect(builder.delete).toHaveBeenCalled();

    const denied = query({
      error: { code: '42501', message: 'Only an organization admin can modify this invitation' },
    });
    mocks.client = createClientMock({ from: vi.fn().mockReturnValue(denied) });
    const result = await revokeInvitation('inv-1');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe('Only an admin can modify invitations.');
  });
});

describe('acceptInvitation and invitation preview', () => {
  it('acceptInvitation calls the RPC and returns the organization id', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'org-2', error: null });
    mocks.client = createClientMock({ rpc });

    const result = await acceptInvitation('tok');

    expect(rpc).toHaveBeenCalledWith('accept_invitation', { p_token: 'tok' });
    expect(result).toEqual({ ok: true, data: { organizationId: 'org-2' } });
  });

  it.each([
    ['Invitation has expired', 'invitation_expired'],
    ['Invitation has already been accepted', 'invitation_already_accepted'],
    ['Invitation not found', 'invitation_not_found'],
    ['This invitation was issued for a different email address', 'invitation_email_mismatch'],
  ])('acceptInvitation maps "%s"', async (message, expectedCode) => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'P0002', message } });
    mocks.client = createClientMock({ rpc });
    const result = await acceptInvitation('tok');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe(expectedCode);
    expect(result.error.message).not.toContain(message);
  });

  it('getInvitationPreview maps a row and handles unknown tokens', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        {
          organization_id: 'org-2',
          organization_name: 'Acme Team',
          role: 'member',
          inviter_email: 'owner@example.test',
          expires_at: '2026-12-22T00:00:00.000Z',
          accepted_at: null,
          is_expired: false,
          is_member: false,
        },
      ],
      error: null,
    });
    mocks.client = createClientMock({ rpc });

    const result = await getInvitationPreview('tok');
    expect(rpc).toHaveBeenCalledWith('get_invitation_preview', { p_token: 'tok' });
    expect(result).toEqual({
      ok: true,
      data: {
        organizationId: 'org-2',
        organizationName: 'Acme Team',
        role: 'member',
        inviterEmail: 'owner@example.test',
        expiresAt: '2026-12-22T00:00:00.000Z',
        acceptedAt: null,
        isExpired: false,
        isMember: false,
      },
    });

    mocks.client = createClientMock({ rpc: vi.fn().mockResolvedValue({ data: [], error: null }) });
    const missing = await getInvitationPreview('unknown');
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.error.code).toBe('invitation_not_found');
  });
});

describe('slug and invite link helpers', () => {
  it('generates URL-safe, unique-looking slugs', () => {
    const first = generateOrganizationSlug('  Café & Co.  ');
    const second = generateOrganizationSlug('  Café & Co.  ');
    expect(first).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(first.startsWith('cafe-co-')).toBe(true);
    expect(second).not.toBe(first);
    expect(generateOrganizationSlug('***')).toMatch(/^org-[0-9a-f]{8}$/);
  });

  it('builds invitation links from the configured dashboard origin', () => {
    expect(buildInvitationUrl('abc123')).toBe('http://localhost:5173/invitations/abc123');
    expect(buildInvitationUrl('a/b')).toBe('http://localhost:5173/invitations/a%2Fb');
  });
});
