import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Заказы — КуклаМаркет",
  description: "Служебный модуль учёта и управления заказами",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body
        style={{
          margin: 0,
          fontFamily: '"Arimo", "Helvetica Neue", Helvetica, Arial, sans-serif',
          background: "#f7f7f7",
          color: "#1f1f1f",
        }}
      >
        {children}
      </body>
    </html>
  );
}
