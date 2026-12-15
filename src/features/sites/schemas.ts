import { z } from 'zod';

/**
 * Client-side validation for site and subdomain forms. The database checks are
 * the security boundary; these schemas only give immediate, readable feedback.
 */

export const SITE_SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,22}[a-z0-9])?$/;
export const SUBDOMAIN_LABEL_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Mirrors the Router Worker's server-side reserved labels. */
export const RESERVED_SUBDOMAIN_LABELS = [
  'admin',
  'api',
  'app',
  'billing',
  'cdn',
  'dashboard',
  'mail',
  'status',
  'support',
  'www',
] as const;

export const createSiteSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Site name is required.')
    .max(80, 'Site name must be 80 characters or fewer.'),
});

export const createSubdomainSchema = z.object({
  label: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Subdomain is required.')
    .max(63, 'Subdomain must be 63 characters or fewer.')
    .regex(
      SUBDOMAIN_LABEL_PATTERN,
      'Use lowercase letters, numbers and single hyphens; do not start or end with a hyphen.',
    )
    .refine((label) => !label.includes('--'), 'Use single hyphens only.')
    .refine((label) => !label.startsWith('xn--'), 'Punycode subdomains are not supported.')
    .refine(
      (label) => !(RESERVED_SUBDOMAIN_LABELS as readonly string[]).includes(label),
      'This subdomain is reserved.',
    ),
});

export type CreateSiteValues = z.infer<typeof createSiteSchema>;
export type CreateSubdomainValues = z.infer<typeof createSubdomainSchema>;

function slugBaseFromName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 14)
    .replace(/-+$/g, '');
}

function randomHexSuffix(byteLength = 4): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates a per-organization site slug that satisfies the database CHECK
 * constraint and stays within 24 characters. The random suffix avoids
 * collisions between organizations with similar names.
 */
export function generateSiteSlug(name: string): string {
  const base = slugBaseFromName(name) || 'site';
  return `${base}-${randomHexSuffix()}`;
}
