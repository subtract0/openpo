import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/de', '/check', '/docs', '/billing', '/privacy', '/impressum'],
        disallow: ['/o/', '/api/', '/dashboard'],
      },
    ],
    sitemap: 'https://openpo.dev/sitemap.xml',
  };
}
