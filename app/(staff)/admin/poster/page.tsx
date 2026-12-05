import type { Metadata } from 'next';
import PrintButton from '@/components/staff/PrintButton';
import { requireRole } from '@/lib/server/guard';
import { qrSvg } from '@/lib/server/qr';
import { getPublicSettings } from '@/lib/server/settings';
import { contactFrom, siteUrls } from '@/lib/site-meta';
import '@/styles/staff/poster.css';

export const metadata: Metadata = { title: 'Bus poster · Bus Radio admin', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** One A4 sheet for inside the buses and at the stops: a QR code that opens booking, the address
 *  written out, and the support phone from Settings. Print it from the browser. */
export default async function PosterPage() {
  await requireRole('admin');
  const settings = await getPublicSettings().catch(() => null);
  const { app, radio } = siteUrls();
  const bookUrl = radio !== app ? `${app}/` : `${app}/book`;
  const shown = bookUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const phone = contactFrom(settings).phone;

  return (
    <div className="pst">
      <div className="pst__bar">
        <p>
          Print this on A4 for the buses and stops. Scanning the code opens the booking page.
          {phone ? null : ' Add the support phone in Settings → Business details to print it here.'}
        </p>
        <PrintButton />
      </div>
      <article className="pst__sheet">
        <p className="pst__brand">{settings?.businessName || 'Bus Radio'}</p>
        <h1 className="pst__title">Book your next trip on your phone</h1>
        <div className="pst__qr" role="img" aria-label={`QR code for ${shown}`} dangerouslySetInnerHTML={{ __html: qrSvg(bookUrl, { margin: 2, title: `Book at ${shown}` }) }} />
        <p className="pst__url">{shown}</p>
        <p className="pst__steps">Scan with your phone camera · Pick your bus and seats · Pay by UPI · Ticket on your phone</p>
        {phone ? <p className="pst__phone">Help: {phone}</p> : null}
      </article>
    </div>
  );
}
