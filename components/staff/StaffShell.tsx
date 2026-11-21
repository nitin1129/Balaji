'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SessionUser } from '@/lib/roles';
import { formatIstDate } from '@/lib/format';
import Sidebar from './Sidebar';
import Toaster from './Toast';
import TopBar from './TopBar';
import type { StaffSection } from './nav';

/** Below this width the sidebar is an off-canvas drawer. Matches `--st-drawer-below` in shell.css. */
const DRAWER_QUERY = '(max-width: 1023.98px)';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The frame of every staff page: the sidebar, the top bar, the page, and the toasts.
 * At 1024 px and up the sidebar is fixed on the left. Below that it is a drawer opened from the
 * top bar's menu button: a modal dialog that keeps focus inside, closes on Escape, on the
 * backdrop, on the close button and on navigating, and hands focus back to the menu button.
 */
export default function StaffShell({ user, section, children }: { user: SessionUser; section: StaffSection; children: React.ReactNode }) {
  const pathname = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const sideRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => menuRef.current?.focus());
  }, []);

  // drawer or fixed sidebar, following the window width
  useEffect(() => {
    const mq = window.matchMedia(DRAWER_QUERY);
    const sync = () => {
      setDrawer(mq.matches);
      if (!mq.matches) setOpen(false);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // a link in the drawer was followed: close it, and let focus land on the new page
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // while the drawer is open: focus inside it, Tab cycles within, Escape closes, the page stays still
  useEffect(() => {
    if (!open || !drawer) return;
    const side = sideRef.current;
    const first = side?.querySelector<HTMLElement>('[data-autofocus]') ?? side?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab' || !side) return;
      const items = [...side.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const head = items[0];
      const tail = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === head || !side.contains(active))) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && (active === tail || !side.contains(active))) {
        event.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      root.style.overflow = before;
    };
  }, [open, drawer, close]);

  const modal = drawer && open;

  return (
    <div className="st-app">
      <a className="st-skip" href="#st-main">
        Skip to content
      </a>
      <Sidebar ref={sideRef} user={user} section={section} pathname={pathname} drawer={drawer} open={open} onClose={() => close()} />
      <div className="st-scrim" data-open={modal || undefined} onClick={() => close()} aria-hidden="true" />
      <div className="st-body" inert={modal || undefined}>
        <TopBar ref={menuRef} section={section} pathname={pathname} today={formatIstDate(new Date())} drawerOpen={modal} onMenu={() => setOpen(true)} />
        <main className="st-main" id="st-main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <Toaster />
    </div>
  );
}
