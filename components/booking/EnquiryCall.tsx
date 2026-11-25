'use client';

import { EnquiryIcon } from './icons';

/** The id of the search card's slot on /book: where "Send an enquiry" takes people. */
export const FIND_ID = 'bk-find';

/**
 * The "Send an enquiry" button on /book, for everyone: an enquiry is sent from a bus's seat map, so
 * it takes people up to the search card and puts them in From. Without JavaScript it is a plain
 * jump to the card.
 */
export default function EnquiryCall() {
  function toSearch(e: React.MouseEvent<HTMLAnchorElement>) {
    const slot = document.getElementById(FIND_ID);
    const from = slot?.querySelector<HTMLInputElement>('input[name="from"]');
    if (!slot || !from) return;
    e.preventDefault();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    slot.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
    from.focus({ preventScroll: true });
  }

  return (
    <a className="bk-cta" href={`#${FIND_ID}`} onClick={toSearch}>
      <EnquiryIcon />
      Send an enquiry
    </a>
  );
}
