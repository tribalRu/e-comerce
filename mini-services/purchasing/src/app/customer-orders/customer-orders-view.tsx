"use client";

// Подраздел «Заказы покупателей»: суммарные количества позиций из оплаченных
// и предоплаченных заказов сайта. Неоплаченные новые заказы и отменённые без
// предоплаты не учитываются. Список отсортирован по алфавиту; есть живой поиск и фильтры по полям.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminPageHeader, AdminShell } from "@/components/admin-shell";
import { MultiSelectFilter } from "@/components/multi-select-filter";
import { OrdersSectionTabs } from "@/components/orders-section-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  CustomerOrderPosition,
} from "@/lib/customer-orders";
import {
  CARD_CLASS,
  ERROR_BANNER_CLASS,
  FILTER_SEARCH_INPUT_CLASS,
  FILTER_SELECT_CLASS,
} from "@/lib/ui";
import { Search, X } from "lucide-react";

type SearchField = "all" | "name" | "codes" | "quantity";
type QuantityFilter = "all" | "2" | "5" | "10";

const NO_CODES_PLATFORM = "__none__";

function codesText(item: CustomerOrderPosition): string {
  return item.codes
    .map((code) => `${code.label} ${code.key} ${code.values.join(" ")}`)
    .join(" ");
}

