import type { Metadata } from "next";
import "./globals.css";
// Стили Leaflet глобально: карта ПВЗ подключает библиотеку динамически
import "leaflet/dist/leaflet.css";
import { SupportWidget } from "@/components/shop/support-widget";
import { Toaster } from "@/components/ui/toaster";

// Шрифты Geist/Geist Mono подключены локально в globals.css (@font-face из
// public/fonts): next/font/google скачивал их с Google Fonts при сборке и
// падал без сети на сервере.

export const metadata: Metadata = {
  metadataBase: new URL("https://zetashop.top"),
  title: "Zetashop — интернет-магазин кукол",
  description:
    "Модные, коллекционные и интерактивные куклы, домики и аксессуары. Бесплатная доставка от 3 000 ₽.",
  keywords: ["куклы", "интернет-магазин кукол", "купить куклу", "куклы-младенцы", "коллекционные куклы"],
  icons: {
    icon: "/favicon.png?v=2",
  },
  openGraph: {
    title: "Zetashop — интернет-магазин кукол",
    description:
      "Модные, коллекционные и интерактивные куклы, домики и аксессуары. Скидки до 40%.",
    siteName: "Zetashop",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body className="bg-white text-gray-900 antialiased">
        {children}
        <Toaster />
        <SupportWidget />
      </body>
    </html>
  );
}
