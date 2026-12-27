import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Закупки — Zetashop",
  description: "Служебный модуль управления закупками и остатками",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body className="bg-white text-gray-900 antialiased">{children}</body>
    </html>
  );
}
