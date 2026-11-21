import type { Metadata, Viewport } from 'next';
import '@/styles/staff/index.css';
import '@/styles/auth/index.css';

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

const FONTS = 'https://fonts.googleapis.com/css2?family=Anek+Latin:wdth,wght@75..100,400..800&display=swap';

/** Root layout for the staff areas (/admin, /team, /conductor, /agent). Its own styles only. */
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- one family, loaded for every staff page */}
        <link rel="stylesheet" href={FONTS} />
      </head>
      <body>{children}</body>
    </html>
  );
}
