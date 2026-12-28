"use client";

// Платёжные инструменты (карты, PayPal, криптокошельки): балансы по валютам,
// пополнения и корректировки. Для RUB-пополнений действует правило Freedom:
// первое пополнение месяца ≤ 25 000 ₽ — без надбавки, остальные — +1%.

import { useCallback, useEffect, useRef, useState } from "react";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPageHeader, AdminShell } from "@/components/admin-shell";
import { PaymentTypeLogo } from "@/components/card-network-logos";
import { PaymentInstrumentCardVisual } from "@/components/payment-instrument-card";
import type { PaymentAccountView } from "@/lib/admin-types";
import {
  accountCurrencies,
  accountTypeLabel,
  accountTypeOf,
  maskRequisites,
  paymentAccountCardImageSrc,
  referencePaymentCardImage,
} from "@/lib/payment-account-ui";
import {
  PAYMENT_ACCOUNT_TYPES,
  PAYMENT_ACCOUNT_TYPE_CURRENCIES,
  PAYMENT_ACCOUNT_TYPE_LABELS,
  PAYMENT_CURRENCY_OPTIONS,
  type PaymentAccountType,
} from "@/lib/purchase-ui";
import {
  ERROR_BANNER_CLASS,
  RED_PILL_BUTTON_CLASS,
  SELECT_CLASS,
  SUCCESS_BANNER_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";
import { GripVertical, Loader2, MoreVertical, Plus } from "lucide-react";

function today(): string {
  return new Date().toISOString().slice(0, 10);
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
  const [linkedAccountId, setLinkedAccountId] = useState("");
  const [cardImageFile, setCardImageFile] = useState<File | null>(null);
  const [cardImagePreview, setCardImagePreview] = useState<string | null>(null);
  const [existingCardImage, setExistingCardImage] = useState("");
  const [removeCardImage, setRemoveCardImage] = useState(false);
  const [imageInputKey, setImageInputKey] = useState(0);

  const [menuOpenAccountId, setMenuOpenAccountId] = useState<string | null>(null);
  const [draggedAccountId, setDraggedAccountId] = useState<string | null>(null);
  const [dragOverAccountId, setDragOverAccountId] = useState<string | null>(null);
  const dragAccountIdRef = useRef<string | null>(null);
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

  // Ошибка прошлой попытки сохранения не должна висеть при исправлении полей.
  useEffect(() => {
    if (accountDialogOpen) setError(null);
  }, [
    accountDialogOpen,
    accountName,
    accountId,
    accountComment,
    accountType,
    selectedCurrencies,
    linkedAccountId,
    isEnabled,
  ]);

  const resetAccountForm = () => {
    setEditingAccountId(null);
    setAccountName("");
    setAccountType("visa");
    setAccountId("");
    setSelectedCurrencies(["USD"]);
    setIsEnabled(true);
    setAccountComment("");
    setLinkedAccountId("");
    setCardImageFile(null);
    setCardImagePreview(null);
    setExistingCardImage("");
    setRemoveCardImage(false);
    setImageInputKey((value) => value + 1);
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
    setLinkedAccountId(account.kind === "paypal" ? (account.linkedAccountId ?? "") : "");
    setExistingCardImage(account.cardImage ?? "");
    setCardImageFile(null);
    setCardImagePreview(null);
    setRemoveCardImage(false);
    setImageInputKey((value) => value + 1);
    setAccountDialogOpen(true);
  };

  const handleCardImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Поддерживаются картинки PNG, JPEG или WebP");
      event.target.value = "";
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError("Картинка больше 3 МБ");
      event.target.value = "";
      return;
    }
    setError(null);
    setCardImageFile(file);
    setRemoveCardImage(false);
    const reader = new FileReader();
    reader.onload = () => {
      setCardImagePreview(typeof reader.result === "string" ? reader.result : null);
    };
    reader.readAsDataURL(file);
  };

  const clearCardImage = () => {
    setCardImageFile(null);
    setCardImagePreview(null);
    setRemoveCardImage(true);
    setImageInputKey((value) => value + 1);
  };

  const selectAccountType = (nextType: PaymentAccountType) => {
    setAccountType(nextType);
    if (nextType !== "paypal") setLinkedAccountId("");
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
          linkedAccountId: accountType === "paypal" && linkedAccountId ? linkedAccountId : null,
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
    const savedData = (await response.json().catch(() => null)) as {
      account?: { id?: string };
    } | null;
    const savedId = savedData?.account?.id ?? editingAccountId;
    let imageError: string | null = null;
    if (savedId && cardImageFile) {
      const formData = new FormData();
      formData.append("file", cardImageFile);
      const imageResponse = await fetch(`/api/admin/payment-accounts/${savedId}/image`, {
        method: "POST",
        body: formData,
      }).catch(() => null);
      if (!imageResponse?.ok) {
        const data = (await imageResponse?.json().catch(() => null)) as { error?: string } | null;
        imageError = data?.error ?? "Не удалось загрузить картинку";
      }
    } else if (savedId && removeCardImage && editingAccountId) {
      await fetch(`/api/admin/payment-accounts/${savedId}/image`, {
        method: "DELETE",
      }).catch(() => null);
    }
    if (imageError) {
      setError(`Инструмент сохранён, но картинку загрузить не удалось: ${imageError}`);
    } else {
      setNotice("Платёжный инструмент сохранён");
    }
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

  const handleCardDragStart = (
    event: React.DragEvent<HTMLDivElement>,
    accountId: string,
  ) => {
    dragAccountIdRef.current = accountId;
    setDraggedAccountId(accountId);
    setDragOverAccountId(null);
    setMenuOpenAccountId(null);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", accountId);
  };

  const handleCardDragOver = (
    event: React.DragEvent<HTMLDivElement>,
    accountId: string,
  ) => {
    if (!dragAccountIdRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDragOverAccountId((current) => (current === accountId ? current : accountId));
  };

  const handleCardDragLeave = (
    event: React.DragEvent<HTMLDivElement>,
    accountId: string,
  ) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragOverAccountId((current) => (current === accountId ? null : current));
    }
  };

  const handleCardDragEnd = () => {
    dragAccountIdRef.current = null;
    setDraggedAccountId(null);
    setDragOverAccountId(null);
  };

  const handleCardDrop = async (
    event: React.DragEvent<HTMLDivElement>,
    targetId: string,
  ) => {
    event.preventDefault();
    const draggedId = dragAccountIdRef.current;
    dragAccountIdRef.current = null;
    setDraggedAccountId(null);
    setDragOverAccountId(null);
    if (!draggedId || draggedId === targetId || !accounts) return;
    const from = accounts.findIndex((account) => account.id === draggedId);
    const to = accounts.findIndex((account) => account.id === targetId);
    if (from < 0 || to < 0) return;
    const next = [...accounts];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setAccounts(next);
    setError(null);
    setNotice(null);
    const response = await fetch("/api/admin/payment-accounts/reorder", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: next.map((account) => account.id) }),
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить порядок инструментов");
      load();
      return;
    }
    setNotice("Порядок инструментов сохранён");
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
  const previewName = accountName.trim();
  const previewRequisites = maskRequisites(accountId) || "•••• ••••";
  const existingCardImageUrl =
    editingAccountId && existingCardImage && !removeCardImage
      ? `/api/admin/payment-accounts/${editingAccountId}/image?v=${encodeURIComponent(existingCardImage)}`
      : null;
  const previewCardImage =
    cardImagePreview || existingCardImageUrl || referencePaymentCardImage(accountType);
  const editingAccount = accounts?.find((account) => account.id === editingAccountId);
  const linkedCardOptions = (accounts ?? []).filter(
    (account) => account.kind === "card" && account.id !== editingAccountId,
  );
  const previewLinkedAccount =
    accountType === "paypal" && linkedAccountId
      ? ((accounts ?? []).find((account) => account.id === linkedAccountId) ?? null)
      : null;
  const previewLinkedRequisites = previewLinkedAccount
    ? maskRequisites(previewLinkedAccount.accountId)
    : "";
  const linkedAccountBalances = previewLinkedAccount
    ? (previewLinkedAccount.balances ??
      accountCurrencies(previewLinkedAccount).map((currency) => ({
        currency,
        amount:
          Math.round(
            (previewLinkedAccount.transactions ?? [])
              .filter((transaction) => transaction.currency === currency)
              .reduce((sum, transaction) => sum + transaction.amount, 0) * 100,
          ) / 100,
      })))
    : null;
  const previewBalances =
    linkedAccountBalances ??
    selectedCurrencies.map((currency) => {
      const existing = editingAccount?.balances?.find((balance) => balance.currency === currency);
      if (existing) return existing;
      const amount = (editingAccount?.transactions ?? [])
        .filter((transaction) => transaction.currency === currency)
        .reduce((sum, transaction) => sum + transaction.amount, 0);
      return { currency, amount: Math.round(amount * 100) / 100 };
    });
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

      {error && !accountDialogOpen ? (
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
          <p className="hidden items-center gap-1 text-xs text-gray-500 sm:flex dark:text-gray-400">
            <GripVertical className="size-3.5" aria-hidden="true" />
            Перетаскивайте карточки, чтобы изменить порядок
          </p>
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
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="aspect-[1.586/1] w-full rounded-2xl" />
            ))}
          </div>
        ) : accounts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-300 px-4 py-10 text-center text-sm text-gray-500 dark:border-white/15 dark:text-gray-400">
            Инструментов нет. Нажмите «Добавить инструмент», чтобы создать первый.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {accounts.map((account) => {
              const type = accountTypeOf(account);
              const label = accountTypeLabel(account);
              const requisites = maskRequisites(account.accountId);
              const linkedAccount =
                type === "paypal" && account.linkedAccountId
                  ? ((accounts ?? []).find((item) => item.id === account.linkedAccountId) ?? null)
                  : null;
              const transactions = account.transactions ?? [];
              const ownBalances =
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
              const balances = linkedAccount
                ? (linkedAccount.balances ??
                  accountCurrencies(linkedAccount).map((currency) => ({
                    currency,
                    amount:
                      Math.round(
                        (linkedAccount.transactions ?? [])
                          .filter((transaction) => transaction.currency === currency)
                          .reduce((sum, transaction) => sum + transaction.amount, 0) * 100,
                      ) / 100,
                  })))
                : ownBalances;
              const linkedRequisites = linkedAccount
                ? maskRequisites(linkedAccount.accountId)
                : "";
              const nameHref = linkedAccount
                ? `/payments/${linkedAccount.id}?badge=paypal`
                : `/payments/${account.id}`;
              const menuOpen = menuOpenAccountId === account.id;
              return (
                <div
                  key={account.id}
                  data-payment-card={account.id}
                  draggable
                  onDragStart={(event) => handleCardDragStart(event, account.id)}
                  onDragOver={(event) => handleCardDragOver(event, account.id)}
                  onDragLeave={(event) => handleCardDragLeave(event, account.id)}
                  onDrop={(event) => void handleCardDrop(event, account.id)}
                  onDragEnd={handleCardDragEnd}
                  className={cn(
                    "cursor-grab transition-all active:cursor-grabbing",
                    draggedAccountId === account.id
                      ? "opacity-50"
                      : "hover:-translate-y-0.5",
                    dragOverAccountId === account.id &&
                      draggedAccountId !== account.id &&
                      "scale-[1.02] rounded-2xl ring-2 ring-[#CC0000]/70",
                  )}
                >
                  <PaymentInstrumentCardVisual
                    name={account.name}
                    nameHref={nameHref}
                    type={type}
                    typeLabel={label}
                    requisites={requisites}
                    linkedRequisites={linkedRequisites}
                    comment={account.comment}
                    imageSrc={paymentAccountCardImageSrc(account)}
                    balances={balances}
                    isEnabled={account.isEnabled}
                    actions={
                      <Popover
                        open={menuOpen}
                        onOpenChange={(open) => setMenuOpenAccountId(open ? account.id : null)}
                      >
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Действия: ${account.name}`}
                            title="Действия"
                            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                          >
                            <MoreVertical className="size-4" aria-hidden="true" />
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="z-[60] w-44 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenAccountId(null);
                              openOperation(account, "topup");
                            }}
                            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/10"
                          >
                            Пополнить
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenAccountId(null);
                              openOperation(account, "adjustment");
                            }}
                            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/10"
                          >
                            Скорректировать
                          </button>
                          <div className="my-1 border-t border-gray-100 dark:border-white/10" />
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenAccountId(null);
                              startEditAccount(account);
                            }}
                            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/10"
                          >
                            Изменить
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenAccountId(null);
                              void removeAccount(account);
                            }}
                            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-[#CC0000] transition-colors hover:bg-[#FCE8E8] dark:text-[#ff6b6b] dark:hover:bg-[#CC0000]/15"
                          >
                            Удалить
                          </button>
                        </PopoverContent>
                      </Popover>
                    }
                  />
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

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_160px] sm:items-start">
              <div className="grid gap-3">
                <PaymentInstrumentCardVisual
                  name={previewName || "Новый инструмент"}
                  type={accountType}
                  typeLabel={accountType ? PAYMENT_ACCOUNT_TYPE_LABELS[accountType as PaymentAccountType] : "Тип инструмента"}
                  requisites={previewRequisites}
                  linkedRequisites={previewLinkedRequisites}
                  imageSrc={previewCardImage}
                  balances={previewBalances}
                  isEnabled={isEnabled}
                  nameMuted={!previewName}
                  requisitesMuted={!accountId.trim()}
                />

                <div>
                  <Label htmlFor="account-image">Картинка карты</Label>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Input
                      key={imageInputKey}
                      id="account-image"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleCardImageChange}
                      className="h-10 w-auto min-w-0 max-w-full flex-1 cursor-pointer rounded-xl text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium dark:file:bg-white/10"
                    />
                    {cardImagePreview || (existingCardImage && !removeCardImage) ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={clearCardImage}
                        className="h-9 rounded-lg px-3 text-xs text-gray-500 hover:text-gray-900 dark:hover:text-gray-100"
                      >
                        Вернуть стандартную
                      </Button>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    PNG, JPEG или WebP до 3 МБ. Без своей картинки показывается референс типа.
                  </p>
                </div>
              </div>

              <div>
                <Label id="account-type-label">Тип</Label>
                <div
                  role="radiogroup"
                  aria-labelledby="account-type-label"
                  className="mt-1.5 flex flex-col gap-2"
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
                          "flex h-11 w-full items-center justify-center rounded-xl border px-2 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20",
                          selected
                            ? "border-[#CC0000] bg-[#FCE8E8] dark:border-[#CC0000] dark:bg-[#CC0000]/15"
                            : "border-input bg-transparent hover:border-gray-400 dark:hover:border-white/30",
                        )}
                      >
                        <PaymentTypeLogo type={type} className="h-7 w-auto" />
                      </button>
                    );
                  })}
                </div>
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

              {accountType === "paypal" ? (
                <div>
                  <Label htmlFor="account-linked-card">Связанная карта</Label>
                  <select
                    id="account-linked-card"
                    value={linkedAccountId}
                    onChange={(event) => setLinkedAccountId(event.target.value)}
                    className={`mt-1.5 ${SELECT_CLASS}`}
                  >
                    <option value="">Без связанной карты</option>
                    {linkedCardOptions.map((card) => {
                      const cardNumber = maskRequisites(card.accountId);
                      return (
                        <option key={card.id} value={card.id}>
                          {card.name}
                          {cardNumber ? ` — ${cardNumber}` : ""}
                        </option>
                      );
                    })}
                  </select>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    Номер и баланс карты показываются на PayPal; оплаты PayPal попадут в
                    историю карты с бейджем PayPal.
                  </p>
                </div>
              ) : null}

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
                Активно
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
