import type { Metadata, Viewport } from 'next';
import '@/styles/auth/index.css';
import '@/styles/staff/tokens.css';
import '@/styles/staff/base.css';
import '@/styles/staff/components.css';
import '@/styles/staff/shell.css';
import '@/styles/staff/overview.css';
import '@/styles/staff/forms.css';
import '@/styles/staff/staff.css';
import '@/styles/staff/crew.css';
import '@/styles/staff/routes.css';
import '@/styles/staff/seatmap.css';
import '@/styles/staff/buses.css';
import '@/styles/staff/fares.css';
import '@/styles/staff/schedules.css';
import '@/styles/staff/plan.css';
import '@/styles/staff/guided.css';
import '@/styles/staff/profile.css';
import '@/styles/staff/desk.css';
import '@/styles/staff/bookings.css';
import '@/styles/staff/settings.css';
import '@/styles/staff/requests.css';
import '@/styles/staff/passengers.css';
import '@/styles/staff/queue.css';
import AssetRecovery from '@/components/AssetRecovery';

export const metadata: Metadata = {
  title: 'Staff · Bus Radio',
  referrer: 'strict-origin-when-cross-origin',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

const FONTS = 'https://fonts.googleapis.com/css2?family=Anek+Devanagari:wdth,wght@75..100,700..800&family=Anek+Latin:wdth,wght@75..100,400..800&display=swap';

/** Root layout for the staff areas (/admin, /team, /conductor, /agent). Its own styles only. */
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <AssetRecovery />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- one family, loaded for every staff page */}
        <link rel="stylesheet" href={FONTS} />
      </head>
      <body>{children}</body>
    </html>
  );
}
