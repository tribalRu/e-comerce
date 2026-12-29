"use client";

// Экран платёжного инструмента: компактная шапка, балансы и история операций
// (пополнения, корректировки и оплаты заказов) с живым поиском и фильтрами.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminPageHeader, AdminShell } from "@/components/admin-shell";
import { PaymentHistoryTable } from "@/components/payment-history-table";
import { PaymentTypeLogo } from "@/components/card-network-logos";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { PaymentAccountView } from "@/lib/admin-types";
import {
  accountCurrencies,
  accountTypeLabel,
  accountTypeOf,
  formatAmount,
  maskRequisites,
} from "@/lib/payment-account-ui";
import {
  PAYMENT_OPERATION_LABELS,
  buildPaymentAccountOperations,
  filterPaymentHistoryOperations,
  type PaymentBadgeFilter,
  type PaymentHistoryFilters,
  type PaymentOperationFilter,
  type PaymentPeriodKind,
} from "@/lib/payment-history";
import {
  ERROR_BANNER_CLASS,
  FILTER_INPUT_CLASS,
  FILTER_SEARCH_INPUT_CLASS,
  FILTER_SELECT_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";
import { Search, X } from "lucide-react";

export function PaymentAccountHistoryView({
  accountId,
  initialBadge = "all",
}: {
  accountId: string;
  initialBadge?: PaymentBadgeFilter;
}) {
  const [account, setAccount] = useState<PaymentAccountView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<PaymentOperationFilter>("all");
  const [badgeFilter, setBadgeFilter] = useState<PaymentBadgeFilter>(initialBadge);
  const [periodKind, setPeriodKind] = useState<PaymentPeriodKind>("all");
  const [dateFilter, setDateFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [yearFilter, setYearFilter] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    fetch(`/api/admin/payment-accounts/${accountId}/history`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as
          | { account?: PaymentAccountView; error?: string }
          | null;
        if (!res.ok || !data?.account) {
          throw new Error(data?.error ?? "Не удалось загрузить историю операций");
        }
        return data.account;
      })
      .then((loaded) => {
        if (loaded.kind === "paypal" && loaded.linkedAccountId) {
          window.location.replace(`/payments/${loaded.linkedAccountId}?badge=paypal`);
          return;
        }
        setAccount(loaded);
      })
      .catch((loadError: unknown) => {
        setAccount(null);
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Не удалось загрузить историю операций",
        );
      })
      .finally(() => setLoading(false));
  }, [accountId]);

  useEffect(() => {
    load();
  }, [load]);

  const balances = account
    ? (account.balances ??
      accountCurrencies(account).map((currency) => ({
        currency,
        amount:
          Math.round(
            (account.transactions ?? [])
              .filter((transaction) => transaction.currency === currency)
              .reduce((sum, transaction) => sum + transaction.amount, 0) * 100,
          ) / 100,
      })))
    : [];
  const type = account ? accountTypeOf(account) : "";
  const label = account ? accountTypeLabel(account) : "";
  const requisites = account ? maskRequisites(account.accountId) : "";

  const operations = useMemo(() => buildPaymentAccountOperations(account), [account]);
  const filters = useMemo<PaymentHistoryFilters>(
    () => ({
      search,
      kind: kindFilter,
      badge: badgeFilter,
      periodKind,
      date: dateFilter,
      month: monthFilter,
      year: yearFilter,
      supplier: supplierFilter,
    }),
    [
      search,
      kindFilter,
      badgeFilter,
      periodKind,
      dateFilter,
      monthFilter,
      yearFilter,
      supplierFilter,
    ],
  );
  const filteredOperations = useMemo(
    () => filterPaymentHistoryOperations(operations, filters),
    [operations, filters],
  );

  const supplierOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const operation of operations) {
      if (operation.supplierId) map.set(operation.supplierId, operation.supplierName);
    }
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }, [operations]);

  const yearOptions = useMemo(
    () =>
      [...new Set(operations.map((operation) => operation.occurredAt.slice(0, 4)).filter(Boolean))]
        .sort()
        .reverse(),
    [operations],
  );

  const hasActiveFilters = Boolean(
    search.trim() ||
      kindFilter !== "all" ||
      badgeFilter !== "all" ||
      periodKind !== "all" ||
      dateFilter ||
      monthFilter ||
      yearFilter ||
      supplierFilter !== "all",
  );

  const resetFilters = () => {
    setSearch("");
    setKindFilter("all");
    setBadgeFilter("all");
    setPeriodKind("all");
    setDateFilter("");
    setMonthFilter("");
    setYearFilter("");
    setSupplierFilter("all");
  };

  return (
    <AdminShell active="payments">
      <AdminPageHeader
        title={account?.name ?? "История операций"}
        description={
          account
            ? `История операций · ${label}`
            : "История операций платёжного инструмента"
        }
        back={{ href: "/payments", label: "К списку инструментов" }}
      />

      {error ? (
        <div role="alert" className={ERROR_BANNER_CLASS}>
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="grid gap-4">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      ) : account ? (
        <>
          <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-[#18181b]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-xl font-bold text-gray-900 dark:text-gray-100">
                    {account.name}
                  </h2>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none",
                      account.isEnabled
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300",
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        account.isEnabled ? "bg-emerald-500" : "bg-gray-400",
                      )}
                      aria-hidden="true"
                    />
                    {account.isEnabled ? "Активно" : "Отключено"}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                  {type ? (
                    <span title={label} className="inline-flex">
                      <PaymentTypeLogo type={type} className="h-5 w-auto" />
                    </span>
                  ) : (
                    <span>{label}</span>
                  )}
                  {requisites ? <span className="font-mono font-medium">{requisites}</span> : null}
                  {account.comment ? (
                    <span className="truncate text-gray-500 dark:text-gray-400">
                      · {account.comment}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                {balances.map((balance) => (
                  <span key={balance.currency} className="inline-flex items-baseline gap-2">
                    <span
                      className={cn(
                        "text-base font-bold leading-tight text-gray-900 dark:text-gray-100",
                        balance.amount < 0 && "text-[#CC0000] dark:text-red-400",
                      )}
                    >
                      {formatAmount(balance.amount)}
                    </span>
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                      {balance.currency}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-white/10 dark:bg-[#18181b]">
            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">
              История операций
            </h2>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400"
                  aria-hidden="true"
                />
                <Input
                  id="history-search"
                  aria-label="Поиск по истории операций"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Поиск по дате, операции, сумме, валюте, поставщику…"
                  className={FILTER_SEARCH_INPUT_CLASS}
                />
              </div>

              <select
                aria-label="Тип операции"
                value={kindFilter}
                onChange={(event) =>
                  setKindFilter(event.target.value as PaymentOperationFilter)
                }
                className={FILTER_SELECT_CLASS}
              >
                <option value="all">Все операции</option>
                <option value="topup">{PAYMENT_OPERATION_LABELS.topup}</option>
                <option value="adjustment">{PAYMENT_OPERATION_LABELS.adjustment}</option>
                <option value="payment">{PAYMENT_OPERATION_LABELS.payment}</option>
              </select>

              <select
                aria-label="Бейдж"
                value={badgeFilter}
                onChange={(event) => setBadgeFilter(event.target.value as PaymentBadgeFilter)}
                className={FILTER_SELECT_CLASS}
              >
                <option value="all">Все бейджи</option>
                <option value="paypal">PayPal</option>
              </select>

              <select
                aria-label="Период"
                value={periodKind}
                onChange={(event) => setPeriodKind(event.target.value as PaymentPeriodKind)}
                className={FILTER_SELECT_CLASS}
              >
                <option value="all">Все даты</option>
                <option value="date">Дата</option>
                <option value="month">Месяц</option>
                <option value="year">Год</option>
              </select>

              {periodKind === "date" ? (
                <Input
                  aria-label="Дата операции"
                  type="date"
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value)}
                  className={cn(FILTER_INPUT_CLASS, "w-[150px]")}
                />
              ) : null}

              {periodKind === "month" ? (
                <Input
                  aria-label="Месяц операции"
                  type="month"
                  value={monthFilter}
                  onChange={(event) => setMonthFilter(event.target.value)}
                  className={cn(FILTER_INPUT_CLASS, "w-[160px]")}
                />
              ) : null}

              {periodKind === "year" ? (
                <select
                  aria-label="Год операции"
                  value={yearFilter}
                  onChange={(event) => setYearFilter(event.target.value)}
                  className={FILTER_SELECT_CLASS}
                >
                  <option value="">Все годы</option>
                  {yearOptions.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              ) : null}

              <select
                aria-label="Поставщик"
                value={supplierFilter}
                onChange={(event) => setSupplierFilter(event.target.value)}
                className={FILTER_SELECT_CLASS}
              >
                <option value="all">Все поставщики</option>
                <option value="none">— без поставщика —</option>
                {supplierOptions.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>

              {hasActiveFilters ? (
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

              <span className="ml-auto text-xs text-gray-400">
                Показано {filteredOperations.length} из {operations.length}
              </span>
            </div>

            <div className="mt-4">
              <PaymentHistoryTable
                operations={filteredOperations}
                emptyMessage={
                  operations.length === 0
                    ? "Операций пока нет."
                    : "Ничего не найдено по выбранным фильтрам."
                }
              />
            </div>
          </div>
        </>
      ) : null}
    </AdminShell>
  );
}
