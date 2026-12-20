import type { MetadataRoute } from 'next';
import { site } from './metadata';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/guide/', '/privacy/', '/terms/'].map(path => ({ url: site + path }));
}
