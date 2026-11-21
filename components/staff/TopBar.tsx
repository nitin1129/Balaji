'use client';

import { forwardRef } from 'react';
import { CalendarIcon, MenuIcon, RadioIcon } from '@/components/icons';
import { currentNav, type StaffSection } from './nav';

type Props = {
  section: StaffSection;
  pathname: string;
  /** Today in India, e.g. "Sat, 21 Nov". */
  today: string;
  drawerOpen: boolean;
  onMenu: () => void;
};

/**
 * The bar above every staff page: the menu button (drawer screens only), where you are
 * ("Operations / Overview"), today's date in India time and a quiet way back to the radio.
 */
const TopBar = forwardRef<HTMLButtonElement, Props>(function TopBar({ section, pathname, today, drawerOpen, onMenu }, menuRef) {
  const current = currentNav(section, pathname);

  return (
    <div className="st-top">
      <button
        ref={menuRef}
        className="st-iconbtn st-top__menu"
        type="button"
        onClick={onMenu}
        aria-controls="st-sidebar"
        aria-expanded={drawerOpen}
      >
        <MenuIcon />
        <span className="sr-only">Open menu</span>
      </button>

      <nav className="st-crumbs" aria-label="Breadcrumb">
        {current ? (
          <ol>
            <li className="st-crumbs__group">{current.group.label}</li>
            <li aria-current="page">{current.item.label}</li>
          </ol>
        ) : null}
      </nav>

      <div className="st-top__end">
        <span className="st-top__date">
          <CalendarIcon />
          <time suppressHydrationWarning>{today}</time>
        </span>
        {/* a full page load: the radio has its own root layout and engines */}
        <a className="st-btn st-btn--ghost st-btn--sm st-top__radio" href="/">
          <RadioIcon />
          <span className="st-top__radio-label">View the radio</span>
        </a>
      </div>
    </div>
  );
});

export default TopBar;
