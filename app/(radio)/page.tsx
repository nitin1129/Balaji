import type { Metadata } from 'next';
import BusRadio from '@/components/BusRadio';
import { getPublicSettings } from '@/lib/server/settings';
import { contactFrom, organizationJsonLd, shareMetadata, siteUrls } from '@/lib/site-meta';

// built per visit: the contact lines (Admin -> Settings) and the addresses (APP_URL) are the live ones
export const dynamic = 'force-dynamic';

const TITLE = 'Bus Radio: old songs on the road, and tickets on our buses';
const DESCRIPTION = 'Old songs on the radio all day, free. Book a seat on our buses from your phone.';

export function generateMetadata(): Metadata {
  return { title: 'Bus Radio', description: DESCRIPTION, ...shareMetadata({ title: TITLE, description: DESCRIPTION, url: `${siteUrls().radio}/` }) };
}

export default async function Home() {
  // a database outage (or a build with no database) leaves the contact lines out, never the page
  const settings = await getPublicSettings().catch(() => null);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: organizationJsonLd(settings) }} />
      {/* with the radio on its own address, the count is kept by the booking site's server */}
      <BusRadio support={contactFrom(settings)} apiBase={siteUrls().radio !== siteUrls().app ? siteUrls().app : ''} />
    </>
  );
}
