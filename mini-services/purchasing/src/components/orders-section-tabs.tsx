// Подраздел «Заказы» в управлении закупками: Заказы поставщику / Заказы покупателей.

import { cn } from "@/lib/utils";

export function OrdersSectionTabs({ active }: { active: "supplier" | "customer" }) {
  const tabs: Array<{ key: "supplier" | "customer"; href: string; label: string }> = [
    { key: "supplier", href: "/", label: "Заказы поставщику" },
    { key: "customer", href: "/customer-orders", label: "Заказы покупателей" },
  ];
  return (
    <div className="mb-4 inline-flex flex-wrap gap-1 rounded-full border border-gray-200 bg-white p-1 dark:border-white/10 dark:bg-[#18181b]">
      {tabs.map((tab) => (
        <a
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === active ? "page" : undefined}
          className={cn(
            "inline-flex h-9 items-center rounded-full px-4 text-sm font-medium transition-colors",
            tab.key === active
              ? "bg-[#CC0000] text-white"
              : "text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white",
          )}
        >
          {tab.label}
        </a>
      ))}
    </div>
  );
}
