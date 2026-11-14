import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Импорт товаров — КуклаМаркет",
  description: "Служебный модуль импорта товаров в каталог",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
          background: "#f7f7f7",
          color: "#1f1f1f",
        }}
      >
        {children}
      </body>
    </html>
  );
}
