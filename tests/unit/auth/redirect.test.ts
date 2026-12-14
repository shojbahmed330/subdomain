import { describe, expect, it } from 'vitest';

import {
  readMessageFromState,
  readRedirectFromState,
  resolveSafeRedirect,
} from '@/features/auth/redirect';

describe('resolveSafeRedirect', () => {
  it('keeps an absolute in-app path', () => {
    expect(resolveSafeRedirect('/dashboard')).toBe('/dashboard');
    expect(resolveSafeRedirect('/dashboard?tab=1#top')).toBe('/dashboard?tab=1#top');
  });

  it('falls back for external, protocol-relative and malformed targets', () => {
    for (const candidate of [
      'https://evil.example/phish',
      '//evil.example',
      '/\\evil.example',
      'dashboard',
      '',
      null,
      undefined,
      42,
      { from: '/dashboard' },
    ]) {
      expect(resolveSafeRedirect(candidate)).toBe('/dashboard');
    }
  });

  it('uses a custom fallback when provided', () => {
    expect(resolveSafeRedirect('https://evil.example', '/login')).toBe('/login');
  });
});

describe('readRedirectFromState', () => {
  it('reads the preserved path from location state', () => {
    expect(readRedirectFromState({ from: '/dashboard' })).toBe('/dashboard');
  });

  it('defaults to the dashboard for missing or unsafe state', () => {
    expect(readRedirectFromState(null)).toBe('/dashboard');
    expect(readRedirectFromState({ from: 'https://evil.example' })).toBe('/dashboard');
  });
});

describe('readMessageFromState', () => {
  it('returns a non-empty message string only', () => {
    expect(readMessageFromState({ message: 'Updated.' })).toBe('Updated.');
    expect(readMessageFromState({ message: '' })).toBeNull();
    expect(readMessageFromState({ message: 123 })).toBeNull();
    expect(readMessageFromState(undefined)).toBeNull();
  });
});
