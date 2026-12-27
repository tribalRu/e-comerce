"use client";

// Единая шапка админки закупок: назад, заголовок, навигация по разделам,
// переключение темы и выход.

import type { ReactNode } from "react";
import { adminStyles, type Palette } from "@/lib/admin-theme";

export type AdminSection =
  | "orders"
  | "suppliers"
  | "forwarders"
  | "warehouses"
  | "stock"
  | "shipments"
  | "payments";

const NAV_ITEMS: Array<{ key: AdminSection; href: string; label: string }> = [
  { key: "orders", href: "/", label: "Заказы" },
  { key: "suppliers", href: "/suppliers", label: "Поставщики" },
  { key: "forwarders", href: "/forwarders", label: "Форвардеры" },
  { key: "warehouses", href: "/warehouses", label: "Склады" },
  { key: "stock", href: "/stock", label: "Остатки" },
  { key: "shipments", href: "/shipments", label: "Отправки" },
  { key: "payments", href: "/payments", label: "Платежи и курсы" },
];

export function AdminHeader({
  title,
  back,
  extra,
  dark,
  p,
  toggleTheme,
  current,
}: {
  title?: ReactNode;
  back?: { href: string; label: string };
  extra?: ReactNode;
  dark: boolean;
  p: Palette;
  toggleTheme: () => void;
  current?: AdminSection;
}) {
  const { secondary, themeButton } = adminStyles(p);

  const logout = async () => {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null);
    window.location.href = "/";
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        {back ? (
          <a
            href={back.href}
            style={{
              ...secondary,
              display: "inline-flex",
              alignItems: "center",
              textDecoration: "none",
            }}
          >
            {back.label}
          </a>
        ) : null}
        {title !== undefined ? <h1 style={{ fontSize: 22, margin: 0 }}>{title}</h1> : null}
        {extra}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Переключить тему"
          style={{
            ...themeButton,
            marginLeft: "auto",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {dark ? "☀️" : "🌙"}
        </button>
        <button type="button" onClick={() => void logout()} style={secondary}>
          Выйти
        </button>
      </header>
      {current ? (
        <nav aria-label="Разделы админки" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {NAV_ITEMS.map((item) => {
            const active = item.key === current;
            return (
              <a
                key={item.key}
                href={item.href}
                aria-current={active ? "page" : undefined}
                style={{
                  ...secondary,
                  height: 32,
                  padding: "0 12px",
                  fontSize: 13,
                  display: "inline-flex",
                  alignItems: "center",
                  textDecoration: "none",
                  ...(active
                    ? { background: p.accent, color: "#fff", borderColor: p.accent }
                    : {}),
                }}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}
