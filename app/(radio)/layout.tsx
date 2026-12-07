import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import '@/styles/index.css';
import AssetRecovery from '@/components/AssetRecovery';

export const metadata: Metadata = {
  title: 'Bus Radio',
  description: 'Old songs on the road, all day. Free, no sign-up.',
  referrer: 'strict-origin-when-cross-origin',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#b8262a',
};

const FONTS =
  'https://fonts.googleapis.com/css2?family=Anek+Devanagari:wdth,wght@75..100,500..800&family=Anek+Kannada:wdth,wght@75..100,500..800&family=Anek+Latin:wdth,wght@75..100,400..800&family=Anek+Malayalam:wdth,wght@75..100,500..800&family=Anek+Tamil:wdth,wght@75..100,500..800&family=Anek+Telugu:wdth,wght@75..100,500..800&display=swap';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="hi" data-lang="hi" data-time="day" suppressHydrationWarning>
      <head>
        <AssetRecovery />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- one family in six scripts, loaded for every page */}
        <link rel="stylesheet" href={FONTS} />
        {/* YouTube refuses many music videos on the bare address 127.0.0.1 but plays them on localhost */}
        <Script id="localhost" strategy="beforeInteractive">
          {`if (location.hostname === '127.0.0.1') location.replace(location.href.replace('//127.0.0.1', '//localhost'));`}
        </Script>
      </head>
      <body>{children}</body>
    </html>
  );
}
