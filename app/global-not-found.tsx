import type { Metadata, Viewport } from 'next';
import '@/styles/not-found.css';

// The app has three root layouts (radio, booking, staff), so an address that matches none of them
// is answered here, outside all three. Plain on purpose: it loads none of their styles.
export const metadata: Metadata = {
  title: 'Page not found · Bus Radio',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body>
        <main className="nf">
          <p className="nf__code">404</p>
          <h1>This page is not on the route</h1>
          <p>The address may be wrong, or the page has moved.</p>
          <p className="nf__links">
            <a href="/radio">Back to the radio</a>
            <a href="/book">Book a ticket</a>
          </p>
        </main>
      </body>
    </html>
  );
}
