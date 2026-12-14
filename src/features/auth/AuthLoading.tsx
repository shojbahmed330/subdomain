/**
 * Minimal full-page loading state shown while the initial session is resolved.
 * Prevents a flash of the login page for already-authenticated visitors.
 */
export function AuthLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-3 px-4"
    >
      <span
        aria-hidden="true"
        className="size-8 animate-pulse rounded-full border border-line bg-raised"
      />
      <p className="text-sm text-muted">Checking your session…</p>
    </div>
  );
}
