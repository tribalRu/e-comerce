"use client";

// Платёжные инструменты (карты, PayPal, криптокошельки): балансы по валютам,
// пополнения и корректировки. Для RUB-пополнений действует правило Freedom:
// первое пополнение месяца ≤ 25 000 ₽ — без надбавки, остальные — +1%.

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
import type { PaymentAccountView } from "@/lib/admin-types";
import {
  PAYMENT_ACCOUNT_TYPES,
  PAYMENT_ACCOUNT_TYPE_CURRENCIES,
  PAYMENT_ACCOUNT_TYPE_LABELS,
  PAYMENT_CURRENCY_OPTIONS,
  PAYMENT_METHOD_LABELS,
  type PaymentAccountType,
} from "@/lib/purchase-ui";
import {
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

function formatAmount(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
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

  const [expandedHistoryAccounts, setExpandedHistoryAccounts] = useState<Set<string>>(
    new Set(),
  );
  const [operationAccount, setOperationAccount] = useState<PaymentAccountView | null>(null);
  const [operationMode, setOperationMode] = useState<"topup" | "adjustment">("topup");
  const [operationDate, setOperationDate] = useState(today());
  const [operationCurrency, setOperationCurrency] = useState("");
  const [operationAmount, setOperationAmount] = useState("");
  const [operationRate, setOperationRate] = useState("");
  const [operationSaving, setOperationSaving] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    fetch("/api/admin/payment-accounts", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("accounts"))))
      .then((accountData: { accounts: PaymentAccountView[] }) => {
        setAccounts(accountData.accounts);
      })
      .catch(() => {
        setError("Не удалось загрузить платёжные инструменты");
        setAccounts([]);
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

  const toggleHistory = (accountId: string) => {
    setExpandedHistoryAccounts((current) => {
      const next = new Set(current);
      if (next.has(accountId)) next.delete(accountId);
      else next.add(accountId);
      return next;
    });
  };

  const openOperation = (account: PaymentAccountView, mode: "topup" | "adjustment") => {
    setError(null);
    setOperationError(null);
    const currencies = accountCurrencies(account);
    const initialCurrency = currencies[0] ?? account.currency;
    const lastRate = account.transactions?.find(
      (transaction) => transaction.currency === initialCurrency && transaction.rate !== null,
    )?.rate;
    setOperationAccount(account);
    setOperationMode(mode);
    setOperationDate(today());
    setOperationCurrency(initialCurrency);
    setOperationAmount("");
    setOperationRate(
      mode === "topup" && initialCurrency !== "RUB" && lastRate !== null && lastRate !== undefined
        ? String(lastRate)
        : "",
    );
  };

  const changeOperationCurrency = (code: string) => {
    setOperationCurrency(code);
    const lastRate = operationAccount?.transactions?.find(
      (transaction) => transaction.currency === code && transaction.rate !== null,
    )?.rate;
    setOperationRate(
      code !== "RUB" && lastRate !== null && lastRate !== undefined ? String(lastRate) : "",
    );
  };

  const saveOperation = async (event: React.FormEvent) => {
    event.preventDefault();
    setOperationError(null);
    if (!operationAccount) return;

    const amount = Number(operationAmount.replace(",", "."));
    if (!Number.isFinite(amount)) {
      setOperationError("Введите корректную сумму");
      return;
    }
    if (operationMode === "topup" && amount <= 0) {
      setOperationError("Сумма пополнения должна быть больше нуля");
      return;
    }
    if (operationMode === "adjustment" && amount === 0) {
      setOperationError("Сумма корректировки не может быть нулевой");
      return;
    }
    let rateValue: number | undefined;
    if (operationMode === "topup" && operationCurrency !== "RUB") {
      rateValue = Number(operationRate.replace(",", "."));
      if (!Number.isFinite(rateValue) || rateValue <= 0) {
        setOperationError("Укажите курс валюты");
        return;
      }
    }

    setOperationSaving(true);
    const response = await fetch(
      `/api/admin/payment-accounts/${operationAccount.id}/transactions`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: operationMode,
          amount,
          currency: operationCurrency,
          ...(rateValue !== undefined ? { rate: rateValue } : {}),
          occurredAt: operationDate,
        }),
      },
    ).catch(() => null);
    setOperationSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setOperationError(data?.error ?? "Не удалось сохранить операцию");
      return;
    }
    setNotice(operationMode === "topup" ? "Баланс пополнен" : "Баланс скорректирован");
    setExpandedHistoryAccounts((current) => new Set(current).add(operationAccount.id));
    setOperationAccount(null);
    load();
  };

  const operationCurrencies = operationAccount ? accountCurrencies(operationAccount) : [];
  const operationIsRubTopup =
    operationMode === "topup" && operationCurrency === "RUB";
  const operationMonthKey = operationDate.slice(0, 7);
  const operationExistingRubTopups =
    operationAccount?.transactions?.filter(
      (transaction) =>
        transaction.type === "topup" &&
        transaction.currency === "RUB" &&
        transaction.occurredAt.slice(0, 7) === operationMonthKey,
    ).length ?? 0;
  const operationAmountNumber = Number(operationAmount.replace(",", "."));
  const operationRubMarkup =
    operationIsRubTopup &&
    (operationExistingRubTopups > 0 ||
      (Number.isFinite(operationAmountNumber) && operationAmountNumber > 25000));
  const operationRubReason =
    operationExistingRubTopups > 0
      ? "В этом месяце уже было пополнение — действует надбавка +1%."
      : Number.isFinite(operationAmountNumber) && operationAmountNumber > 25000
        ? "Первое пополнение месяца больше 25 000 ₽ — действует надбавка +1%."
        : "Первое пополнение месяца до 25 000 ₽ — курс без надбавки.";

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
        title="Платежи"
        description="Платёжные инструменты, балансы и операции по ним"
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
              <Skeleton key={index} className="h-36 w-full rounded-2xl" />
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
              const transactions = account.transactions ?? [];
              const balances =
                account.balances ??
                accountCurrencies(account).map((currency) => ({
                  currency,
                  amount:
                    Math.round(
                      transactions
                        .filter((transaction) => transaction.currency === currency)
                        .reduce((sum, transaction) => sum + transaction.amount, 0) * 100,
                    ) / 100,
                }));
              const showHistory = expandedHistoryAccounts.has(account.id);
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

                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    {balances.map((balance) => (
                      <span
                        key={balance.currency}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-2.5 py-1.5 text-xs text-gray-700 dark:bg-white/10 dark:text-gray-200"
                      >
                        <span className="font-semibold">{balance.currency}</span>
                        <span
                          className={cn(
                            "font-medium",
                            balance.amount < 0 && "text-[#CC0000] dark:text-red-400",
                          )}
                        >
                          {formatAmount(balance.amount)}
                        </span>
                      </span>
                    ))}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openOperation(account, "topup")}
                        className="h-10 rounded-lg bg-[#CC0000] px-4 text-sm font-semibold text-white hover:bg-[#A80000]"
                      >
                        Пополнить
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openOperation(account, "adjustment")}
                        className="h-10 rounded-lg border-gray-300 px-4 text-sm font-medium dark:border-white/15"
                      >
                        Скорректировать
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => toggleHistory(account.id)}
                        className="h-10 rounded-lg border-gray-300 px-3 text-sm font-medium dark:border-white/15"
                      >
                        {showHistory ? "Скрыть историю" : `История (${transactions.length})`}
                      </Button>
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

                  {showHistory ? (
                    <div className="mt-4 border-t border-gray-200 pt-4 dark:border-white/10">
                      <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                        История операций
                      </h3>
                      {transactions.length === 0 ? (
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          Операций пока нет.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow className="border-gray-100 hover:bg-transparent dark:border-white/10">
                                <TableHead>Дата</TableHead>
                                <TableHead>Операция</TableHead>
                                <TableHead>Сумма</TableHead>
                                <TableHead>Валюта</TableHead>
                                <TableHead>Курс</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {transactions.map((transaction) => (
                                <TableRow
                                  key={transaction.id}
                                  className="border-gray-100 dark:border-white/10"
                                >
                                  <TableCell className="whitespace-nowrap text-sm text-gray-700 dark:text-gray-300">
                                    {formatDate(transaction.occurredAt)}
                                  </TableCell>
                                  <TableCell className="text-sm">
                                    <span
                                      className={cn(
                                        "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none",
                                        transaction.type === "topup"
                                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                          : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
                                      )}
                                    >
                                      {transaction.type === "topup"
                                        ? "Пополнение"
                                        : "Корректировка"}
                                    </span>
                                  </TableCell>
                                  <TableCell
                                    className={cn(
                                      "whitespace-nowrap text-sm font-medium",
                                      transaction.amount < 0
                                        ? "text-[#CC0000] dark:text-red-400"
                                        : "text-emerald-600 dark:text-emerald-400",
                                    )}
                                  >
                                    {transaction.amount > 0 ? "+" : ""}
                                    {formatAmount(transaction.amount)}
                                  </TableCell>
                                  <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                                    {transaction.currency}
                                  </TableCell>
                                  <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                                    {transaction.rate !== null ? (
                                      `${formatRate(transaction.rate)} ₽`
                                    ) : transaction.type === "topup" &&
                                      transaction.currency === "RUB" &&
                                      transaction.isSubsequent ? (
                                      <span className="inline-flex items-center gap-1.5">
                                        <span>—</span>
                                        <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold leading-none text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                                          +1%
                                        </span>
                                      </span>
                                    ) : (
                                      "—"
                                    )}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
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
      <Dialog
        open={operationAccount !== null}
        onOpenChange={(open) => (!open ? setOperationAccount(null) : null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {operationMode === "topup" ? "Пополнить баланс" : "Корректировка баланса"}
            </DialogTitle>
            <DialogDescription>{operationAccount?.name}</DialogDescription>
          </DialogHeader>

          <form
            id="account-operation-form"
            onSubmit={(event) => void saveOperation(event)}
            className="grid gap-3"
          >
            {operationError ? (
              <div role="alert" className={ERROR_BANNER_CLASS}>
                {operationError}
              </div>
            ) : null}

            <div>
              <Label htmlFor="operation-date">Дата</Label>
              <Input
                id="operation-date"
                type="date"
                value={operationDate}
                onChange={(event) => setOperationDate(event.target.value)}
                className="mt-1.5 h-10 rounded-xl"
                required
              />
            </div>

            <div>
              <Label htmlFor="operation-currency">Валюта</Label>
              <select
                id="operation-currency"
                value={operationCurrency}
                onChange={(event) => changeOperationCurrency(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                {operationCurrencies.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Label htmlFor="operation-amount">
                {operationMode === "topup" ? "Сумма пополнения" : "Сумма корректировки"}
              </Label>
              <Input
                id="operation-amount"
                value={operationAmount}
                onChange={(event) => setOperationAmount(event.target.value)}
                inputMode="decimal"
                className="mt-1.5 h-10 rounded-xl"
                required
              />
            </div>

            {operationMode === "adjustment" ? (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Положительная сумма увеличит баланс, отрицательная — спишет часть.
              </p>
            ) : null}

            {operationMode === "topup" && operationCurrency !== "RUB" ? (
              <div>
                <Label htmlFor="operation-rate">Курс, ₽ за 1 {operationCurrency}</Label>
                <Input
                  id="operation-rate"
                  value={operationRate}
                  onChange={(event) => setOperationRate(event.target.value)}
                  inputMode="decimal"
                  className="mt-1.5 h-10 rounded-xl"
                  required
                />
              </div>
            ) : null}

            {operationIsRubTopup ? (
              <div
                className={cn(
                  "rounded-xl border px-3 py-2.5 text-sm",
                  operationRubMarkup
                    ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200",
                )}
              >
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={operationRubMarkup}
                    readOnly
                    className="mt-0.5 size-4 accent-amber-500"
                  />
                  <span>
                    <span className="font-semibold">
                      {operationRubMarkup ? "Курс +1% к списанию" : "Без надбавки к курсу"}
                    </span>
                    <span className="mt-0.5 block text-xs opacity-80">
                      {operationRubReason}
                    </span>
                  </span>
                </label>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOperationAccount(null)}
                className="h-10 rounded-xl border-gray-300 px-4 dark:border-white/15"
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={operationSaving}
                className="h-10 rounded-xl bg-[#CC0000] px-4 text-sm font-semibold text-white hover:bg-[#A80000]"
              >
                {operationSaving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                {operationMode === "topup" ? "Пополнить" : "Скорректировать"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}
