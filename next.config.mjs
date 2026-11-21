/** @type {import('next').NextConfig} */
const nextConfig = {
  // The scene, sky, weather and player engines start once per page; React's development double-start
  // would run them twice, so strict mode stays off.
  reactStrictMode: false,
  experimental: {
    // three root layouts (radio, booking, staff): an address that matches none of them is answered
    // by app/global-not-found.tsx, which stands outside all three
    globalNotFound: true,
    // forbidden() and the (staff)/(booking) forbidden.tsx pages: "This page is for admin staff"
    authInterrupts: true,
  },
};
export default nextConfig;
