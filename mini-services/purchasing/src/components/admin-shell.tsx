"use client";

// Каркас админки закупок в стиле админ-панели сайта: тёмный/светлый режим,
// левый сайдбар с разделами (на мобильных — выезжающее меню), сворачивание
// сайдбара до иконок с тултипами, шапка страницы.

import { useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Boxes,
  Building2,
  ChevronLeft,
  ClipboardList,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Ship,
  Sun,
  Wallet,
  Warehouse,
  X,
  type LucideIcon,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useAdminTheme } from "@/lib/admin-theme";

export type AdminSection =
  | "orders"
  | "suppliers"
  | "forwarders"
  | "warehouses"
  | "stock"
  | "shipments"
  | "payments";

const NAV_ITEMS: Array<{
  key: AdminSection;
  href: string;
  label: string;
  icon: LucideIcon;
}> = [
  { key: "orders", href: "/", label: "Заказы", icon: ClipboardList },
  { key: "suppliers", href: "/suppliers", label: "Поставщики", icon: Building2 },
  { key: "forwarders", href: "/forwarders", label: "Форвардеры", icon: PackageCheck },
  { key: "warehouses", href: "/warehouses", label: "Склады", icon: Warehouse },
  { key: "stock", href: "/stock", label: "Остатки", icon: Boxes },
  { key: "shipments", href: "/shipments", label: "Отправки", icon: Ship },
  { key: "payments", href: "/payments", label: "Платежи", icon: Wallet },
];

const SIDEBAR_COLLAPSED_KEY = "purchasing-admin-sidebar-collapsed";
const sidebarSubscribers = new Set<() => void>();

function subscribeSidebar(listener: () => void) {
  sidebarSubscribers.add(listener);
  return () => {
    sidebarSubscribers.delete(listener);
  };
}

function readStoredSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    /* игнорируем */
  }
  sidebarSubscribers.forEach((listener) => listener());
}

function navItemClass(active: boolean, collapsed: boolean) {
  return cn(
    "flex h-10 w-full items-center rounded-lg text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40",
    collapsed ? "justify-center px-0" : "gap-3 px-3",
    active
      ? "bg-[#CC0000] text-white shadow-sm dark:bg-[#D61F1F]"
      : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
  );
}

function ItemContent({
  icon: Icon,
  label,
  collapsed,
}: {
  icon: LucideIcon;
  label: string;
  collapsed: boolean;
}) {
  return (
    <>
      <Icon className="size-[18px] shrink-0" aria-hidden="true" />
      <span className={cn("truncate", collapsed && "sr-only")}>{label}</span>
    </>
  );
}

function ItemTooltip({
  label,
  collapsed,
  children,
}: {
  label: string;
  collapsed: boolean;
  children: ReactNode;
}) {
  if (!collapsed) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8} className="font-medium">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

function SidebarContent({
  active,
  dark,
  toggleTheme,
  onLogout,
  onNavigate,
  collapsed = false,
  onToggleCollapsed,
  drawer = false,
}: {
  active: AdminSection;
  dark: boolean;
  toggleTheme: () => void;
  onLogout: () => void;
  onNavigate?: () => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  drawer?: boolean;
}) {
  const narrowed = collapsed && !drawer;

  return (
    <div className="flex h-full w-full flex-col bg-sidebar text-sidebar-foreground">
      <div
        className={cn(
          "flex h-16 shrink-0 items-center gap-2 pt-2",
          narrowed ? "justify-center px-2" : "justify-between px-3",
        )}
      >
        {!narrowed ? (
          <a
            href="/"
            onClick={onNavigate}
            className="flex h-10 items-center rounded-lg px-2 text-xl font-bold tracking-tight transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
          >
            Zetashop
          </a>
        ) : null}
        {!drawer && onToggleCollapsed ? (
          <ItemTooltip
            label={collapsed ? "Развернуть меню" : "Свернуть меню"}
            collapsed={narrowed}
          >
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={collapsed ? "Развернуть меню" : "Свернуть меню"}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-5" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="size-4" aria-hidden="true" />
              )}
            </button>
          </ItemTooltip>
        ) : null}
      </div>

      <nav
        aria-label="Разделы админки закупок"
        className={cn(
          "thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-4",
          narrowed ? "space-y-3 px-2" : "space-y-5 px-3",
        )}
      >
        <div>
          {narrowed ? null : (
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/40">
              Закупки
            </p>
          )}
          <div className="space-y-0.5">
            {NAV_ITEMS.map((item) => {
              const isActive = active === item.key;
              return (
                <ItemTooltip key={item.key} label={item.label} collapsed={narrowed}>
                  <a
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    className={navItemClass(isActive, narrowed)}
                  >
                    <ItemContent icon={item.icon} label={item.label} collapsed={narrowed} />
                  </a>
                </ItemTooltip>
              );
            })}
          </div>
        </div>
      </nav>

      <div className={cn("border-t border-sidebar-border", narrowed ? "p-2" : "p-3")}>
        <ItemTooltip
          label={dark ? "Светлая тема" : "Тёмная тема"}
          collapsed={narrowed}
        >
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? "Включить светлую тему" : "Включить тёмную тему"}
            className={navItemClass(false, narrowed)}
          >
            <ItemContent
              icon={dark ? Sun : Moon}
              label={dark ? "Светлая тема" : "Тёмная тема"}
              collapsed={narrowed}
            />
          </button>
        </ItemTooltip>
        <ItemTooltip label="Выйти" collapsed={narrowed}>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Выйти"
            className={cn(navItemClass(false, narrowed), "mt-0.5")}
          >
            <ItemContent icon={LogOut} label="Выйти" collapsed={narrowed} />
          </button>
        </ItemTooltip>
      </div>
    </div>
  );
}

