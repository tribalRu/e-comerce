"use client";

// Единая шапка страниц админки заказов: назад, заголовок, дополнительный блок
// (вкладки, бейджи), переключение темы и выход. Тема приходит из useAdminTheme
// страницы, чтобы палитра была одна на всю страницу.

import type { ReactNode } from "react";
import { adminStyles, type Palette } from "@/lib/admin-theme";

export function AdminHeader({
  title,
  back,
  extra,
  dark,
  p,
  toggleTheme,
}: {
  // Не задан - страница рисует заголовок сама (например, карточка заказа)
  title?: ReactNode;
  back?: { href: string; label: string };
  extra?: ReactNode;
  dark: boolean;
  p: Palette;
  toggleTheme: () => void;
}) {
  const { secondary, themeButton } = adminStyles(p);

  const logout = async () => {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null);
    window.location.href = "/";
  };

  return (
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
  );
}
