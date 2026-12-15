import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { authenticatedAuth } from './auth/test-auth';
import { renderAtPath } from './test-utils';

describe('routing', () => {
  it('renders the landing page at / with sign-in and sign-up links', async () => {
    renderAtPath('/');

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /give every customer site its own subdomain/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Sign in' })[0]).toHaveAttribute('href', '/login');
    expect(screen.getAllByRole('link', { name: 'Get started' })[0]).toHaveAttribute(
      'href',
      '/signup',
    );
  });

  it('renders the dashboard layout at /dashboard for an authenticated user', async () => {
    renderAtPath('/dashboard', { auth: authenticatedAuth() });

    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();

    const sidebar = screen.getByRole('complementary', { name: 'Dashboard sidebar' });
    const nav = within(sidebar).getByRole('navigation', { name: 'Dashboard sections' });
    expect(within(nav).getByRole('link', { name: 'Overview' })).toBeInTheDocument();
    expect(within(sidebar).getByText('ada@example.test')).toBeInTheDocument();
    expect(within(sidebar).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('redirects unauthenticated visitors from /dashboard to /login', async () => {
    renderAtPath('/dashboard', {
      auth: { user: null, session: null },
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Overview' })).toBeNull();
  });

  it('links built sections and marks unbuilt dashboard sections as unavailable', async () => {
    renderAtPath('/dashboard', { auth: authenticatedAuth() });
    await screen.findByRole('heading', { level: 1, name: 'Overview' });

    const sidebar = screen.getByRole('complementary', { name: 'Dashboard sidebar' });

    expect(within(sidebar).getByRole('link', { name: 'Sites' })).toHaveAttribute(
      'href',
      '/dashboard/sites',
    );
    for (const label of ['Domains', 'Deploys', 'Billing']) {
      expect(within(sidebar).queryByRole('link', { name: label })).toBeNull();
    }
    expect(within(sidebar).getAllByText('Coming soon')).toHaveLength(3);
    expect(
      within(sidebar).getAllByText('Domains')[0]?.closest('[aria-disabled="true"]'),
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

  it('renders the login page at /login for an anonymous visitor', async () => {
    renderAtPath('/login', { auth: { user: null, session: null } });

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });
});
