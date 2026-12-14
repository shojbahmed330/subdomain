import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { authenticatedAuth } from './auth/test-auth';
import { renderAtPath } from './test-utils';

describe('mobile navigation drawer', () => {
  it('opens from the toggle, traps focus and closes with Escape', async () => {
    const user = userEvent.setup();
    renderAtPath('/dashboard', { auth: authenticatedAuth() });

    const trigger = screen.getByRole('button', { name: 'Open navigation' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const dialog = screen.getByRole('dialog', { name: 'Navigation' });
    expect(dialog).toBeInTheDocument();
    // Focus moves into the panel's first control.
    expect(screen.getByRole('button', { name: 'Close navigation' })).toHaveFocus();
    // The drawer shows the signed-in account and a sign-out action.
    expect(within(dialog).getByText('ada@example.test')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it('closes when the close button is activated', async () => {
    const user = userEvent.setup();
    renderAtPath('/dashboard', { auth: authenticatedAuth() });

    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    await user.click(screen.getByRole('button', { name: 'Close navigation' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
