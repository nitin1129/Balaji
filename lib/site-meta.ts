import type { Metadata } from 'next';
import type { PublicSettings } from '@/lib/domain/settings';

/*
 * What the site tells the outside world: the contact lines (from Admin → Settings → Business
 * details, never placeholders), the share preview (WhatsApp, Facebook, X), and the business card
 * search engines read (schema.org JSON-LD). Empty settings are left out, never faked.
 */

const trim = (u: string | undefined) => (u ? u.replace(/\/+$/, '') : '');

/** The booking site and the radio's address (the same one unless RADIO_URL splits them). */
export function siteUrls(): { app: string; radio: string } {
  const app = trim(process.env.APP_URL) || 'http://localhost:3000';
  return { app, radio: trim(process.env.RADIO_URL) || app };
}

export type Contact = { email: string | null; phone: string | null; tel: string | null; whatsapp: string | null };

/** The support lines as links want them. A 10-digit number is an Indian mobile (+91). */
export function contactFrom(s: Pick<PublicSettings, 'supportPhone' | 'supportEmail'> | null): Contact {
  const p = s?.supportPhone ?? null;
  const indian = p !== null && /^\d{10}$/.test(p);
  return {
    email: s?.supportEmail ?? null,
    phone: p === null ? null : indian ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : p,
    tel: p === null ? null : indian ? `+91${p}` : p,
    whatsapp: p === null ? null : indian ? `91${p}` : p.replace(/^\+/, ''),
  };
}

export const SHARE_IMAGE = { path: '/og.png', width: 1200, height: 630, alt: 'The Shri Jai Balaji bus on the road, with Bus Radio playing' };

/** Open Graph and X card fields for a page, with the share picture as an absolute address. */
export function shareMetadata(opts: { title: string; description: string; url: string; siteName?: string }): Pick<Metadata, 'openGraph' | 'twitter' | 'alternates'> {
  const image = { url: `${siteUrls().app}${SHARE_IMAGE.path}`, width: SHARE_IMAGE.width, height: SHARE_IMAGE.height, alt: SHARE_IMAGE.alt };
  return {
    alternates: { canonical: opts.url },
    openGraph: {
      type: 'website',
      url: opts.url,
      title: opts.title,
      description: opts.description,
      siteName: opts.siteName ?? 'Bus Radio',
      locale: 'en_IN',
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: opts.title, description: opts.description, images: [image.url] },
  };
}

/** The business as search engines read it: name, address, contact lines, and where to book. */
export function organizationJsonLd(s: PublicSettings | null): string {
  const { app, radio } = siteUrls();
  const c = contactFrom(s);
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: s?.businessName || 'Bus Radio',
    url: app,
    logo: `${app}/icon.svg`,
    image: `${app}${SHARE_IMAGE.path}`,
    description: 'Bus tickets on our own buses, booked from your phone, with old songs on the radio.',
  };
  if (s?.officeAddress) data.address = s.officeAddress;
  if (c.tel) data.telephone = c.tel;
  if (c.email) data.email = c.email;
  if (c.tel || c.email) {
    data.contactPoint = [{ '@type': 'ContactPoint', contactType: 'customer service', areaServed: 'IN', availableLanguage: ['en', 'ta', 'hi'], ...(c.tel ? { telephone: c.tel } : {}), ...(c.email ? { email: c.email } : {}) }];
  }
  if (radio !== app) data.sameAs = [radio];
  // inside <script>: no "</" may close it early
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
