import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import BookingHeader from '@/components/booking/BookingHeader';
import PayPage from '@/components/booking/PayPage';
import { getPayRequest } from '@/lib/server/pay';
import { getPublicSettings } from '@/lib/server/settings';
import '@/styles/booking/pay.css';

/* The short pay link /p/<code>: no sign-in, the code is the key. Amount, UPI ID and note come from the
   server's pay request, never the address. Kept out of search engines; the address is never sent on
   to another site. An unknown code is a 404. */

export const metadata: Metadata = {
  title: 'Pay for your bus ticket · Bus Radio',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
};

export default async function PayLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [view, settings] = await Promise.all([getPayRequest(code.toUpperCase()), getPublicSettings()]);
  if (!view) notFound();
  return (
    <div className="bk bk-night bk-paypage">
      <BookingHeader me={null} account={false} here={`/p/${view.code}`} back={{ href: '/book', label: 'Book a bus' }} />
      <main className="bk-paypage__main">
        <PayPage view={{ ...view, expiresAt: view.expiresAt.toISOString() }} business={settings.businessName} />
      </main>
    </div>
  );
}
