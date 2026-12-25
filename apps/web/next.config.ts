import type { NextConfig } from "next";
import { PrismaPlugin } from "@prisma/nextjs-monorepo-workaround-plugin";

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
  // The Prisma client is generated in packages/store, outside this app. Without
  // this, its query engine is left out of the server bundle and every database
  // call on Vercel fails with "could not locate the Query Engine".
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.plugins = [...config.plugins, new PrismaPlugin()];
    }
    return config;
  },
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
