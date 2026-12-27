"use client";

// Платёжные инструменты (карты, PayPal, криптокошельки) и журнал курсов валют.
// Для Freedom Finance указывается сумма пополнения: первое пополнение месяца
// до 25 000 ₽ получает курс без надбавки, последующие — +1%.

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminPageHeader, AdminShell } from "@/components/admin-shell";
import { formatDate } from "@/lib/admin-theme";
import type { ExchangeRateView, PaymentAccountView } from "@/lib/admin-types";
import {
  EXCHANGE_RATE_SOURCES,
  EXCHANGE_RATE_SOURCE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
} from "@/lib/purchase-ui";
import {
  CARD_CLASS,
  ERROR_BANNER_CLASS,
  OUTLINE_PILL_BUTTON_CLASS,
  RED_PILL_BUTTON_CLASS,
  SELECT_CLASS,
  SUCCESS_BANNER_CLASS,
} from "@/lib/ui";
import { Loader2 } from "lucide-react";

function formatRate(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 }).format(value);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PaymentsView() {
  const [accounts, setAccounts] = useState<PaymentAccountView[] | null>(null);
  const [rates, setRates] = useState<ExchangeRateView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accountName, setAccountName] = useState("");
  const [accountKind, setAccountKind] = useState("card");
  const [accountId, setAccountId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [isEnabled, setIsEnabled] = useState(true);
  const [accountComment, setAccountComment] = useState("");

  const [source, setSource] = useState("manual");
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(today());
  const [amountRUB, setAmountRUB] = useState("");
  const [rateComment, setRateComment] = useState("");

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      fetch("/api/admin/payment-accounts", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("accounts")),
      ),
      fetch("/api/admin/exchange-rates", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("rates")),
      ),
    ])
      .then(
        ([accountData, rateData]: [
          { accounts: PaymentAccountView[] },
          { exchangeRates: ExchangeRateView[] },
        ]) => {
          setAccounts(accountData.accounts);
          setRates(rateData.exchangeRates);
        },
      )
      .catch(() => {
        setError("Не удалось загрузить платежи и курсы");
        setAccounts([]);
        setRates([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetAccountForm = () => {
    setEditingAccountId(null);
    setAccountName("");
    setAccountKind("card");
    setAccountId("");
    setCurrency("USD");
    setIsEnabled(true);
    setAccountComment("");
  };

  const startEditAccount = (account: PaymentAccountView) => {
    setEditingAccountId(account.id);
    setAccountName(account.name);
    setAccountKind(account.kind);
    setAccountId(account.accountId);
    setCurrency(account.currency);
    setIsEnabled(account.isEnabled);
    setAccountComment(account.comment);
  };

  const saveAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch(
      editingAccountId
        ? `/api/admin/payment-accounts/${editingAccountId}`
        : "/api/admin/payment-accounts",
      {
        method: editingAccountId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: accountName.trim(),
          kind: accountKind,
          accountId: accountId.trim(),
          currency: currency.trim().toUpperCase(),
          isEnabled,
          comment: accountComment.trim(),
        }),
      },
    ).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить инструмент");
      return;
    }
    setNotice("Платёжный инструмент сохранён");
    resetAccountForm();
    load();
  };

  const removeAccount = async (account: PaymentAccountView) => {
    setError(null);
    const response = await fetch(`/api/admin/payment-accounts/${account.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось удалить инструмент");
      return;
    }
    if (editingAccountId === account.id) resetAccountForm();
    load();
  };

  const saveRate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch("/api/admin/exchange-rates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source,
        rate: Number(rate),
        date,
        ...(source === "freedom" && amountRUB !== "" ? { amountRUB: Number(amountRUB) } : {}),
        comment: rateComment.trim(),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить курс");
      return;
    }
    setNotice("Курс зафиксирован");
    setRate("");
    setAmountRUB("");
    setRateComment("");
    load();
  };

  return (
    <AdminShell active="payments">
      <AdminPageHeader
        title="Платежи и курсы"
        description="Платёжные инструменты поставщикам и курс валюты для расчёта закупок"
      />

      {error ? (
        <div role="alert" className={`mb-4 ${ERROR_BANNER_CLASS}`}>
          {error}
        </div>
      ) : null}
      {notice ? (
        <div role="status" className={`mb-4 ${SUCCESS_BANNER_CLASS}`}>
          {notice}
        </div>
      ) : null}

      <section className={`${CARD_CLASS} mb-4 grid gap-4`}>
        <h2 className="text-base font-bold text-gray-900">Платёжные инструменты</h2>
        <form onSubmit={(event) => void saveAccount(event)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <Label htmlFor="account-name">Название</Label>
              <Input
                id="account-name"
                value={accountName}
                onChange={(event) => setAccountName(event.target.value)}
                placeholder="Карта Тинькофф …1234"
                className="mt-1.5"
                required
              />
            </div>
            <div>
              <Label htmlFor="account-kind">Способ</Label>
              <select
                id="account-kind"
                value={accountKind}
                onChange={(event) => setAccountKind(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {PAYMENT_METHOD_LABELS[method]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="account-currency">Валюта</Label>
              <Input
                id="account-currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                className="mt-1.5"
                maxLength={3}
              />
            </div>
            <div className="lg:col-span-2">
              <Label htmlFor="account-ref">Реквизиты (без секретов)</Label>
              <Input
                id="account-ref"
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
                placeholder="**** 1234 / e-mail PayPal / 0x…"
                className="mt-1.5"
              />
            </div>
            <div className="lg:col-span-2">
              <Label htmlFor="account-comment">Комментарий</Label>
              <Input
                id="account-comment"
                value={accountComment}
                onChange={(event) => setAccountComment(event.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-600">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(event) => setIsEnabled(event.target.checked)}
                className="size-4 accent-[#CC0000]"
              />
              Включён
            </label>
            <Button
              type="submit"
              disabled={saving}
              className={`h-9 px-4 ${RED_PILL_BUTTON_CLASS}`}
            >
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {editingAccountId ? "Сохранить изменения" : "Добавить инструмент"}
            </Button>
            {editingAccountId ? (
              <Button
                type="button"
                variant="outline"
                onClick={resetAccountForm}
                className={`h-9 px-4 ${OUTLINE_PILL_BUTTON_CLASS}`}
              >
                Отмена
              </Button>
            ) : null}
          </div>
        </form>

        {accounts === null ? (
          <div className="space-y-2.5">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-10 w-full rounded-lg" />
            ))}
          </div>
        ) : accounts.length === 0 ? (
          <p className="text-sm text-gray-500">Инструментов нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-gray-100 hover:bg-transparent">
                  <TableHead>Название</TableHead>
                  <TableHead>Способ</TableHead>
                  <TableHead>Реквизиты</TableHead>
                  <TableHead>Валюта</TableHead>
                  <TableHead>Статус</TableHead>
                  <TableHead className="w-[120px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map((account) => (
                  <TableRow key={account.id} className="border-gray-100">
                    <TableCell className="text-sm font-semibold text-gray-900">
                      {account.name}
                      {account.comment ? (
                        <span className="mt-0.5 block text-xs font-normal text-gray-400">
                          {account.comment}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">
                      {PAYMENT_METHOD_LABELS[account.kind] ?? account.kind}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">
                      {account.accountId || "—"}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">{account.currency}</TableCell>
                    <TableCell>
                      <span
                        className={
                          account.isEnabled
                            ? "inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold leading-none text-emerald-700"
                            : "inline-flex rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold leading-none text-gray-500"
                        }
                      >
                        {account.isEnabled ? "Включён" : "Отключён"}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => startEditAccount(account)}
                          className="h-8 rounded-full border-gray-300"
                        >
                          Изменить
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void removeAccount(account)}
                          className="h-8 rounded-full text-[#CC0000] hover:bg-[#FCE8E8]"
                        >
                          Удалить
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className={`${CARD_CLASS} grid gap-4`}>
        <div>
          <h2 className="text-base font-bold text-gray-900">Курсы валют (1 USD = rate ₽)</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Курс фиксируется на дату и применяется к заказам и платежам
          </p>
        </div>
        <form onSubmit={(event) => void saveRate(event)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label htmlFor="rate-source">Источник</Label>
              <select
                id="rate-source"
                value={source}
                onChange={(event) => setSource(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                {EXCHANGE_RATE_SOURCES.map((value) => (
                  <option key={value} value={value}>
                    {EXCHANGE_RATE_SOURCE_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="rate-value">Курс</Label>
              <Input
                id="rate-value"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                inputMode="decimal"
                placeholder="92,5"
                className="mt-1.5"
                required
              />
            </div>
            <div>
              <Label htmlFor="rate-date">Дата</Label>
              <Input
                id="rate-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-1.5"
                required
              />
            </div>
            {source === "freedom" ? (
              <div>
                <Label htmlFor="rate-amount">Сумма пополнения, ₽</Label>
                <Input
                  id="rate-amount"
                  value={amountRUB}
                  onChange={(event) => setAmountRUB(event.target.value)}
                  inputMode="numeric"
                  className="mt-1.5"
                  required
                />
              </div>
            ) : (
              <div>
                <Label htmlFor="rate-comment">Комментарий</Label>
                <Input
                  id="rate-comment"
                  value={rateComment}
                  onChange={(event) => setRateComment(event.target.value)}
                  className="mt-1.5"
                />
              </div>
            )}
            {source === "freedom" ? (
              <div className="sm:col-span-2 lg:col-span-4">
                <Label htmlFor="rate-comment">Комментарий</Label>
                <Input
                  id="rate-comment"
                  value={rateComment}
                  onChange={(event) => setRateComment(event.target.value)}
                  className="mt-1.5"
                />
              </div>
            ) : null}
          </div>
          {source === "freedom" ? (
            <p className="text-xs text-gray-500">
              Первое пополнение месяца до 25 000 ₽ включительно — курс без надбавки; все
              последующие пополнения — курс + 1%.
            </p>
          ) : null}
          <div>
            <Button
              type="submit"
              disabled={saving}
              className={`h-9 px-4 ${RED_PILL_BUTTON_CLASS}`}
            >
              Зафиксировать курс
            </Button>
          </div>
        </form>

        {rates === null ? (
          <div className="space-y-2.5">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-10 w-full rounded-lg" />
            ))}
          </div>
        ) : rates.length === 0 ? (
          <p className="text-sm text-gray-500">Курсов пока нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-gray-100 hover:bg-transparent">
                  <TableHead>Дата</TableHead>
                  <TableHead>Источник</TableHead>
                  <TableHead>Курс</TableHead>
                  <TableHead>Пополнение</TableHead>
                  <TableHead>Комментарий</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rates.map((item) => (
                  <TableRow key={item.id} className="border-gray-100">
                    <TableCell className="text-sm text-gray-700">{formatDate(item.date)}</TableCell>
                    <TableCell className="text-sm text-gray-700">
                      {EXCHANGE_RATE_SOURCE_LABELS[item.source] ?? item.source}
                    </TableCell>
                    <TableCell className="text-sm font-semibold text-gray-900">
                      {formatRate(item.rate)} ₽
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">
                      {item.amountRUB !== null
                        ? `${new Intl.NumberFormat("ru-RU").format(item.amountRUB)} ₽`
                        : "—"}
                      {item.isSubsequent ? (
                        <span className="ml-1.5 text-xs text-amber-700">· +1%</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm text-gray-500">
                      {item.comment || "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </AdminShell>
  );
}
