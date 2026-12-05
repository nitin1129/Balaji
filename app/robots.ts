import type { MetadataRoute } from 'next';
import { siteUrls } from '@/lib/site-meta';

// read per request: the addresses come from APP_URL / RADIO_URL on the server, not the build
export const dynamic = 'force-dynamic';

/** Search engines may read the radio and the booking pages; never sign-in, accounts, staff or tickets. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin', '/team', '/conductor', '/agent', '/account', '/login', '/signup', '/api/', '/t/', '/p/', '/files/', '/search'],
      },
    ],
    sitemap: `${siteUrls().app}/sitemap.xml`,
  };
}
