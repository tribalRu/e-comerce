"use client";

import type { ReactNode } from "react";
import {
  ArrowLeft,
  BookOpen,
  ClipboardList,
  Download,
  FolderTree,
  Image as ImageIcon,
  Languages,
  LayoutTemplate,
  Layers,
  LogOut,
  MessagesSquare,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Sun,
  Tag,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
  | { kind: "tab"; tab: AdminTab; label: string; icon: LucideIcon }
  | { kind: "external"; key: ExternalNavKey; label: string; icon: LucideIcon };

const NAV_GROUPS: { id: string; label: string; items: NavItem[] }[] = [
  {
    id: "sales",
    label: "Продажи",
    items: [
      { kind: "external", key: "orders", label: "Заказы", icon: ClipboardList },
      { kind: "external", key: "purchasing", label: "Закупки", icon: ShoppingCart },
      { kind: "external", key: "delivery", label: "Сроки доставки", icon: Truck },
    ],
  },
  {
    id: "clients",
    label: "Клиенты",
    items: [
      { kind: "tab", tab: "support", label: "Поддержка", icon: MessagesSquare },
      { kind: "tab", tab: "reviews", label: "Отзывы", icon: Star },
    ],
  },
  {
    id: "catalog",
    label: "Каталог",
    items: [
      { kind: "tab", tab: "products", label: "Товары", icon: Package },
      { kind: "tab", tab: "categories", label: "Категории", icon: FolderTree },
      { kind: "tab", tab: "brands", label: "Бренды", icon: Tag },
      { kind: "tab", tab: "collections", label: "Коллекции", icon: Layers },
      { kind: "tab", tab: "import", label: "Импорт", icon: Download },
      { kind: "tab", tab: "dictionary", label: "Словарь", icon: Languages },
      { kind: "tab", tab: "spec-dictionary", label: "Справочник", icon: BookOpen },
    ],
  },
  {
    id: "storefront",
    label: "Витрина",
    items: [
      { kind: "tab", tab: "banners", label: "Баннеры", icon: ImageIcon },
      { kind: "tab", tab: "features", label: "Функционал", icon: SlidersHorizontal },
      { kind: "tab", tab: "template", label: "Шаблоны", icon: LayoutTemplate },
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
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
  drawer?: boolean;
  className?: string;
}

const navItemClass = (active: boolean, collapsed: boolean) =>
  cn(
    "flex h-10 w-full items-center rounded-lg text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40",
    collapsed ? "justify-center px-0" : "gap-3 px-3",
    active
      ? "bg-[#CC0000] text-white shadow-sm dark:bg-[#D61F1F]"
      : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
  );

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
  collapsed = false,
  onToggleCollapsed,
  onNavigate,
  drawer = false,
  className,
}: AdminSidebarProps) {
  const externalUrls: Record<ExternalNavKey, string> = {
    orders: ordersUrl,
    purchasing: purchasingUrl,
    delivery: deliveryTermsUrl,
  };
  const narrowed = collapsed && !drawer;

  return (
    <div
      className={cn(
        "flex flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-linear",
        drawer
          ? "h-full w-full"
          : "sticky top-0 h-screen shrink-0 border-r border-sidebar-border",
        className,
      )}
    >
      <div
        className={cn(
          "flex h-16 shrink-0 items-center gap-2 pt-2",
          narrowed ? "justify-center px-2" : "justify-between px-3",
        )}
      >
        {!narrowed ? (
          <button
            type="button"
            onClick={onExit}
            className="flex h-10 items-center rounded-lg px-2 text-xl font-bold tracking-tight transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
          >
            Zetashop
          </button>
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
        aria-label="Разделы админки"
        className={cn(
          "thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-4",
          narrowed ? "space-y-3 px-2" : "space-y-5 px-3",
        )}
      >
        {NAV_GROUPS.map((group, groupIndex) => (
          <div key={group.id}>
            {narrowed ? (
              groupIndex > 0 ? (
                <div
                  className="mx-auto mb-3 h-px w-8 bg-sidebar-border"
                  aria-hidden="true"
                />
              ) : null
            ) : (
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/40">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                if (item.kind === "external") {
                  const url = externalUrls[item.key];
                  if (!url) {
                    return (
                      <span
                        key={item.key}
                        aria-disabled="true"
                        className={cn(navItemClass(false, narrowed), "cursor-default opacity-40")}
                      >
                        <ItemContent icon={item.icon} label={item.label} collapsed={narrowed} />
                      </span>
                    );
                  }
                  return (
                    <ItemTooltip key={item.key} label={item.label} collapsed={narrowed}>
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={narrowed ? undefined : "Откроется в новой вкладке"}
                        onClick={onNavigate}
                        className={navItemClass(false, narrowed)}
                      >
                        <ItemContent icon={item.icon} label={item.label} collapsed={narrowed} />
                      </a>
                    </ItemTooltip>
                  );
                }
                const active = activeTab === item.tab;
                return (
                  <ItemTooltip key={item.tab} label={item.label} collapsed={narrowed}>
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate?.();
                        onTabChange(item.tab);
                      }}
                      aria-current={active ? "page" : undefined}
                      className={navItemClass(active, narrowed)}
                    >
                      <ItemContent icon={item.icon} label={item.label} collapsed={narrowed} />
                    </button>
                  </ItemTooltip>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div
        className={cn(
          "border-t border-sidebar-border",
          narrowed ? "p-2" : "p-3",
        )}
      >
        <ItemTooltip
          label={dark ? "Светлая тема" : "Тёмная тема"}
          collapsed={narrowed}
        >
          <button
            type="button"
            onClick={onToggleTheme}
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
        <ItemTooltip label="На витрину" collapsed={narrowed}>
          <button
            type="button"
            onClick={onExit}
            className={cn(navItemClass(false, narrowed), "mt-1")}
          >
            <ItemContent icon={ArrowLeft} label="На витрину" collapsed={narrowed} />
          </button>
        </ItemTooltip>
        <ItemTooltip label="Выйти" collapsed={narrowed}>
          <button
            type="button"
            onClick={onLogout}
            className={cn(navItemClass(false, narrowed), "mt-0.5")}
          >
            <ItemContent icon={LogOut} label="Выйти" collapsed={narrowed} />
          </button>
        </ItemTooltip>
      </div>
    </div>
  );
}
