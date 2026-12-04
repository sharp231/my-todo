const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];

function getClerkFrontendApiSource() {
  const encodedHost = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
    ?.match(/^pk_(?:test|live)_([A-Za-z0-9+/]+={0,2})$/)?.[1];
  if (!encodedHost) return '';

  // Clerkの公開キーに含まれるFrontend APIホストだけをCSPに許可する。
  const host = Buffer.from(encodedHost, 'base64').toString('utf8')
    .match(/^([a-z0-9-]+(?:\.[a-z0-9-]+)+)\$$/i)?.[1];

  return host ? ` https://${host}` : '';
}

function getPreviewCsp() {
  const clerkFrontendApi = getClerkFrontendApiSource();
  const clerkProtection = 'https://*.protect.clerk.com';
  const challenge = 'https://challenges.cloudflare.com';

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    // Pages Routerのインラインスクリプトを許可した状態から観測を始める。
    `script-src 'self' 'unsafe-inline'${clerkFrontendApi} ${challenge} ${clerkProtection}`,
    `connect-src 'self'${clerkFrontendApi} ${clerkProtection}:* https://clerk-telemetry.com https://*.clerk-telemetry.com`,
    "img-src 'self' data: https://img.clerk.com",
    "style-src 'self' 'unsafe-inline'",
    `frame-src 'self' ${challenge} ${clerkProtection}`,
    "worker-src 'self' blob:",
  ].join('; ');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: process.env.VERCEL ? undefined : "standalone",
  reactStrictMode: true,
  async headers() {
    return [{
      source: '/:path*',
      headers: process.env.VERCEL_ENV === 'preview'
        ? [...securityHeaders, {
          key: 'Content-Security-Policy-Report-Only',
          value: getPreviewCsp(),
        }]
        : securityHeaders,
    }];
  },
  experimental: {
    // runtime: 'nodejs',
    // serverComponents: true,
  },
};

export default nextConfig;
