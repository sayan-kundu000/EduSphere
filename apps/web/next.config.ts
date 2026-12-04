import type { NextConfig } from 'next';

const fallbackOrigin = process.env.VERCEL
  ? 'https://edusphere-api-production-0bab5ff8.up.railway.app'
  : 'http://127.0.0.1:4000';
const apiOrigin = (process.env.API_INTERNAL_URL || fallbackOrigin).replace(/\/$/, '');

const nextConfig: NextConfig = {
  ...(process.env.NEXT_STANDALONE === 'true' ? { output: 'standalone' as const } : {}),
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiOrigin}/api/v1/:path*`,
      },
      {
        source: '/api/docs',
        destination: `${apiOrigin}/api/docs`,
      },
      {
        source: '/api/docs/:path*',
        destination: `${apiOrigin}/api/docs/:path*`,
      },
      {
        source: '/api/openapi.json',
        destination: `${apiOrigin}/api/openapi.json`,
      },
      {
        source: '/api/health',
        destination: `${apiOrigin}/health`,
      },
    ];
  },
};

export default nextConfig;
