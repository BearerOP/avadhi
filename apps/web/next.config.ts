import type { NextConfig } from "next";

// Where the API runs, for example https://avadhi-api.onrender.com. When set,
// the site passes /api/v1/* on to it, so the browser only ever talks to this
// site and the sign-in cookie goes along without being shared across domains.
const apiProxyTarget = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'appx-wsb-gcp.akamai.net.in',
      },
    ],
  },
  output: 'standalone',
  async rewrites() {
    if (!apiProxyTarget) return [];
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiProxyTarget}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
