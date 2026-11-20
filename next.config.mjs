/** @type {import('next').NextConfig} */
const nextConfig = {
  // The scene, sky, weather and player engines start once per page; React's development double-start
  // would run them twice, so strict mode stays off.
  reactStrictMode: false,
};
export default nextConfig;
