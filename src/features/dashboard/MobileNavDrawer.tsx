import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { DashboardAccount } from '@/features/dashboard/DashboardAccount';
import { DashboardNav } from '@/features/dashboard/DashboardNav';
import { ActiveOrganizationSummary } from '@/features/organizations/ActiveOrganizationSummary';
import { OrganizationSwitcher } from '@/features/organizations/OrganizationSwitcher';

export interface MobileNavDrawerProps {
  readonly id: string;
  readonly onClose: () => void;
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Off-canvas navigation for small screens.
 * - Escape closes it, Tab is trapped inside the panel, and the opener regains
 *   focus because the parent restores it in its close handler.
 * - The backdrop is a redundant pointer affordance, hidden from assistive tech.
 */
export function MobileNavDrawer({ id, onClose }: MobileNavDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (panel === null) return;

    const focusable = (): HTMLElement[] =>
      Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.tabIndex >= 0,
      );

    focusable()[0]?.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab') return;

      const elements = focusable();
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (first === undefined || last === undefined) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/60" />

      <div
        ref={panelRef}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="glass-panel absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col gap-6 overflow-y-auto border-r p-4"
      >
        <div className="flex items-center justify-between gap-3">
          <p
            id={`${id}-title`}
            className="text-xs font-semibold uppercase tracking-[0.18em] text-muted"
          >
            Navigation
          </p>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close navigation">
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>

        <OrganizationSwitcher />

        <ActiveOrganizationSummary className="rounded-xl border border-line bg-raised/40 p-3" />

        <DashboardNav onNavigate={onClose} />

        <div className="mt-auto">
          <DashboardAccount onSignedOut={onClose} />
        </div>
      </div>
    </div>
  );
}
