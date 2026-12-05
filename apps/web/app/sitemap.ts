import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/de', '/check', '/generate', '/trust', '/verify', '/docs', '/developers', '/billing', '/privacy', '/terms', '/dpa', '/impressum']
    .map((path) => ({ url: `https://openpo.dev${path}` }));
}
