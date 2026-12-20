import type { MetadataRoute } from 'next';
import { site } from './metadata';

export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  // Allow crawlers to see the preview's noindex directive.
  return { rules: { userAgent: '*', allow: '/' }, sitemap: site + '/sitemap.xml' };
}
