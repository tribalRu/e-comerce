"use client";

import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export type AdminTab =
  | "products"
  | "reviews"
  | "support"
  | "import"
  | "dictionary"
  | "spec-dictionary"
  | "banners"
  | "brands"
  | "categories"
  | "collections"
  | "features"
  | "template";

type ExternalNavKey = "orders" | "purchasing" | "delivery";

type NavItem =
  | { kind: "tab"; tab: AdminTab; label: string }
  | { kind: "external"; key: ExternalNavKey; label: string };

const NAV_GROUPS: { id: string; label: string; items: NavItem[] }[] = [
  {
    id: "sales",
    label: "Продажи",
    items: [
      { kind: "external", key: "orders", label: "Заказы" },
      { kind: "external", key: "purchasing", label: "Закупки" },
      { kind: "external", key: "delivery", label: "Сроки доставки" },
    ],
  },
  {
    id: "clients",
    label: "Клиенты",
    items: [
      { kind: "tab", tab: "support", label: "Поддержка" },
      { kind: "tab", tab: "reviews", label: "Отзывы" },
    ],
  },
  {
    id: "catalog",
    label: "Каталог",
    items: [
      { kind: "tab", tab: "products", label: "Товары" },
      { kind: "tab", tab: "categories", label: "Категории" },
      { kind: "tab", tab: "brands", label: "Бренды" },
      { kind: "tab", tab: "collections", label: "Коллекции" },
      { kind: "tab", tab: "import", label: "Импорт" },
      { kind: "tab", tab: "dictionary", label: "Словарь" },
      { kind: "tab", tab: "spec-dictionary", label: "Справочник" },
    ],
  },
  {
    id: "storefront",
    label: "Витрина",
    items: [
      { kind: "tab", tab: "banners", label: "Баннеры" },
      { kind: "tab", tab: "features", label: "Функционал" },
      { kind: "tab", tab: "template", label: "Шаблоны" },
    ],
  },
];

interface AdminSidebarProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  ordersUrl: string;
  purchasingUrl: string;
  deliveryTermsUrl: string;
  dark: boolean;
  onToggleTheme: () => void;
  onExit: () => void;
  onLogout: () => void;
  onNavigate?: () => void;
  drawer?: boolean;
  className?: string;
}

const navItemClass = (active: boolean) =>
  cn(
    "flex h-10 w-full items-center rounded-lg px-3 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40",
    active
      ? "bg-[#CC0000] text-white shadow-sm dark:bg-[#D61F1F]"
      : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
  );

export function AdminSidebar({
  activeTab,
  onTabChange,
  ordersUrl,
  purchasingUrl,
  deliveryTermsUrl,
  dark,
  onToggleTheme,
  onExit,
  onLogout,
  onNavigate,
  drawer = false,
  className,
}: AdminSidebarProps) {
  const externalUrls: Record<ExternalNavKey, string> = {
    orders: ordersUrl,
    purchasing: purchasingUrl,
    delivery: deliveryTermsUrl,
  };

  return (
    <div
      className={cn(
        "flex flex-col bg-sidebar text-sidebar-foreground",
        drawer
          ? "h-full w-full"
          : "sticky top-0 h-screen shrink-0 border-r border-sidebar-border",
        className,
      )}
    >
      <div className="px-3 pt-4 pb-2">
        <button
          type="button"
          onClick={onExit}
          className="flex h-10 items-center rounded-lg px-2 text-xl font-bold tracking-tight transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
        >
          Zetashop
        </button>
      </div>

      <nav
        aria-label="Разделы админки"
        className="thin-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pb-4"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.id}>
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/40">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                if (item.kind === "external") {
                  const url = externalUrls[item.key];
                  if (!url) {
                    return (
                      <span
                        key={item.key}
                        aria-disabled="true"
                        className={cn(navItemClass(false), "cursor-default opacity-40")}
                      >
                        {item.label}
                      </span>
                    );
                  }
                  return (
                    <a
                      key={item.key}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Откроется в новой вкладке"
                      onClick={onNavigate}
                      className={navItemClass(false)}
                    >
                      {item.label}
                    </a>
                  );
                }
                const active = activeTab === item.tab;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => {
                      onNavigate?.();
                      onTabChange(item.tab);
                    }}
                    aria-current={active ? "page" : undefined}
                    className={navItemClass(active)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={dark ? "Включить светлую тему" : "Включить тёмную тему"}
          className={cn(navItemClass(false), "gap-2")}
        >
          {dark ? (
            <Sun className="size-4" aria-hidden="true" />
          ) : (
            <Moon className="size-4" aria-hidden="true" />
          )}
          {dark ? "Светлая тема" : "Тёмная тема"}
        </button>
        <button
          type="button"
          onClick={onExit}
          className={cn(navItemClass(false), "mt-1")}
        >
          На витрину
        </button>
        <button
          type="button"
          onClick={onLogout}
          className={cn(navItemClass(false), "mt-0.5")}
        >
          Выйти
        </button>
      </div>
    </div>
  );
}
