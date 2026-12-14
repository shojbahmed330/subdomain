import { Outlet } from 'react-router';

/**
 * Shared chrome for every route: the skip link lets keyboard users bypass the
 * header. Each page owns its own <header>/<main> landmarks.
 */
export function RootLayout() {
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <Outlet />
    </>
  );
}
