'use client';

import { useState } from 'react';
import { EnquiryIcon, InfoIcon } from './icons';

const NOTE = {
  customer: 'Enquiries open with search, coming next. You will send one from the bus you pick.',
  staff: 'Enquiries are sent by travellers from customer accounts, not from staff accounts.',
} as const;

/**
 * The "Send an enquiry" button. Signed out, it is a link to sign in, coming back to /book.
 * Signed in, enquiries are not open yet, so it shows a short note in place.
 */
export default function EnquiryCall({ who }: { who: 'guest' | 'customer' | 'staff' }) {
  const [open, setOpen] = useState(false);

  if (who === 'guest') {
    return (
      <a className="bk-cta" href="/login?next=%2Fbook">
        <EnquiryIcon />
        Send an enquiry
      </a>
    );
  }

  return (
    <div className="bk-cta-wrap">
      <button
        className="bk-cta"
        type="button"
        aria-expanded={open}
        aria-controls="bk-enquiry-note"
        onClick={() => setOpen((o) => !o)}
      >
        <EnquiryIcon />
        Send an enquiry
      </button>
      <p className="bk-cta-note" id="bk-enquiry-note" hidden={!open}>
        <InfoIcon />
        {NOTE[who]}
      </p>
    </div>
  );
}
