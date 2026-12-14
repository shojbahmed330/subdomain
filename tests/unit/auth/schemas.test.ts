import { describe, expect, it } from 'vitest';

import {
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  updatePasswordSchema,
} from '@/features/auth/schemas';

describe('signInSchema', () => {
  it('accepts a valid email and password', () => {
    const result = signInSchema.safeParse({ email: 'ada@example.test', password: 'secret' });
    expect(result.success).toBe(true);
  });

  it('trims the email address', () => {
    const result = signInSchema.safeParse({ email: '  ada@example.test ', password: 'secret' });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.email).toBe('ada@example.test');
  });

  it('rejects an invalid email', () => {
    const result = signInSchema.safeParse({ email: 'not-an-email', password: 'secret' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe('Enter a valid email address.');
  });

  it('requires a non-empty password', () => {
    const result = signInSchema.safeParse({ email: 'ada@example.test', password: '' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe('Enter your password.');
  });
});

describe('signUpSchema', () => {
  const valid = {
    email: 'ada@example.test',
    password: 'password123',
    confirmPassword: 'password123',
  };

  it('accepts matching passwords of at least 8 characters', () => {
    expect(signUpSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects an invalid email', () => {
    const result = signUpSchema.safeParse({ ...valid, email: 'nope' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe('Enter a valid email address.');
  });

  it('rejects a short password', () => {
    const result = signUpSchema.safeParse({
      ...valid,
      password: 'short',
      confirmPassword: 'short',
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe('Password must be at least 8 characters.');
  });

  it('rejects mismatched passwords on the confirm field', () => {
    const result = signUpSchema.safeParse({ ...valid, confirmPassword: 'different123' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]).toMatchObject({
      path: ['confirmPassword'],
      message: 'Passwords do not match.',
    });
  });
});

describe('resetPasswordSchema', () => {
  it('accepts a valid email', () => {
    expect(resetPasswordSchema.safeParse({ email: 'ada@example.test' }).success).toBe(true);
  });

  it('rejects an invalid email', () => {
    const result = resetPasswordSchema.safeParse({ email: 'ada' });
    expect(result.success).toBe(false);
  });
});

describe('updatePasswordSchema', () => {
  it('accepts matching passwords of at least 8 characters', () => {
    expect(
      updatePasswordSchema.safeParse({ password: 'newpassword1', confirmPassword: 'newpassword1' })
        .success,
    ).toBe(true);
  });

  it('rejects a short password', () => {
    const result = updatePasswordSchema.safeParse({ password: 'short', confirmPassword: 'short' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe('Password must be at least 8 characters.');
  });

  it('rejects mismatched passwords', () => {
    const result = updatePasswordSchema.safeParse({
      password: 'newpassword1',
      confirmPassword: 'newpassword2',
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe('Passwords do not match.');
  });
});
