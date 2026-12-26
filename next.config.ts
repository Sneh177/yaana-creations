import type { NextConfig } from 'next';

const isProd = process.env.NODE_ENV === 'production';

// SEC-01/08/10: security headers on every response. Dev needs 'unsafe-eval' for React refresh.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
  ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST_DIR || '.next', // the browser tests run next to the normal dev server
  devIndicators: false, // its badge covers the person's name in the menu
  reactStrictMode: true,
  serverExternalPackages: ['pg', '@aws-amplifygen3/db-js', '@react-pdf/renderer', '@whiskeysockets/baileys'],
  // The PDF reads its fonts from disk; a traced deployment would leave them out.
  outputFileTracingIncludes: Object.fromEntries(['/api/invoices/*/pdf', '/share/*/pdf'].map((r) => [r, ['ibm-plex-sans', 'noto-sans-gujarati', 'noto-sans-devanagari'].map((f) => `./node_modules/@fontsource/${f}/files/*.woff`)])),
  agentRules: false, // don't write AGENTS.md into the repo on `next dev`
  experimental: { agentUpgrade: false },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
