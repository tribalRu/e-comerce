import type { NextConfig } from "next";

// Модуль импорта — отдельное Next.js-приложение на порту 3001.
// Пакеты, которые нельзя бандлить в серверную часть (нативные или с побочными
// эффектами при загрузке), выносим наружу через serverExternalPackages.
const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "bullmq", "ioredis", "pino", "sharp"],
};

export default nextConfig;
