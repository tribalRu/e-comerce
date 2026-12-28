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
  paymentAccountCardImageSrc,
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
          <Skeleton className="h-56 w-full max-w-md rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      ) : account ? (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,420px)_1fr]">
            <div className="relative aspect-[1.586/1] overflow-hidden rounded-2xl border border-black/20 shadow-lg">
              <img
                src={paymentAccountCardImageSrc(account)}
                alt=""
                draggable={false}
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-black/25" />
              <div className="relative flex h-full flex-col justify-between p-5 text-white">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-lg font-bold">{account.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-white/80">
                      {type ? (
                        <span title={label} className="inline-flex">
                          <PaymentTypeLogo type={type} className="h-5 w-auto" />
                        </span>
                      ) : (
                        <span>{label}</span>
                      )}
                      {requisites ? <span>{requisites}</span> : null}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90">
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        account.isEnabled ? "bg-emerald-400" : "bg-gray-400",
                      )}
                      aria-hidden="true"
                    />
                    {account.isEnabled ? "Включён" : "Отключён"}
                  </span>
                </div>
                <div className="flex items-end justify-between gap-3">
                  <span className="truncate text-xs text-white/70">{account.comment}</span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-white/10 dark:bg-[#18181b]">
              <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">Балансы</h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {balances.map((balance) => (
                  <div
                    key={balance.currency}
                    className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 dark:border-white/10 dark:bg-white/5"
                  >
                    <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
                      {balance.currency}
                    </p>
                    <p
                      className={cn(
                        "mt-1 text-lg font-bold text-gray-900 dark:text-gray-100",
                        balance.amount < 0 && "text-[#CC0000] dark:text-red-400",
                      )}
                    >
                      {formatAmount(balance.amount)}
                    </p>
                  </div>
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
