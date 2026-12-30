import type { NextConfig } from "next";

// Заголовки безопасности отдаёт приложение: часть дублирует настройки nginx,
// но работает и когда к серверу обращаются напрямую (внутренняя сеть).
// CSP здесь не задаём: Next.js подставляет inline-скрипты, строгий CSP
// требует nonce и ломает гидрацию — это отдельная задача, не здесь.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: false,
  // Не отдаём наружу версию стека.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
