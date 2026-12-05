import type { MetadataRoute } from 'next';
import { siteUrls } from '@/lib/site-meta';

export const dynamic = 'force-dynamic';

/** The pages worth finding: the radio, its About page, and where booking starts. */
export default function sitemap(): MetadataRoute.Sitemap {
  const { app, radio } = siteUrls();
  const split = radio !== app;
  return [
    { url: `${radio}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${radio}/about`, changeFrequency: 'monthly', priority: 0.6 },
    // with the radio on its own address, the booking home is the main address itself
    { url: split ? `${app}/` : `${app}/book`, changeFrequency: 'daily', priority: 0.9 },
  ];
}
