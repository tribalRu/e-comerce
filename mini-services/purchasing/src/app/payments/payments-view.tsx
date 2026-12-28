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
import { CardNetworkLogo } from "@/components/card-network-logos";
import { formatDate } from "@/lib/admin-theme";
import type { ExchangeRateView, PaymentAccountView } from "@/lib/admin-types";
import {
  CARD_CURRENCIES,
  CARD_NETWORKS,
  CARD_NETWORK_LABELS,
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
import { cn } from "@/lib/utils";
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
  const [cardNetwork, setCardNetwork] = useState("");
  const [accountId, setAccountId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [cardCurrencies, setCardCurrencies] = useState<string[]>(["USD"]);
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
    setCardNetwork("");
    setAccountId("");
    setCurrency("USD");
    setCardCurrencies(["USD"]);
    setIsEnabled(true);
    setAccountComment("");
  };

  const startEditAccount = (account: PaymentAccountView) => {
    const storedCurrencies = (account.currencies || account.currency)
      .split(",")
      .map((value) => value.trim().toUpperCase())
      .filter(Boolean);
    setEditingAccountId(account.id);
    setAccountName(account.name);
    setAccountKind(account.kind);
    setCardNetwork(account.cardNetwork ?? "");
    setAccountId(account.accountId);
    setCurrency(account.currency || storedCurrencies[0] || "USD");
    setCardCurrencies(
      storedCurrencies.length > 0 ? [...new Set(storedCurrencies)] : ["USD"],
    );
    setIsEnabled(account.isEnabled);
    setAccountComment(account.comment);
  };

  const toggleCardCurrency = (code: string) => {
    setCardCurrencies((current) => {
      if (current.includes(code)) return current.filter((item) => item !== code);
      return CARD_CURRENCIES.map((item) => item.code).filter(
        (item) => item === code || current.includes(item),
      );
    });
  };

  const handleAccountKindChange = (value: string) => {
    setAccountKind(value);
    if (value === "card") {
      const code = currency.trim().toUpperCase();
      if (
        code &&
        cardCurrencies.length === 1 &&
        cardCurrencies[0] !== code &&
        CARD_CURRENCIES.some((item) => item.code === code)
      ) {
        setCardCurrencies([code]);
      }
    } else if (cardCurrencies.length > 0) {
      setCurrency(cardCurrencies[0]);
    }
  };

  const saveAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const isCard = accountKind === "card";
    const selectedCurrencies = isCard
      ? cardCurrencies
      : [currency.trim().toUpperCase() || "USD"];
    if (isCard && !cardNetwork) {
      setError("Выберите платёжную систему Visa или MasterCard");
      return;
    }
    if (isCard && selectedCurrencies.length === 0) {
      setError("Выберите хотя бы одну валюту");
      return;
    }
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
          cardNetwork: isCard ? cardNetwork : "",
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
            <div className={accountKind === "card" ? "lg:col-span-2" : undefined}>
              <Label htmlFor="account-kind">Способ</Label>
              <select
                id="account-kind"
                value={accountKind}
                onChange={(event) => handleAccountKindChange(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {PAYMENT_METHOD_LABELS[method]}
                  </option>
                ))}
              </select>
            </div>

            {accountKind === "card" ? (
              <>
                <div className="lg:col-span-2">
                  <Label id="account-network-label">Платёжная система</Label>
                  <div
                    role="radiogroup"
                    aria-labelledby="account-network-label"
                    className="mt-1.5 grid grid-cols-2 gap-2"
                  >
                    {CARD_NETWORKS.map((network) => {
                      const selected = cardNetwork === network;
                      return (
                        <button
                          key={network}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={CARD_NETWORK_LABELS[network]}
                          onClick={() => setCardNetwork(network)}
                          className={cn(
                            "flex h-12 items-center justify-center gap-2 rounded-lg border px-3 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20",
                            selected
                              ? "border-[#CC0000] bg-[#FCE8E8] text-[#CC0000] dark:border-[#CC0000] dark:bg-[#CC0000]/15 dark:text-red-300"
                              : "border-input bg-transparent text-gray-700 hover:border-gray-400 dark:text-gray-200",
                          )}
                        >
                          <CardNetworkLogo network={network} className="h-8 w-auto" />
                          <span className="text-sm font-medium">
                            {CARD_NETWORK_LABELS[network]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-2">
                  <Label id="account-currencies-label">Валюты карты</Label>
                  <div
                    role="group"
                    aria-labelledby="account-currencies-label"
                    className="mt-1.5 flex flex-wrap gap-2"
                  >
                    {CARD_CURRENCIES.map((currencyOption) => {
                      const selected = cardCurrencies.includes(currencyOption.code);
                      return (
                        <button
                          key={currencyOption.code}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleCardCurrency(currencyOption.code)}
                          className={cn(
                            "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20",
                            selected
                              ? "border-[#CC0000] bg-[#FCE8E8] font-semibold text-[#CC0000] dark:border-[#CC0000] dark:bg-[#CC0000]/15 dark:text-red-300"
                              : "border-input text-gray-600 hover:border-gray-400 dark:text-gray-300",
                          )}
                        >
                          <span className="text-base font-semibold">{currencyOption.symbol}</span>
                          <span>{currencyOption.label}</span>
                          <span className="text-xs opacity-70">{currencyOption.code}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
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
            )}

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
                    <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                      <span className="inline-flex items-center gap-2">
                        {PAYMENT_METHOD_LABELS[account.kind] ?? account.kind}
                        {account.kind === "card" && account.cardNetwork ? (
                          <CardNetworkLogo
                            network={account.cardNetwork}
                            className="h-6 w-auto"
                          />
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                      {account.accountId || "—"}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {(account.currencies || account.currency)
                          .split(",")
                          .map((value) => value.trim())
                          .filter(Boolean)
                          .map((code) => (
                            <span
                              key={code}
                              className="inline-flex rounded-md border border-gray-200 px-1.5 py-0.5 text-xs font-semibold text-gray-700 dark:border-white/15 dark:text-gray-200"
                            >
                              {code}
                            </span>
                          ))}
                      </div>
                    </TableCell>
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
