import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderAtPath } from './test-utils';

describe('routing', () => {
  it('renders the landing page at /', async () => {
    renderAtPath('/');

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /give every customer site its own subdomain/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the dashboard' })).toBeInTheDocument();
  });

  it('renders the dashboard layout at /dashboard', async () => {
    renderAtPath('/dashboard');

    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();

    const sidebar = screen.getByRole('complementary', { name: 'Dashboard sidebar' });
    const nav = within(sidebar).getByRole('navigation', { name: 'Dashboard sections' });
    expect(within(nav).getByRole('link', { name: 'Overview' })).toBeInTheDocument();
  });

  it('marks unbuilt dashboard sections as unavailable instead of linking them', async () => {
    renderAtPath('/dashboard');
    await screen.findByRole('heading', { level: 1, name: 'Overview' });

    const sidebar = screen.getByRole('complementary', { name: 'Dashboard sidebar' });

    for (const label of ['Sites', 'Domains', 'Deploys', 'Billing']) {
      expect(within(sidebar).queryByRole('link', { name: label })).toBeNull();
    }
    expect(within(sidebar).getAllByText('Coming soon')).toHaveLength(4);
    expect(
      within(sidebar).getAllByText('Sites')[0]?.closest('[aria-disabled="true"]'),
    ).not.toBeNull();
  });

  it('renders the 404 page for an unknown route', async () => {
    renderAtPath('/this-route-does-not-exist');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the home page' })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
