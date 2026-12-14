import { z } from 'zod';

export const ORGANIZATION_ROLES = ['owner', 'admin', 'member'] as const;
export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

export const INVITABLE_ROLES = ['admin', 'member'] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** Organization name: trimmed, 2-100 characters (free text; slug is generated). */
export const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters.')
    .max(100, 'Organization name must be 100 characters or fewer.'),
});

export const inviteMemberSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter an email address.')
    .pipe(z.email({ error: 'Enter a valid email address.' })),
  role: z.enum(INVITABLE_ROLES, { error: 'Choose either admin or member.' }),
});

export const updateRoleSchema = z.object({
  role: z.enum(ORGANIZATION_ROLES, { error: 'Choose owner, admin or member.' }),
});

export type CreateOrganizationValues = z.infer<typeof createOrganizationSchema>;
export type InviteMemberValues = z.infer<typeof inviteMemberSchema>;
export type UpdateRoleValues = z.infer<typeof updateRoleSchema>;
