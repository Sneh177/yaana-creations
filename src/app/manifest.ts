import type { MetadataRoute } from 'next';

// Installable web app (no offline mode in the MVP).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Yaana Creations',
    short_name: 'Yaana',
    description: 'Billing and stock for your shop',
    start_url: '/pos',
    display: 'standalone',
    background_color: '#FAF9F6',
    theme_color: '#493322',
    icons: [
      { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
