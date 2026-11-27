import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // the production build uses webpack (the host's Linux is too old for Turbopack's native parts);
  // "@/..." is spelled out for it here, so it never depends on tsconfig.json being read
  webpack: (config) => {
    config.resolve.alias = { ...config.resolve.alias, '@': root };
    return config;
  },
  // the dev server still runs Turbopack, which reads "@/..." from tsconfig.json; this empty block
  // tells Next the webpack setting above is deliberate
  turbopack: {},
  // the build checks only the app: the host installs without dev packages (vitest, drizzle-kit), so
  // the tests and tool configs are left to `npm run typecheck`, which uses tsconfig.json
  typescript: { tsconfigPath: 'tsconfig.build.json' },
  // The scene, sky, weather and player engines start once per page; React's development double-start
  // would run them twice, so strict mode stays off.
  reactStrictMode: false,
  // the dev-only "N" badge sits bottom right, clear of the staff sidebar's user card
  devIndicators: { position: 'bottom-right' },
  images: {
    // bus photos come from our own /uploads route (app/uploads/[...path]/route.ts); only the bus-photos
    // folder (never the private payments one), with no query string,
    // may be resized, so thumbnails never load the multi-megabyte originals
    localPatterns: [{ pathname: '/uploads/bus-photos/**', search: '' }],
  },
  experimental: {
    // three root layouts (radio, booking, staff): an address that matches none of them is answered
    // by app/global-not-found.tsx, which stands outside all three
    globalNotFound: true,
    // forbidden() and the (staff)/(booking) forbidden.tsx pages: "This page is for admin staff"
    authInterrupts: true,
    // bus photos go up one per Server Action, each under 10 MB (lib/server/uploads.ts); the limit is
    // on the whole multipart body, so leave room for its boundaries and the other fields
    serverActions: { bodySizeLimit: '11mb' },
    // proxy.ts runs on /admin, and buffers the request body up to this size: without it a photo
    // over the 10 MB default would reach the action cut short
    proxyClientMaxBodySize: '11mb',
  },
};
export default nextConfig;
