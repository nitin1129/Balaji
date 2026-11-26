'use client';

import { useEffect } from 'react';

/* The ticket machine: a dark slot the ticket hangs from. Freshly issued (the desk opens the ticket
   with ?new=1), the ticket feeds out of the slot once, 600 ms, easing to a stop like paper leaving a
   printer; with reduced motion it is simply there. The animation is CSS, so it starts with the first
   paint; this component then takes ?new=1 out of the address, so a reload, a bookmark or a copied
   link never plays it again. */

export default function TicketPrint({ fresh, children }: { fresh: boolean; children: React.ReactNode }) {
  useEffect(() => {
    if (!fresh) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('new');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // an address we cannot rewrite: the ticket is still right, it just plays again on reload
    }
  }, [fresh]);

  return (
    <div className="bk-tp__machine" data-fresh={fresh || undefined}>
      <span className="bk-tp__slot" aria-hidden="true" />
      <div className="bk-tp__feed">{children}</div>
    </div>
  );
}
