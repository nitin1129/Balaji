'use client';

import { useEffect } from 'react';
import LostPage from '@/components/booking/LostPage';
import { InfoIcon } from '@/components/booking/icons';

/**
 * Something failed while a booking page was made. The details stay in the server log (the digest
 * ties the two together); the customer gets Try again and the ways back. Who is signed in is not
 * known here, so the header shows no account links.
 */
export default function BookingError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <>
      <title>Something went wrong · Bus Radio</title>
      <meta name="robots" content="noindex" />
      <LostPage
        me={undefined}
        icon={<InfoIcon />}
        title="This page did not load"
        text="Something went wrong on our side. Try again, or go back to your enquiries or a new search."
      >
        <button className="bk-btn" type="button" onClick={() => retry()}>
          Try again
        </button>
        <a className="bk-btn bk-btn--line" href="/account/enquiries">
          Enquiries
        </a>
        <a className="bk-btn bk-btn--line" href="/book">
          Search for a bus
        </a>
      </LostPage>
    </>
  );
}
