"use client";

// Карточка заказа поставщику: сведения, позиции, смена статуса, платежи,
// приёмка на склад и отслеживание отправок.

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
import { PaymentDetailsModal } from "@/components/payment-details-modal";
import {
  formatDate,
  formatDateTime,
  formatUSD,
} from "@/lib/admin-theme";
import type {
  PaymentAccountView,
  PurchaseOrderView,
  WarehouseView,
} from "@/lib/admin-types";
import {
  EXCHANGE_RATE_SOURCE_LABELS,
  ORDER_STATUSES,
  ORDER_STATUS_CLASSES,
  ORDER_STATUS_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  SHIPMENT_STATUSES,
  SHIPMENT_STATUS_CLASSES,
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_TYPES,
  SHIPMENT_TYPE_LABELS,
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

interface ReceiveItemForm {
  itemId: string;
  name: string;
  received: number;
  ordered: number;
  add: string;
}

function toIsoDate(value: string): string | undefined {
  return value ? new Date(`${value}T00:00:00`).toISOString() : undefined;
}

function formatOrderAmount(amount: number, currency: string): string {
  const code = currency.trim().toUpperCase();
  if (!code || code === "USD") return formatUSD(amount);
  return `${new Intl.NumberFormat("ru-RU").format(amount)} ${code}`;
}

export function OrderDetailView({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<PurchaseOrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [accounts, setAccounts] = useState<PaymentAccountView[]>([]);

  const [status, setStatus] = useState("draft");
  const [statusExpectedAt, setStatusExpectedAt] = useState("");
  const [statusComment, setStatusComment] = useState("");

  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("card");
  const [payAccountId, setPayAccountId] = useState("");
  const [payAccountName, setPayAccountName] = useState("");
  const [payAccountRef, setPayAccountRef] = useState("");
  const [payTransactionId, setPayTransactionId] = useState("");
  const [payComment, setPayComment] = useState("");

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState("");
  const [paymentRate, setPaymentRate] = useState("");
  const [paymentSource, setPaymentSource] = useState("manual");
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [receiveWarehouseId, setReceiveWarehouseId] = useState("");
  const [receiveNote, setReceiveNote] = useState("");
  const [receiveItems, setReceiveItems] = useState<ReceiveItemForm[]>([]);

  const [trackType, setTrackType] = useState("supplier");
  const [trackNumber, setTrackNumber] = useState("");
  const [trackCarrier, setTrackCarrier] = useState("");
  const [trackStatus, setTrackStatus] = useState("pending");
  const [trackSentAt, setTrackSentAt] = useState("");
  const [trackExpectedAt, setTrackExpectedAt] = useState("");
  const [trackNotes, setTrackNotes] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/orders/${orderId}`, { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as
        | { order: PurchaseOrderView }
        | { error: string }
        | null;
      if (!response.ok || !data || !("order" in data)) {
        setError((data && "error" in data ? data.error : null) ?? "Заказ не найден");
        setOrder(null);
        return;
      }
      setError(null);
      const loaded = data.order;
      setOrder(loaded);
      setStatus(loaded.status);
      setStatusExpectedAt(loaded.expectedAt ? loaded.expectedAt.slice(0, 10) : "");
      setReceiveWarehouseId((value) => value || loaded.warehouseId || "");
      setReceiveItems(
        loaded.items.map((item) => ({
          itemId: item.id,
          name: item.name,
          received: item.receivedQuantity,
          ordered: item.quantity,
          add: String(Math.max(0, item.quantity - item.receivedQuantity)),
        })),
      );
      setPaymentDate(loaded.paidAt ? loaded.paidAt.slice(0, 10) : "");
      setPaymentRate(loaded.exchangeRate !== null ? String(loaded.exchangeRate) : "");
      setPaymentSource(loaded.exchangeRateSource ?? "manual");
    } catch {
      setError("Не удалось загрузить заказ");
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void Promise.all([
      fetch("/api/admin/warehouses", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch("/api/admin/payment-accounts", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([warehouseData, accountData]) => {
      if (warehouseData) {
        const list = (warehouseData as { warehouses: WarehouseView[] }).warehouses;
        setWarehouses(list);
        setReceiveWarehouseId((value) => value || list[0]?.id || "");
      }
      if (accountData) {
        setAccounts((accountData as { accounts: PaymentAccountView[] }).accounts);
      }
    });
  }, []);

  const updateStatus = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch(`/api/admin/orders/${orderId}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        ...(statusExpectedAt ? { expectedAt: toIsoDate(statusExpectedAt) } : {}),
        ...(statusComment.trim() ? { comment: statusComment.trim() } : {}),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось обновить статус");
      return;
    }
    setStatusComment("");
    setNotice("Статус обновлён");
    await load();
  };

  const savePaymentDetails = async () => {
    if (!order) return;
    setPaymentError(null);
    if (paymentRate.trim() !== "") {
      const rate = Number(paymentRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        setPaymentError("Укажите корректный курс");
        return;
      }
    }
    const nextStatus =
      order.status === "draft" || order.status === "ordered" ? "paid" : order.status;
    setSaving(true);
    const response = await fetch(`/api/admin/orders/${orderId}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: nextStatus,
        ...(paymentDate ? { paidAt: toIsoDate(paymentDate) } : {}),
        ...(paymentRate.trim() !== "" ? { exchangeRate: Number(paymentRate) } : {}),
        exchangeRateSource: paymentSource,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setPaymentError(data?.error ?? "Не удалось сохранить оплату");
      return;
    }
    setPaymentOpen(false);
    setNotice("Оплата сохранена");
    await load();
  };

  const chooseAccount = (id: string) => {
    setPayAccountId(id);
    const account = accounts.find((value) => value.id === id);
    setPayAccountName(account?.name ?? "");
    setPayAccountRef(account?.accountId ?? "");
    if (account && PAYMENT_METHODS.includes(account.kind as (typeof PAYMENT_METHODS)[number])) {
      setPayMethod(account.kind);
    }
  };

  const recordPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch(`/api/admin/orders/${orderId}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amountUSD: Number(payAmount),
        paymentMethod: payMethod,
        accountName: payAccountName.trim(),
        accountId: payAccountRef.trim(),
        paymentAccountId: payAccountId || null,
        transactionId: payTransactionId.trim(),
        comment: payComment.trim(),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось учесть платёж");
      return;
    }
    setPayAmount("");
    setPayTransactionId("");
    setPayComment("");
    setNotice("Платёж учтён");
    await load();
  };

  const receive = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch(`/api/admin/orders/${orderId}/receive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(receiveWarehouseId ? { warehouseId: receiveWarehouseId } : {}),
        note: receiveNote.trim(),
        items: receiveItems.map((item) => ({
          itemId: item.itemId,
          receivedQuantity: item.received + Math.max(0, Number(item.add) || 0),
        })),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось оприходовать заказ");
      return;
    }
    setReceiveNote("");
    setNotice("Приёмка сохранена");
    await load();
  };

  const saveTracking = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch(`/api/admin/orders/${orderId}/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: trackType,
        trackNumber: trackNumber.trim(),
        carrier: trackCarrier.trim(),
        status: trackStatus,
        notes: trackNotes.trim(),
        ...(trackSentAt ? { sentAt: toIsoDate(trackSentAt) } : {}),
        ...(trackExpectedAt ? { expectedAt: toIsoDate(trackExpectedAt) } : {}),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить отслеживание");
      return;
    }
    setTrackNumber("");
    setTrackCarrier("");
    setTrackNotes("");
    setNotice("Отслеживание обновлено");
    await load();
  };

  if (!order) {
    return (
      <AdminShell active="orders">
        <AdminPageHeader
          title="Заказ поставщику"
          back={{ href: "/", label: "К заказам" }}
        />
        {error ? (
          <div role="alert" className={ERROR_BANNER_CLASS}>
            {error}
          </div>
        ) : (
          <div className="grid gap-4">
            <Skeleton className="h-40 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        )}
      </AdminShell>
    );
  }

  const remaining = Math.max(0, order.totalUSD - order.paidUSD);
  const canReceive =
    order.status !== "cancelled" && order.items.some((item) => item.receivedQuantity < item.quantity);

  const infoRow = (label: string, value: React.ReactNode) => (
    <div key={label}>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-gray-900">{value}</dd>
    </div>
  );

  return (
    <AdminShell active="orders">
      <AdminPageHeader
        title={`Заказ ${order.number}`}
        description={`Создан ${formatDateTime(order.createdAt)}`}
        back={{ href: "/", label: "К заказам" }}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex rounded-full px-3 py-1.5 text-xs font-semibold leading-none",
                ORDER_STATUS_CLASSES[order.status] ?? "bg-gray-100 text-gray-600",
              )}
            >
              {ORDER_STATUS_LABELS[order.status] ?? order.status}
            </span>
            <span className="text-base font-bold text-gray-900 dark:text-gray-100">
              {formatOrderAmount(order.totalUSD, order.currency)}
            </span>
            <Button
              type="button"
              onClick={() => {
                setPaymentError(null);
                if (!paymentDate) setPaymentDate(new Date().toISOString().slice(0, 10));
                setPaymentOpen(true);
              }}
              className={`h-10 px-4 ${RED_PILL_BUTTON_CLASS}`}
            >
              Оплатить
            </Button>
          </div>
        }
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

      <section className={`${CARD_CLASS} mb-4`}>
        <h2 className="mb-4 text-base font-bold text-gray-900">Сведения о заказе</h2>
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {infoRow("Поставщик", order.supplier.name)}
          {infoRow(
            "Адрес приёма",
            order.supplierAddress
              ? `${order.supplierAddress.label ? `${order.supplierAddress.label}: ` : ""}${order.supplierAddress.address} (${order.supplierAddress.country})`
              : "—",
          )}
          {infoRow("Склад получения", order.warehouse ? order.warehouse.name : "—")}
          {infoRow(
            "Валюта и курс",
            `${order.currency}${order.exchangeRate ? ` · ${order.exchangeRate} ₽` : ""}${
              order.exchangeRateSource
                ? ` (${EXCHANGE_RATE_SOURCE_LABELS[order.exchangeRateSource] ?? order.exchangeRateSource})`
                : ""
            }`,
          )}
          {infoRow(
            "Суммы",
            `позиции ${formatUSD(order.subtotalUSD)} · доставка ${formatUSD(order.shippingUSD)} · итого ${formatUSD(order.totalUSD)} · оплачено ${formatUSD(order.paidUSD)} · остаток ${formatUSD(remaining)}`,
          )}
          {infoRow(
            "Даты",
            `предзаказ ${formatDate(order.orderedAt)} · оплата ${formatDate(order.paidAt)} · ожидается ${formatDate(order.expectedAt)} · получен ${formatDate(order.receivedAt)}`,
          )}
          {order.orderNumber ? infoRow("Заказ сайта", order.orderNumber) : null}
          {order.userId ? infoRow("Покупатель", order.userId) : null}
          {order.orderItemId ? infoRow("Позиция заказа сайта", order.orderItemId) : null}
          {order.comment ? infoRow("Комментарий", order.comment) : null}
        </dl>
      </section>

      <section className={`${CARD_CLASS} mb-4`}>
        <h2 className="mb-4 text-base font-bold text-gray-900">Позиции закупки</h2>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-gray-100 hover:bg-transparent">
                <TableHead>Коды площадок</TableHead>
                <TableHead>Товар</TableHead>
                <TableHead>Кол-во</TableHead>
                <TableHead>Получено</TableHead>
                <TableHead>Цена, USD</TableHead>
                <TableHead>Итого, USD</TableHead>
                <TableHead>Итого, ₽</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {order.items.map((item) => (
                <TableRow key={item.id} className="border-gray-100">
                  <TableCell className="max-w-[240px] break-words text-xs text-gray-500">
                    {item.sourceCodes || "—"}
                  </TableCell>
                  <TableCell className="min-w-[180px]">
                    <p className="text-sm text-gray-900">{item.name}</p>
                    {item.comment ? (
                      <p className="mt-0.5 text-xs text-gray-500">{item.comment}</p>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">{item.quantity}</TableCell>
                  <TableCell className="text-sm">{item.receivedQuantity}</TableCell>
                  <TableCell className="text-sm">{formatUSD(item.unitUSD)}</TableCell>
                  <TableCell className="text-sm font-semibold">
                    {formatUSD(item.totalUSD)}
                  </TableCell>
                  <TableCell className="text-sm">{formatUSD(item.totalRUB)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <form onSubmit={(event) => void updateStatus(event)} className={`${CARD_CLASS} grid gap-3`}>
          <h2 className="text-base font-bold text-gray-900">Статус заказа</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="order-status">Статус</Label>
              <select
                id="order-status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                {ORDER_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {ORDER_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="order-expected">Ожидаемая дата</Label>
              <Input
                id="order-expected"
                type="date"
                value={statusExpectedAt}
                onChange={(event) => setStatusExpectedAt(event.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="order-status-comment">Комментарий</Label>
            <Input
              id="order-status-comment"
              value={statusComment}
              onChange={(event) => setStatusComment(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Button
              type="submit"
              disabled={saving}
              className={`h-9 px-4 ${RED_PILL_BUTTON_CLASS}`}
            >
              Обновить статус
            </Button>
          </div>
        </form>

        <form onSubmit={(event) => void recordPayment(event)} className={`${CARD_CLASS} grid gap-3`}>
          <h2 className="text-base font-bold text-gray-900">Учесть платёж</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="pay-amount">Сумма, USD</Label>
              <Input
                id="pay-amount"
                value={payAmount}
                onChange={(event) => setPayAmount(event.target.value)}
                inputMode="numeric"
                className="mt-1.5"
                required
              />
            </div>
            <div>
              <Label htmlFor="pay-method">Способ</Label>
              <select
                id="pay-method"
                value={payMethod}
                onChange={(event) => setPayMethod(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                {PAYMENT_METHODS.map((value) => (
                  <option key={value} value={value}>
                    {PAYMENT_METHOD_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="pay-transaction">Номер транзакции</Label>
              <Input
                id="pay-transaction"
                value={payTransactionId}
                onChange={(event) => setPayTransactionId(event.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="pay-account">Платёжный инструмент</Label>
              <select
                id="pay-account"
                value={payAccountId}
                onChange={(event) => chooseAccount(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                <option value="">— вручную —</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="pay-account-name">Название инструмента</Label>
              <Input
                id="pay-account-name"
                value={payAccountName}
                onChange={(event) => setPayAccountName(event.target.value)}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="pay-account-ref">Реквизиты</Label>
              <Input
                id="pay-account-ref"
                value={payAccountRef}
                onChange={(event) => setPayAccountRef(event.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="pay-comment">Комментарий</Label>
            <Input
              id="pay-comment"
              value={payComment}
              onChange={(event) => setPayComment(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Button
              type="submit"
              disabled={saving}
              className={`h-9 px-4 ${RED_PILL_BUTTON_CLASS}`}
            >
              Записать платёж
            </Button>
          </div>
        </form>
      </div>

      <section className={`${CARD_CLASS} mb-4`}>
        <h2 className="mb-4 text-base font-bold text-gray-900">Платежи</h2>
        {order.payments.length === 0 ? (
          <p className="text-sm text-gray-500">Платежей пока нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-gray-100 hover:bg-transparent">
                  <TableHead>Дата</TableHead>
                  <TableHead>Способ</TableHead>
                  <TableHead>Инструмент</TableHead>
                  <TableHead>USD</TableHead>
                  <TableHead>₽</TableHead>
                  <TableHead>Курс</TableHead>
                  <TableHead>Транзакция</TableHead>
                  <TableHead>Комментарий</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {order.payments.map((payment) => (
                  <TableRow key={payment.id} className="border-gray-100">
                    <TableCell className="whitespace-nowrap text-sm">
                      {formatDate(payment.paidAt)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {PAYMENT_METHOD_LABELS[payment.paymentMethod] ?? payment.paymentMethod}
                    </TableCell>
                    <TableCell className="text-sm">
                      {payment.accountName || "—"}
                      {payment.accountId ? (
                        <span className="mt-0.5 block text-xs text-gray-400">
                          {payment.accountId}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm font-semibold">
                      {formatUSD(payment.amountUSD)}
                    </TableCell>
                    <TableCell className="text-sm font-semibold">
                      {formatUSD(payment.amountRUB)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {payment.exchangeRate ?? "—"}
                      {payment.exchangeRateSource ? (
                        <span className="mt-0.5 block text-xs text-gray-400">
                          {EXCHANGE_RATE_SOURCE_LABELS[payment.exchangeRateSource] ??
                            payment.exchangeRateSource}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm">{payment.transactionId || "—"}</TableCell>
                    <TableCell className="text-sm">{payment.comment || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {canReceive ? (
        <form onSubmit={(event) => void receive(event)} className={`${CARD_CLASS} mb-4 grid gap-3`}>
          <h2 className="text-base font-bold text-gray-900">Приёмка на склад</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="receive-warehouse">Склад</Label>
              <select
                id="receive-warehouse"
                value={receiveWarehouseId}
                onChange={(event) => setReceiveWarehouseId(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}{warehouse.country ? ` (${warehouse.country})` : ""}
                    </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="receive-note">Комментарий к приёмке</Label>
              <Input
                id="receive-note"
                value={receiveNote}
                onChange={(event) => setReceiveNote(event.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>
          <div className="grid gap-2">
            {receiveItems.map((item, index) => (
              <div
                key={item.itemId}
                className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-gray-200 px-3 py-2 dark:border-white/10"
              >
                <p className="text-sm text-gray-900">
                  {item.name}
                  <span className="text-gray-400">
                    {" "}
                    (заказано {item.ordered}, уже получено {item.received})
                  </span>
                </p>
                <div className="w-40">
                  <Label htmlFor={`receive-qty-${item.itemId}`} className="text-xs">
                    Получено сейчас
                  </Label>
                  <Input
                    id={`receive-qty-${item.itemId}`}
                    value={item.add}
                    onChange={(event) =>
                      setReceiveItems((current) =>
                        current.map((value, i) =>
                          i === index ? { ...value, add: event.target.value } : value,
                        ),
                      )
                    }
                    inputMode="numeric"
                    className="mt-1"
                  />
                </div>
              </div>
            ))}
          </div>
          <div>
            <Button
              type="submit"
              disabled={saving}
              className={`h-9 px-4 ${RED_PILL_BUTTON_CLASS}`}
            >
              Оприходовать
            </Button>
          </div>
        </form>
      ) : null}

      <form onSubmit={(event) => void saveTracking(event)} className={`${CARD_CLASS} grid gap-3`}>
        <h2 className="text-base font-bold text-gray-900">Отслеживание отправки</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <Label htmlFor="track-type">Ветка</Label>
            <select
              id="track-type"
              value={trackType}
              onChange={(event) => setTrackType(event.target.value)}
              className={`mt-1.5 ${SELECT_CLASS}`}
            >
              {SHIPMENT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {SHIPMENT_TYPE_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="track-number">Трек-номер</Label>
            <Input
              id="track-number"
              value={trackNumber}
              onChange={(event) => setTrackNumber(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="track-carrier">Перевозчик</Label>
            <Input
              id="track-carrier"
              value={trackCarrier}
              onChange={(event) => setTrackCarrier(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="track-status">Статус</Label>
            <select
              id="track-status"
              value={trackStatus}
              onChange={(event) => setTrackStatus(event.target.value)}
              className={`mt-1.5 ${SELECT_CLASS}`}
            >
              {SHIPMENT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {SHIPMENT_STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="track-sent">Дата отправки</Label>
            <Input
              id="track-sent"
              type="date"
              value={trackSentAt}
              onChange={(event) => setTrackSentAt(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="track-expected">Ожидаемая дата</Label>
            <Input
              id="track-expected"
              type="date"
              value={trackExpectedAt}
              onChange={(event) => setTrackExpectedAt(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div className="lg:col-span-3">
            <Label htmlFor="track-notes">Комментарий</Label>
            <Input
              id="track-notes"
              value={trackNotes}
              onChange={(event) => setTrackNotes(event.target.value)}
              className="mt-1.5"
            />
          </div>
        </div>
        <div>
          <Button
            type="submit"
            variant="outline"
            disabled={saving}
            className={`h-9 px-4 ${OUTLINE_PILL_BUTTON_CLASS}`}
          >
            Сохранить отслеживание
          </Button>
        </div>
        {order.shipments.length === 0 ? (
          <p className="text-sm text-gray-500">Отправок по заказу пока нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-gray-100 hover:bg-transparent">
                  <TableHead>Ветка</TableHead>
                  <TableHead>Трек-номер</TableHead>
                  <TableHead>Перевозчик</TableHead>
                  <TableHead>Статус</TableHead>
                  <TableHead>Отправка</TableHead>
                  <TableHead>Ожидается</TableHead>
                  <TableHead>Получено</TableHead>
                  <TableHead>Дней</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {order.shipments.map((shipment) => (
                  <TableRow key={shipment.id} className="border-gray-100">
                    <TableCell className="text-sm">
                      {SHIPMENT_TYPE_LABELS[shipment.type] ?? shipment.type}
                    </TableCell>
                    <TableCell className="text-sm">{shipment.trackNumber || "—"}</TableCell>
                    <TableCell className="text-sm">{shipment.carrier || "—"}</TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                          SHIPMENT_STATUS_CLASSES[shipment.status] ??
                            "bg-gray-100 text-gray-600",
                        )}
                      >
                        {SHIPMENT_STATUS_LABELS[shipment.status] ?? shipment.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">{formatDate(shipment.sentAt)}</TableCell>
                    <TableCell className="text-sm">{formatDate(shipment.expectedAt)}</TableCell>
                    <TableCell className="text-sm">{formatDate(shipment.receivedAt)}</TableCell>
                    <TableCell className="text-sm">{shipment.deliveryDays || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </form>
      <PaymentDetailsModal
        open={paymentOpen}
        onOpenChange={(open) => {
          setPaymentOpen(open);
          if (!open) setPaymentError(null);
        }}
        currency={order.currency}
        date={paymentDate}
        rate={paymentRate}
        source={paymentSource}
        onDateChange={setPaymentDate}
        onRateChange={setPaymentRate}
        onSourceChange={setPaymentSource}
        onSubmit={() => void savePaymentDetails()}
        saving={saving}
        error={paymentError}
      />
    </AdminShell>
  );
}
