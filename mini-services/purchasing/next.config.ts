import type { NextConfig } from "next";

// @prisma/client остаётся внешним пакетом (нативный движок) и не бандлится Turbopack.
const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client"],
};

export default nextConfig;
