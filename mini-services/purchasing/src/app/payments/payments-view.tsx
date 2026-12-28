"use client";

// Платёжные инструменты (карты, PayPal, криптокошельки) и журнал курсов валют.
// Для Freedom Finance указывается сумма пополнения: первое пополнение месяца
// до 25 000 ₽ получает курс без надбавки, последующие — +1%.

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { PaymentTypeLogo } from "@/components/card-network-logos";
import { formatDate } from "@/lib/admin-theme";
import type { ExchangeRateView, PaymentAccountView } from "@/lib/admin-types";
import {
  EXCHANGE_RATE_SOURCES,
  EXCHANGE_RATE_SOURCE_LABELS,
  PAYMENT_ACCOUNT_TYPES,
  PAYMENT_ACCOUNT_TYPE_CURRENCIES,
  PAYMENT_ACCOUNT_TYPE_LABELS,
  PAYMENT_CURRENCY_OPTIONS,
  PAYMENT_METHOD_LABELS,
  type PaymentAccountType,
} from "@/lib/purchase-ui";
import {
  CARD_CLASS,
  ERROR_BANNER_CLASS,
  RED_PILL_BUTTON_CLASS,
  SELECT_CLASS,
  SUCCESS_BANNER_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";
import { Loader2, Plus } from "lucide-react";

function formatRate(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 }).format(value);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function accountTypeOf(account: { kind: string; cardNetwork: string }): string {
  if (account.kind === "card") {
    return (PAYMENT_ACCOUNT_TYPES as readonly string[]).includes(account.cardNetwork)
      ? account.cardNetwork
      : "";
  }
  if (account.kind === "paypal" || account.kind === "crypto") return account.kind;
  return "";
}

function accountTypeLabel(account: PaymentAccountView): string {
  const type = accountTypeOf(account);
  if (type && type in PAYMENT_ACCOUNT_TYPE_LABELS) {
    return PAYMENT_ACCOUNT_TYPE_LABELS[type as PaymentAccountType];
  }
  return PAYMENT_METHOD_LABELS[account.kind] ?? account.kind;
}

function maskRequisites(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/(\d{4})(?!.*\d)/);
  return match ? `•••• ${match[1]}` : trimmed;
}