export function AdminShell({
  active,
  children,
}: {
  active: AdminSection;
  children: ReactNode;
}) {
  const { dark, toggleTheme } = useAdminTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const sidebarCollapsed = useSyncExternalStore(
    subscribeSidebar,
    readStoredSidebarCollapsed,
    () => false,
  );

  const logout = async () => {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null);
    window.location.href = "/";
  };

  return (
    <div className={cn("min-h-screen bg-[#F5F5F5]", dark && "dark")} suppressHydrationWarning>
      <div className="flex min-h-screen">
        <aside
          className={cn(
            "sticky top-0 hidden h-screen shrink-0 border-r border-sidebar-border transition-[width] duration-200 ease-linear xl:block",
            sidebarCollapsed ? "w-[72px]" : "w-[244px]",
          )}
        >
          <SidebarContent
            active={active}
            dark={dark}
            toggleTheme={toggleTheme}
            onLogout={() => void logout()}
            collapsed={sidebarCollapsed}
            onToggleCollapsed={() => writeStoredSidebarCollapsed(!sidebarCollapsed)}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-gray-200 bg-white/95 px-3 backdrop-blur sm:px-4 xl:hidden dark:border-white/10 dark:bg-[#18181b]/95">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Открыть меню админки"
              className="inline-flex size-9 items-center justify-center rounded-lg text-gray-700 transition-colors hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40 dark:text-gray-200 dark:hover:bg-white/10"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <a href="/" className="text-lg font-bold tracking-tight text-gray-900">
              Zetashop
            </a>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={dark ? "Включить светлую тему" : "Включить тёмную тему"}
                className="inline-flex size-9 items-center justify-center rounded-lg text-gray-700 transition-colors hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40 dark:text-gray-200 dark:hover:bg-white/10"
              >
                {dark ? (
                  <Sun className="size-4" aria-hidden="true" />
                ) : (
                  <Moon className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </header>

          <main className="flex-1 px-4 py-5 sm:px-6 xl:px-8 xl:py-7">
            <div className="mx-auto w-full max-w-[1600px]">{children}</div>
          </main>
        </div>
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 xl:hidden">
          <button
            type="button"
            aria-label="Закрыть меню"
            onClick={() => setMobileOpen(false)}
            className="absolute inset-0 bg-black/50"
          />
          <div className="absolute inset-y-0 left-0 w-[244px] shadow-xl">
            <button
              type="button"
              aria-label="Закрыть меню"
              onClick={() => setMobileOpen(false)}
              className="absolute right-2 top-3 z-10 inline-flex size-9 items-center justify-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
            <SidebarContent
              active={active}
              dark={dark}
              toggleTheme={toggleTheme}
              onLogout={() => void logout()}
              onNavigate={() => setMobileOpen(false)}
              drawer
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AdminPageHeader({
  title,
  titleActions,
  description,
  back,
  actions,
}: {
  title: string;
  titleActions?: ReactNode;
  description?: string;
  back?: { href: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {back ? (
          <a
            href={back.href}
            className="mb-2 inline-flex h-9 items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 shadow-xs transition-colors hover:bg-gray-100 dark:border-white/15 dark:bg-transparent dark:hover:bg-white/10"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            {back.label}
          </a>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">{title}</h1>
          {titleActions ? (
            <div className="flex items-center gap-1">{titleActions}</div>
          ) : null}
        </div>
        {description ? <p className="mt-1 text-sm text-gray-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
