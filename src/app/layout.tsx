import type { Metadata, Viewport } from 'next';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import './globals.css';
import { ToastProvider } from '@/components/ui/overlays';

export const metadata: Metadata = {
  title: { default: 'Yaana Creations', template: '%s · Yaana Creations' },
  description: 'Billing and stock for your shop',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#493322', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><ToastProvider>{children}</ToastProvider></body>
    </html>
  );
}
