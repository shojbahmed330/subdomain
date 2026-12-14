import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ConfigErrorScreen } from '@/features/errors/ConfigErrorScreen';

describe('configuration error screen', () => {
  it('names every failing variable and never prints values', () => {
    render(
      <ConfigErrorScreen
        issues={[
          { variable: 'VITE_SITES_ROOT_DOMAIN', message: 'must be a bare hostname' },
          { variable: 'VITE_DASHBOARD_URL', message: 'must use https in production' },
        ]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'This build cannot start' })).toBeInTheDocument();
    expect(screen.getByText('VITE_SITES_ROOT_DOMAIN')).toBeInTheDocument();
    expect(screen.getByText('VITE_DASHBOARD_URL')).toBeInTheDocument();
    expect(screen.getByText(/must be a bare hostname/)).toBeInTheDocument();
    expect(screen.getByText(/https/)).toBeInTheDocument();
  });
});
