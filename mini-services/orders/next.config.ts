import type { NextConfig } from "next";

// Монорепо: @prisma/client остаётся внешним пакетом (нативный движок),
// а не бандлится Turbopack'ом.
const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client"],
};

export default nextConfig;