function accountCurrencies(account: PaymentAccountView): string[] {
  return [
    ...new Set(
      (account.currencies || account.currency)
        .split(",")
        .map((value) => value.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}

export function PaymentsView() {
  const [accounts, setAccounts] = useState<PaymentAccountView[] | null>(null);
  const [rates, setRates] = useState<ExchangeRateView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState<string>("visa");
  const [accountId, setAccountId] = useState("");
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>(["USD"]);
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
    setAccountType("visa");
    setAccountId("");
    setSelectedCurrencies(["USD"]);
    setIsEnabled(true);
    setAccountComment("");
  };

  const openCreateAccount = () => {
    setError(null);
    resetAccountForm();
    setAccountDialogOpen(true);
  };

  const closeAccountDialog = () => {
    setAccountDialogOpen(false);
    resetAccountForm();
  };

  const startEditAccount = (account: PaymentAccountView) => {
    setError(null);
    const type = accountTypeOf(account);
    const storedCurrencies = (account.currencies || account.currency)
      .split(",")
      .map((value) => value.trim().toUpperCase())
      .filter(Boolean);
    const defaults = type
      ? PAYMENT_ACCOUNT_TYPE_CURRENCIES[type as PaymentAccountType]
      : undefined;
    setEditingAccountId(account.id);
    setAccountName(account.name);
    setAccountType(type);
    setAccountId(account.accountId);
    setSelectedCurrencies(
      storedCurrencies.length > 0
        ? [...new Set(storedCurrencies)]
        : defaults?.[0]
          ? [defaults[0]]
          : ["USD"],
    );
    setIsEnabled(account.isEnabled);
    setAccountComment(account.comment);
    setAccountDialogOpen(true);
  };

  const selectAccountType = (nextType: PaymentAccountType) => {
    setAccountType(nextType);
    const allowed = PAYMENT_ACCOUNT_TYPE_CURRENCIES[nextType];
    setSelectedCurrencies((current) => {
      const kept = current.filter((code) => allowed.includes(code));
      return kept.length > 0 ? kept : [allowed[0]];
    });
  };

  const toggleCurrency = (code: string) => {
    if (!accountType) return;
    const allowed = PAYMENT_ACCOUNT_TYPE_CURRENCIES[accountType as PaymentAccountType];
    setSelectedCurrencies((current) => {
      if (current.includes(code)) {
        if (current.length <= 1) return current;
        return current.filter((item) => item !== code);
      }
      return allowed.filter((item) => item === code || current.includes(item));
    });
  };

  const saveAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!accountType) {
      setError("Выберите тип платёжного инструмента");
      return;
    }
    if (selectedCurrencies.length === 0) {
      setError("Выберите хотя бы одну валюту");
      return;
    }
    const isCard = ["visa", "mastercard", "unionpay"].includes(accountType);
    const kind = isCard ? "card" : accountType;
    const cardNetwork = isCard ? accountType : "";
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
          kind,
          cardNetwork,
          accountId: accountId.trim(),
          currency: selectedCurrencies[0] ?? "USD",
          currencies: selectedCurrencies,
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
    closeAccountDialog();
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
    if (editingAccountId === account.id) closeAccountDialog();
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

  const availableCurrencyOptions = accountType
    ? PAYMENT_CURRENCY_OPTIONS.filter((option) =>
        PAYMENT_ACCOUNT_TYPE_CURRENCIES[accountType as PaymentAccountType].includes(
          option.code,
        ),
      )
    : [];
  const isCardPreview = ["visa", "mastercard", "unionpay"].includes(accountType);
  const previewName = accountName.trim();
  const previewRequisites = maskRequisites(accountId) || "•••• ••••";
  const previewCurrencyText = selectedCurrencies.join(" · ");
  const currencyGridClass =
    availableCurrencyOptions.length >= 3
      ? "grid-cols-3"
      : availableCurrencyOptions.length === 2
        ? "grid-cols-2"
        : "grid-cols-1";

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

      <section className="mb-4 grid gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-gray-100">
            Платёжные инструменты
          </h2>
          <Button
            type="button"
            onClick={openCreateAccount}
            className={`ml-auto h-10 px-4 ${RED_PILL_BUTTON_CLASS}`}
          >
            <Plus className="size-4" aria-hidden="true" />
            Добавить инструмент
          </Button>
        </div>

        {accounts === null ? (
          <div className="grid gap-3">
            {Array.from({ length: 2 }, (_, index) => (
              <Skeleton key={index} className="h-32 w-full rounded-2xl" />
            ))}
          </div>
        ) : accounts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-300 px-4 py-10 text-center text-sm text-gray-500 dark:border-white/15 dark:text-gray-400">
            Инструментов нет. Нажмите «Добавить инструмент», чтобы создать первый.
          </div>
        ) : (
          <div className="grid gap-3">
            {accounts.map((account) => {
              const type = accountTypeOf(account);
              const label = accountTypeLabel(account);
              const requisites = maskRequisites(account.accountId);
              const currencies = accountCurrencies(account);
              return (
                <div
                  key={account.id}
                  className="rounded-2xl border border-gray-200 bg-white p-5 shadow-xs transition-colors dark:border-white/10 dark:bg-[#18181b]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-lg font-bold text-gray-900 dark:text-gray-100">
                        {account.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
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
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs font-medium",
                        account.isEnabled
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-gray-400 dark:text-gray-500",
                      )}
                    >
                      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                      {account.isEnabled ? "Включён" : "Отключён"}
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
                    <div className="flex flex-wrap gap-1.5">
                      {currencies.map((code) => (
                        <span
                          key={code}
                          className="inline-flex rounded-md bg-gray-100 px-2 py-1 text-[11px] font-semibold leading-none text-gray-700 dark:bg-white/10 dark:text-gray-200"
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => startEditAccount(account)}
                        className="h-10 rounded-lg border-gray-300 px-4 text-sm font-medium dark:border-white/15"
                      >
                        Изменить
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void removeAccount(account)}
                        className="h-10 rounded-lg px-3 text-sm font-medium text-[#CC0000] hover:bg-[#FCE8E8] dark:text-[#ff6b6b] dark:hover:bg-[#CC0000]/15"
                      >
                        Удалить
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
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
      <Dialog
        open={accountDialogOpen}
        onOpenChange={(open) => (open ? setAccountDialogOpen(true) : closeAccountDialog())}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">
              {editingAccountId ? "Редактирование инструмента" : "Новый инструмент"}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {editingAccountId
                ? "Изменение параметров платёжного инструмента"
                : "Создание нового платёжного инструмента"}
            </DialogDescription>
          </DialogHeader>

          <form
            id="payment-account-modal-form"
            onSubmit={(event) => void saveAccount(event)}
            className="grid gap-4"
          >
            {error ? (
              <div role="alert" className={ERROR_BANNER_CLASS}>
                {error}
              </div>
            ) : null}

            <div className="relative overflow-hidden rounded-2xl border border-[#7A1F26] bg-gradient-to-br from-[#4A1016] via-[#5B171D] to-[#360A0F] p-5 text-white shadow-lg">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium text-white/80">
                  {isCardPreview ? "Название карты" : "Название инструмента"}
                </p>
                {accountType ? (
                  <span title={PAYMENT_ACCOUNT_TYPE_LABELS[accountType as PaymentAccountType]}>
                    <PaymentTypeLogo type={accountType} className="h-8 w-auto" />
                  </span>
                ) : null}
              </div>
              <p
                className={cn(
                  "mt-1 truncate text-xl font-bold",
                  !previewName && "text-white/40",
                )}
              >
                {previewName || "Новый инструмент"}
              </p>
              <p
                className={cn(
                  "mt-5 font-mono text-2xl font-semibold tracking-wide",
                  !accountId.trim() && "text-white/50",
                )}
              >
                {previewRequisites}
              </p>
              {previewCurrencyText ? (
                <p className="mt-4 text-sm font-medium text-white/90">
                  {previewCurrencyText}
                </p>
              ) : null}
            </div>

            <div>
              <Label id="account-type-label">Тип</Label>
              <div
                role="radiogroup"
                aria-labelledby="account-type-label"
                className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-5"
              >
                {PAYMENT_ACCOUNT_TYPES.map((type) => {
                  const selected = accountType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={PAYMENT_ACCOUNT_TYPE_LABELS[type]}
                      title={PAYMENT_ACCOUNT_TYPE_LABELS[type]}
                      onClick={() => selectAccountType(type)}
                      className={cn(
                        "flex h-12 items-center justify-center rounded-xl border px-2 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20",
                        selected
                          ? "border-[#CC0000] bg-[#FCE8E8] dark:border-[#CC0000] dark:bg-[#CC0000]/15"
                          : "border-input bg-transparent hover:border-gray-400 dark:hover:border-white/30",
                      )}
                    >
                      <PaymentTypeLogo type={type} className="h-8 w-auto" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="account-name">Название</Label>
                <Input
                  id="account-name"
                  value={accountName}
                  onChange={(event) => setAccountName(event.target.value)}
                  placeholder="Карта Тинькофф …1234"
                  className="mt-1.5 h-11 rounded-xl"
                  required
                />
              </div>
              <div>
                <Label htmlFor="account-ref">Реквизиты (без секретов)</Label>
                <Input
                  id="account-ref"
                  value={accountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  placeholder="**** 1234 / e-mail / 0x…"
                  className="mt-1.5 h-11 rounded-xl"
                />
              </div>
            </div>

            <div>
              <Label id="account-currencies-label">Валюты</Label>
              {accountType ? (
                <div
                  role="group"
                  aria-labelledby="account-currencies-label"
                  className={cn("mt-1.5 grid gap-2", currencyGridClass)}
                >
                  {availableCurrencyOptions.map((currencyOption) => {
                    const selected = selectedCurrencies.includes(currencyOption.code);
                    return (
                      <button
                        key={currencyOption.code}
                        type="button"
                        aria-pressed={selected}
                        title={currencyOption.label || currencyOption.code}
                        onClick={() => toggleCurrency(currencyOption.code)}
                        className={cn(
                          "inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20",
                          selected
                            ? "border-[#CC0000] bg-[#FCE8E8] font-semibold text-[#CC0000] dark:border-[#CC0000] dark:bg-[#CC0000]/15 dark:text-red-300"
                            : "border-input text-gray-600 hover:border-gray-400 dark:text-gray-300",
                        )}
                      >
                        <span className="text-base font-semibold">{currencyOption.symbol}</span>
                        <span>{currencyOption.code}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                  Сначала выберите тип инструмента
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="account-comment">Комментарий</Label>
              <Input
                id="account-comment"
                value={accountComment}
                onChange={(event) => setAccountComment(event.target.value)}
                placeholder="Необязательно"
                className="mt-1.5 h-11 rounded-xl"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(event) => setIsEnabled(event.target.checked)}
                  className="size-4 accent-[#CC0000]"
                />
                Включён
              </label>
              <div className="flex items-center gap-2">
                {editingAccountId ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={closeAccountDialog}
                    className="h-10 rounded-xl border-gray-300 px-4 dark:border-white/15"
                  >
                    Отмена
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  disabled={saving}
                  className="h-10 rounded-xl bg-[#CC0000] px-5 text-sm font-semibold text-white hover:bg-[#A80000]"
                >
                  {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                  {editingAccountId ? "Сохранить изменения" : "Добавить инструмент"}
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}
