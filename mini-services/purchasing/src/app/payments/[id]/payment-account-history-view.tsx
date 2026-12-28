"use client";

// Экран платежного инструмента: карточка, балансы и полная история операций.

import { useCallback, useEffect, useState } from "react";
import { AdminPageHeader, AdminShell } from "@/components/admin-shell";
import { PaymentHistoryTable } from "@/components/payment-history-table";
import { PaymentTypeLogo } from "@/components/card-network-logos";
import { Skeleton } from "@/components/ui/skeleton";
import type { PaymentAccountView } from "@/lib/admin-types";
import {
  accountCurrencies,
  accountTypeLabel,
  accountTypeOf,
  formatAmount,
  maskRequisites,
} from "@/lib/payment-account-ui";
import { ERROR_BANNER_CLASS } from "@/lib/ui";
import { cn } from "@/lib/utils";

export function PaymentAccountHistoryView({ accountId }: { accountId: string }) {
  const [account, setAccount] = useState<PaymentAccountView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    fetch("/api/admin/payment-accounts", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("accounts"))))
      .then((data: { accounts: PaymentAccountView[] }) => {
        const found = data.accounts.find((item) => item.id === accountId) ?? null;
        setAccount(found);
        if (!found) setError("Платёжный инструмент не найден");
      })
      .catch(() => setError("Не удалось загрузить историю операций"))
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
            <div className="mt-3">
              <PaymentHistoryTable transactions={account.transactions ?? []} />
            </div>
          </div>
        </>
      ) : null}
    </AdminShell>
  );
}
