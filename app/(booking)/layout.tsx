import type { Metadata, Viewport } from 'next';
import '@/styles/booking/index.css';
import '@/styles/auth/index.css';
import AssetRecovery from '@/components/AssetRecovery';

export const metadata: Metadata = {
  title: 'Book a bus ticket · Bus Radio',
  description: 'Book a seat on the Bus Radio buses.',
  referrer: 'strict-origin-when-cross-origin',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#b8262a',
};

// The radio's own face, Latin only: the booking pages are in English
const FONTS = 'https://fonts.googleapis.com/css2?family=Anek+Latin:wdth,wght@75..100,400..800&display=swap';

/** Root layout for the booking section (/book, /login, /signup, /account). Its own styles only. */
export default function BookingLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <AssetRecovery />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- one family, loaded for every booking page */}
        <link rel="stylesheet" href={FONTS} />
      </head>
      <body>{children}</body>
    </html>
  );
}
