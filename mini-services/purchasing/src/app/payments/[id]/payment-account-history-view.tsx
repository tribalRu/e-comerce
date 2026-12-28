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
          <div className="relative mb-4 aspect-[1.586/1] w-full max-w-4xl overflow-hidden rounded-2xl border border-black/20 shadow-lg">
            <img
              src={paymentAccountCardImageSrc(account)}
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-black/25" />
            <div className="relative flex h-full flex-col justify-between p-6 text-white">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <p className="truncate text-2xl font-bold">{account.name}</p>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-none backdrop-blur-sm",
                        account.isEnabled
                          ? "bg-emerald-500/25 text-emerald-100"
                          : "bg-white/15 text-white/75",
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          account.isEnabled ? "bg-emerald-400" : "bg-gray-300",
                        )}
                        aria-hidden="true"
                      />
                      {account.isEnabled ? "Активно" : "Отключено"}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-base text-white/80">
                    {type ? (
                      <span title={label} className="inline-flex">
                        <PaymentTypeLogo type={type} className="h-6 w-auto" />
                      </span>
                    ) : (
                      <span>{label}</span>
                    )}
                  </div>
                </div>
                <div className="mt-10 flex shrink-0 flex-col items-end gap-1 text-right">
                  {balances.map((balance) => (
                    <span key={balance.currency} className="inline-flex items-baseline gap-2">
                      <span
                        className={cn(
                          "text-lg font-bold leading-tight",
                          balance.amount < 0 && "text-red-300",
                        )}
                      >
                        {formatAmount(balance.amount)}
                      </span>
                      <span className="text-sm font-medium text-white/75">{balance.currency}</span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1 pb-2">
                {requisites ? (
                  <p className="font-mono text-lg font-semibold tracking-wide text-white">
                    {requisites}
                  </p>
                ) : null}
                {account.comment ? (
                  <span className="truncate text-sm text-white/70">{account.comment}</span>
                ) : null}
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
