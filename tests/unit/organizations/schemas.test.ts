import { describe, expect, it } from 'vitest';

import {
  createOrganizationSchema,
  inviteMemberSchema,
  updateRoleSchema,
} from '@/features/organizations/schemas';

describe('createOrganizationSchema', () => {
  it('accepts and trims a valid name', () => {
    const result = createOrganizationSchema.safeParse({ name: '  Acme Team  ' });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.name).toBe('Acme Team');
  });

  it('rejects names shorter than 2 characters', () => {
    const result = createOrganizationSchema.safeParse({ name: ' a ' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe(
      'Organization name must be at least 2 characters.',
    );
  });

  it('rejects names longer than 100 characters', () => {
    const result = createOrganizationSchema.safeParse({ name: 'x'.repeat(101) });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe(
      'Organization name must be 100 characters or fewer.',
    );
  });
});

describe('inviteMemberSchema', () => {
  it('accepts a valid email and invitable role', () => {
    expect(inviteMemberSchema.safeParse({ email: 'ada@example.test', role: 'admin' }).success).toBe(
      true,
    );
    expect(
      inviteMemberSchema.safeParse({ email: 'ada@example.test', role: 'member' }).success,
    ).toBe(true);
  });

  it('rejects an invalid email', () => {
    const result = inviteMemberSchema.safeParse({ email: 'not-an-email', role: 'member' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe('Enter a valid email address.');
  });

  it('rejects the owner role and other unknown roles', () => {
    for (const role of ['owner', 'superadmin', '']) {
      expect(inviteMemberSchema.safeParse({ email: 'ada@example.test', role }).success).toBe(false);
    }
  });
});

describe('updateRoleSchema', () => {
  it('accepts owner, admin and member', () => {
    for (const role of ['owner', 'admin', 'member']) {
      expect(updateRoleSchema.safeParse({ role }).success).toBe(true);
    }
  });

  it('rejects unknown roles', () => {
    expect(updateRoleSchema.safeParse({ role: 'superadmin' }).success).toBe(false);
  });
});
