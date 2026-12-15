import { describe, expect, it } from 'vitest';

import {
  createSiteSchema,
  createSubdomainSchema,
  generateSiteSlug,
  RESERVED_SUBDOMAIN_LABELS,
  SITE_SLUG_PATTERN,
} from '@/features/sites/schemas';

describe('createSiteSchema', () => {
  it('accepts and trims a valid site name', () => {
    const result = createSiteSchema.safeParse({ name: '  My Portfolio  ' });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.name).toBe('My Portfolio');
  });

  it('rejects empty and overlong names', () => {
    expect(createSiteSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(createSiteSchema.safeParse({ name: 'x'.repeat(81) }).success).toBe(false);
  });
});

describe('generateSiteSlug', () => {
  it('creates a database-valid lowercase slug with a random suffix', () => {
    const slug = generateSiteSlug('My Cool Site!');
    expect(slug).toMatch(SITE_SLUG_PATTERN);
    expect(slug).toMatch(/^my-cool-site-[0-9a-f]{8}$/);
    expect(slug.length).toBeLessThanOrEqual(24);
  });

  it('handles unicode, punctuation, repeated separators and long names', () => {
    const long = generateSiteSlug('  Café   &  Sàns   --  ' + 'x'.repeat(60));
    expect(long).toMatch(SITE_SLUG_PATTERN);
    expect(long.length).toBeLessThanOrEqual(24);
    expect(long).not.toContain('--');

    const empty = generateSiteSlug('!!!');
    expect(empty).toMatch(SITE_SLUG_PATTERN);
    expect(empty.startsWith('site-')).toBe(true);
  });

  it('uses a fresh random suffix for repeated names', () => {
    expect(generateSiteSlug('Shop')).not.toBe(generateSiteSlug('Shop'));
  });
});

describe('createSubdomainSchema', () => {
  it('accepts and normalises a valid one-level label', () => {
    const result = createSubdomainSchema.safeParse({ label: '  MyShop  ' });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.label).toBe('myshop');
  });

  it('accepts single-character and 63-character labels', () => {
    expect(createSubdomainSchema.safeParse({ label: 'a' }).success).toBe(true);
    expect(createSubdomainSchema.safeParse({ label: 'a'.repeat(63) }).success).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['leading hyphen', '-shop'],
    ['trailing hyphen', 'shop-'],
    ['underscore', 'my_shop'],
    ['dot / nested', 'a.b'],
    ['double hyphen', 'my--shop'],
    ['too long', 'a'.repeat(64)],
    ['space', 'my shop'],
    ['punycode', 'xn--shop'],
  ])('rejects a label with %s', (_name, label) => {
    expect(createSubdomainSchema.safeParse({ label }).success).toBe(false);
  });

  it('rejects reserved infrastructure labels case-insensitively', () => {
    for (const label of RESERVED_SUBDOMAIN_LABELS) {
      expect(createSubdomainSchema.safeParse({ label }).success, label).toBe(false);
      expect(createSubdomainSchema.safeParse({ label: label.toUpperCase() }).success, label).toBe(
        false,
      );
    }
    expect(RESERVED_SUBDOMAIN_LABELS).toEqual(
      expect.arrayContaining(['api', 'app', 'www', 'admin', 'mail']),
    );
  });
});