export function CustomerOrdersView() {
  const [items, setItems] = useState<CustomerOrderPosition[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [searchField, setSearchField] = useState<SearchField>("all");
  const [platformFilter, setPlatformFilter] = useState<string[]>([]);
  const [quantityFilter, setQuantityFilter] = useState<QuantityFilter>("all");

  const load = useCallback(() => {
    setItems(null);
    setError(null);
    fetch("/api/admin/customer-orders", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as
          | { items?: CustomerOrderPosition[]; error?: string }
          | null;
        if (!response.ok || !data?.items) {
          throw new Error(data?.error ?? "Не удалось загрузить заказы покупателей");
        }
        return data.items;
      })
      .then((loaded) => setItems(loaded))
      .catch((loadError: unknown) => {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Не удалось загрузить заказы покупателей",
        );
        setItems([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const platformOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items ?? []) {
      for (const code of item.codes) {
        if (!map.has(code.key)) map.set(code.key, code.label);
      }
    }
    const options = [...map.entries()]
      .map(([key, label]) => ({ id: key, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "ru"));
    if ((items ?? []).some((item) => item.codes.length === 0)) {
      options.push({ id: NO_CODES_PLATFORM, label: "Без кодов" });
    }
    return options;
  }, [items]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const minQuantity = quantityFilter === "all" ? 0 : Number(quantityFilter);
    const platformKeys = platformFilter.filter((key) => key !== NO_CODES_PLATFORM);
    const includeEmptyCodes = platformFilter.includes(NO_CODES_PLATFORM);
    return (items ?? []).filter((item) => {
      if (minQuantity > 0 && item.quantity < minQuantity) return false;
      if (platformFilter.length > 0) {
        const matchesPlatform =
          (includeEmptyCodes && item.codes.length === 0) ||
          item.codes.some((code) => platformKeys.includes(code.key));
        if (!matchesPlatform) return false;
      }
      if (!query) return true;
      const numericQuery = /^\d+$/.test(query);
      if (searchField === "name") return item.name.toLowerCase().includes(query);
      if (searchField === "codes") return codesText(item).toLowerCase().includes(query);
      if (searchField === "quantity") {
        return numericQuery && item.quantity === Number(query);
      }
      return (
        item.name.toLowerCase().includes(query) ||
        codesText(item).toLowerCase().includes(query) ||
        String(item.quantity).includes(query)
      );
    });
  }, [items, search, searchField, platformFilter, quantityFilter]);

  const totalQuantity = useMemo(
    () => filtered.reduce((sum, item) => sum + item.quantity, 0),
    [filtered],
  );

  const activeFilters =
    search.trim() !== "" ||
    searchField !== "all" ||
    platformFilter.length > 0 ||
    quantityFilter !== "all";

  const resetFilters = () => {
    setSearch("");
    setSearchField("all");
    setPlatformFilter([]);
    setQuantityFilter("all");
  };

  return (
    <AdminShell active="orders">
      <AdminPageHeader
        title="Заказы покупателей"
        description="Позиции из оплаченных и предоплаченных заказов покупателей с сайта"
      />
      <OrdersSectionTabs active="customer" />

      {error ? (
        <div role="alert" className={`mb-4 ${ERROR_BANNER_CLASS}`}>
          {error}
        </div>
      ) : null}

      <div className={`${CARD_CLASS} grid gap-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400"
              aria-hidden="true"
            />
            <Input
              aria-label="Поиск по заказам покупателей"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Живой поиск по позициям…"
              className={FILTER_SEARCH_INPUT_CLASS}
            />
          </div>

          <select
            aria-label="Поле поиска"
            value={searchField}
            onChange={(event) => setSearchField(event.target.value as SearchField)}
            className={FILTER_SELECT_CLASS}
          >
            <option value="all">Все поля</option>
            <option value="name">Название</option>
            <option value="codes">Код площадок</option>
            <option value="quantity">Количество</option>
          </select>

          <MultiSelectFilter
            items={platformOptions}
            value={platformFilter}
            onChange={setPlatformFilter}
            placeholder="Все площадки"
            ariaLabel="Фильтр по площадкам"
            className="max-w-[320px]"
          />

          <select
            aria-label="Фильтр по количеству"
            value={quantityFilter}
            onChange={(event) => setQuantityFilter(event.target.value as QuantityFilter)}
            className={FILTER_SELECT_CLASS}
          >
            <option value="all">Любое количество</option>
            <option value="2">от 2</option>
            <option value="5">от 5</option>
            <option value="10">от 10</option>
          </select>

          {activeFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="h-10 rounded-full px-4 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-gray-100"
            >
              <X className="size-3.5" aria-hidden="true" />
              Сбросить
            </Button>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={load}
            className="h-10 rounded-full border-gray-300 px-4 dark:border-white/15"
          >
            Обновить
          </Button>

          {items ? (
            <span className="ml-auto text-xs text-gray-400">
              Показано {filtered.length} из {items.length}
            </span>
          ) : null}
        </div>

        {items === null ? (
          <div className="grid gap-2">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-11 w-full rounded-lg" />
            ))}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-gray-100 px-3 py-1.5 text-sm text-gray-600 dark:bg-white/5 dark:text-gray-300">
                Позиций: <strong>{filtered.length}</strong>
              </span>
              <span className="rounded-lg bg-gray-100 px-3 py-1.5 text-sm text-gray-600 dark:bg-white/5 dark:text-gray-300">
                Единиц: <strong>{totalQuantity}</strong>
              </span>
            </div>

            {items.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Заказов покупателей нет.
              </p>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Ничего не найдено по выбранным фильтрам.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border-gray-100 hover:bg-transparent dark:border-white/10">
                      <TableHead>Название</TableHead>
                      <TableHead>Код площадок</TableHead>
                      <TableHead className="text-right">Количество</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((item) => (
                      <TableRow
                        key={item.productId}
                        className="border-gray-100 dark:border-white/10"
                      >
                        <TableCell className="max-w-[420px] text-sm font-semibold text-gray-900 dark:text-gray-100">
                          {item.name}
                        </TableCell>
                        <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                          {item.codes.length === 0 ? (
                            <span className="text-gray-400">—</span>
                          ) : (
                            <span className="flex flex-wrap gap-1.5">
                              {item.codes.map((code) => (
                                <span
                                  key={code.key}
                                  className="inline-flex rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700 dark:bg-white/10 dark:text-gray-200"
                                >
                                  {code.label} {code.values.join(", ")}
                                </span>
                              ))}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <span className="inline-flex min-w-10 items-center justify-center rounded-lg bg-[#FCE8E8] px-2.5 py-1 text-sm font-bold text-[#CC0000] dark:bg-[#CC0000]/20 dark:text-red-300">
                            {item.quantity}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </div>
    </AdminShell>
  );
}
