"use client";

// Карточка заказа поставщику: сведения, позиции, смена статуса, платежи,
// приёмка на склад и отслеживание отправок.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { FloatingInput, FloatingSelect } from "@/components/floating-fields";
import {
  paymentAccountOptions,
  paymentAccountSelection,
} from "@/components/payment-account-options";
import { OrderStatusProgress } from "@/components/order-status-progress";
import { PaymentDetailsModal } from "@/components/payment-details-modal";
import { CarrierButtonIcon } from "@/components/carrier-badge";
import { DeliveryModal } from "@/components/delivery-modal";
import {
  formatDate,
  formatDateTime,
  formatRUB,
  formatUSD,
} from "@/lib/admin-theme";
import type {
  PaymentAccountView,
  PurchaseOrderView,
  ShipmentView,
  WarehouseView,
} from "@/lib/admin-types";
import { catalogProductCodeValues } from "@/lib/catalog-types";
import { detectCarrier } from "@/lib/carrier-detection";
import {
  EXCHANGE_RATE_SOURCE_LABELS,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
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
  SUCCESS_BANNER_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";
import { ArrowLeft, ChevronDown, Pencil, Plus } from "lucide-react";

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

function formatOrderAddress(order: PurchaseOrderView): string {
  const address = order.supplierAddress;
  if (!address) return "—";
  let label = (address.label ?? "").trim();
  const forwarderPrefix = "Форвардер: ";
  if (label.startsWith(forwarderPrefix)) {
    const forwarderName = label.slice(forwarderPrefix.length).trim().toLowerCase();
    const warehouseName = (order.warehouse?.name ?? "").trim().toLowerCase();
    if (warehouseName && forwarderName && warehouseName === forwarderName) {
      label = "";
    }
  }
  return `${label ? `${label}: ` : ""}${address.address} (${address.country})`;
}

const TABLE_BADGE_CLASS =
  "inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium leading-none text-gray-700 dark:bg-white/10 dark:text-gray-200";

function formatOrderAmount(amount: number, currency: string): string {
  const code = currency.trim().toUpperCase();
  if (!code || code === "USD") return formatUSD(amount);
  return `${new Intl.NumberFormat("ru-RU").format(amount)} ${code}`;
}

function orderTrackShipment(order: PurchaseOrderView): ShipmentView | null {
  for (let index = order.shipments.length - 1; index >= 0; index -= 1) {
    const shipment = order.shipments[index];
    if (shipment.trackNumber.trim() !== "" || shipment.carrier.trim() !== "") {
      return shipment;
    }
  }
  return null;
}

export function OrderDetailView({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [order, setOrder] = useState<PurchaseOrderView | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [paymentsOpen, setPaymentsOpen] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [accounts, setAccounts] = useState<PaymentAccountView[]>([]);

  const [status, setStatus] = useState("draft");
  const [statusExpectedAt, setStatusExpectedAt] = useState("");
  const [statusComment, setStatusComment] = useState("");

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState("");
  const [paymentRate, setPaymentRate] = useState("");
  const [paymentSource, setPaymentSource] = useState("manual");
  const [paymentAccountId, setPaymentAccountId] = useState("");
  const [paymentAccountName, setPaymentAccountName] = useState("");
  const [paymentAccountRef, setPaymentAccountRef] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("card");
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [receiveWarehouseId, setReceiveWarehouseId] = useState("");
  const [receiveNote, setReceiveNote] = useState("");
  const [receiveItems, setReceiveItems] = useState<ReceiveItemForm[]>([]);

  const [trackType, setTrackType] = useState("supplier");
  const [trackNumber, setTrackNumber] = useState("");
  const [trackCarrier, setTrackCarrier] = useState("");
  const [trackCarrierManual, setTrackCarrierManual] = useState(false);
  const [trackStatus, setTrackStatus] = useState("pending");

  const [trackDialogOpen, setTrackDialogOpen] = useState(false);
  const [summaryTrackNumber, setSummaryTrackNumber] = useState("");
  const [summaryTrackCarrier, setSummaryTrackCarrier] = useState("");
  const [summaryTrackCarrierManual, setSummaryTrackCarrierManual] = useState(false);
  const [trackDialogError, setTrackDialogError] = useState<string | null>(null);
  const [trackDialogSaving, setTrackDialogSaving] = useState(false);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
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

  const deleteOrder = async () => {
    setDeleteBusy(true);
    setError(null);
    const response = await fetch(`/api/admin/orders/${orderId}`, {
      method: "DELETE",
    }).catch(() => null);
    setDeleteBusy(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось удалить заказ");
      setDeleteOpen(false);
      return;
    }
    setDeleteOpen(false);
    router.push("/");
  };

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

  const choosePaymentAccount = (id: string) => {
    const selection = paymentAccountSelection(accounts, id, order?.currency ?? "");
    setPaymentAccountId(selection.paymentAccountId);
    setPaymentAccountName(selection.name);
    setPaymentAccountRef(selection.accountId);
    setPaymentMethod(selection.method);
    if (selection.topUpRate !== null) {
      setPaymentRate(String(selection.topUpRate));
    }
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
    const remaining = Math.max(0, order.totalUSD - order.paidUSD);
    setSaving(true);
    let response: Response | null;
    if (remaining > 0) {
      response = await fetch(`/api/admin/orders/${orderId}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountUSD: remaining,
          paymentMethod,
          accountName: paymentAccountName,
          accountId: paymentAccountRef,
          paymentAccountId: paymentAccountId || null,
          transactionId: "",
          comment: "",
          ...(paymentDate ? { paidAt: toIsoDate(paymentDate) } : {}),
          ...(paymentRate.trim() !== "" ? { exchangeRate: Number(paymentRate) } : {}),
          exchangeRateSource: paymentSource,
        }),
      }).catch(() => null);
    } else {
      const nextStatus =
        order.status === "draft" || order.status === "ordered" ? "paid" : order.status;
      response = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...(paymentDate ? { paidAt: toIsoDate(paymentDate) } : {}),
          ...(paymentRate.trim() !== "" ? { exchangeRate: Number(paymentRate) } : {}),
          exchangeRateSource: paymentSource,
        }),
      }).catch(() => null);
    }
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

  const receiveAll = async () => {
    if (!order) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    const warehouseId = order.warehouseId ?? receiveWarehouseId;
    const response = await fetch(`/api/admin/orders/${orderId}/receive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(warehouseId ? { warehouseId } : {}),
        note: "Приёмка всего заказа",
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось отметить получение");
      return;
    }
    setNotice("Заказ отмечен полученным");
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
    setTrackCarrierManual(false);
    setTrackNotes("");
    setNotice("Отслеживание обновлено");
    await load();
  };

  const openTrackDialog = () => {
    if (!order) return;
    const current = orderTrackShipment(order);
    const carrier = current?.carrier ?? "";
    setSummaryTrackNumber(current?.trackNumber ?? "");
    setSummaryTrackCarrier(carrier);
    setSummaryTrackCarrierManual(carrier.trim() !== "");
    setTrackDialogError(null);
    setTrackDialogOpen(true);
  };

  const changeSummaryTrackNumber = (value: string) => {
    setSummaryTrackNumber(value);
    if (!summaryTrackCarrierManual) {
      setSummaryTrackCarrier(detectCarrier(value) ?? "");
    }
  };

  const changeSummaryTrackCarrier = (value: string) => {
    setSummaryTrackCarrier(value);
    setSummaryTrackCarrierManual(value.trim() !== "");
  };

  const saveSummaryTrack = async () => {
    if (!order) return;
    const current = orderTrackShipment(order);
    setTrackDialogError(null);
    setTrackDialogSaving(true);
    const response = await fetch(`/api/admin/orders/${orderId}/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(current ? { shipmentId: current.id } : { type: "supplier" }),
        trackNumber: summaryTrackNumber.trim(),
        carrier: summaryTrackCarrier.trim(),
      }),
    }).catch(() => null);
    setTrackDialogSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setTrackDialogError(data?.error ?? "Не удалось сохранить трек-номер");
      return;
    }
    setTrackDialogOpen(false);
    setNotice("Трек-номер обновлён");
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
  const anyReceived = order.items.some((item) => item.receivedQuantity > 0);
  const allReceived =
    order.items.length > 0 &&
    order.items.every((item) => item.receivedQuantity >= item.quantity);
  const rate = order.exchangeRate ?? 0;
  const shippingRUB = rate ? Math.round(order.shippingUSD * rate) : 0;
  const totalRUB = rate
    ? Math.round(order.totalUSD * rate)
    : order.items.reduce((sum, item) => sum + item.totalRUB, 0);
  const paidRUB = rate
    ? Math.round(order.paidUSD * rate)
    : order.payments.reduce((sum, payment) => sum + payment.amountRUB, 0);
  const remainingRUB = rate
    ? Math.round(remaining * rate)
    : Math.max(0, totalRUB - paidRUB);
  const rateSourceLabel = !order.exchangeRate
    ? "не задан"
    : order.exchangeRateSource === "manual"
      ? "задан вручную"
      : (EXCHANGE_RATE_SOURCE_LABELS[order.exchangeRateSource ?? ""] ??
        order.exchangeRateSource ??
        "не задан");
  const paymentsTotalUSD = order.payments.reduce((sum, payment) => sum + payment.amountUSD, 0);
  const summaryShipment = orderTrackShipment(order);
  const deliveryCarrier =
    (summaryShipment?.carrier ?? "").trim() ||
    (summaryShipment ? detectCarrier(summaryShipment.trackNumber) ?? "" : "");

  const infoRow = (label: string, value: React.ReactNode) => (
    <div key={label}>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-gray-900">{value}</dd>
    </div>
  );

  const metric = (
    label: string,
    value: React.ReactNode,
    sub: React.ReactNode,
    valueClass = "text-gray-900 dark:text-gray-100",
  ) => (
    <div className="grid content-start gap-1">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className={cn("text-lg font-bold leading-tight", valueClass)}>{value}</dd>
      <dd className="text-xs text-gray-500">{sub}</dd>
    </div>
  );

  return (
    <AdminShell active="orders">
      <div className="mb-5 flex flex-wrap items-start gap-4">
        <a
          href="/"
          aria-label="К заказам"
          title="К заказам"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-gray-300 text-gray-700 transition-colors hover:bg-gray-100 dark:border-white/15 dark:text-gray-200 dark:hover:bg-white/10"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </a>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-gray-100">
            Заказ {order.number}
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {order.supplier.name}, создан {formatDateTime(order.createdAt).replace(", ", " в ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            asChild
            variant="outline"
            className="h-10 rounded-xl border-gray-300 px-5 text-sm font-medium text-gray-900 hover:bg-gray-100 dark:border-white/15 dark:bg-transparent dark:text-gray-100 dark:hover:bg-white/10"
          >
            <a
              href={`/orders/${orderId}/edit`}
              aria-label={`Изменить заказ: ${order.number}`}
            >
              Изменить
            </a>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setDeleteOpen(true)}
            aria-label={`Удалить заказ: ${order.number}`}
            className="h-10 rounded-xl border-[#CC0000]/40 px-5 text-sm font-medium text-[#CC0000] hover:bg-[#CC0000]/10 hover:text-[#A80000] dark:border-[#CC0000]/50 dark:bg-transparent dark:text-[#ff6b6b] dark:hover:bg-[#CC0000]/15"
          >
            Удалить
          </Button>
        </div>
      </div>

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

      <OrderStatusProgress
        status={order.status}
        orderedAt={order.orderedAt}
        sentAt={order.shippedAt ?? summaryShipment?.sentAt ?? null}
        receivedAt={order.receivedAt ?? summaryShipment?.receivedAt ?? null}
        paidUSD={order.paidUSD}
        totalUSD={order.totalUSD}
        currency={order.currency}
      />

      <section className={`${CARD_CLASS} mb-4 px-5 py-4`}>
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <div>
            <dt className="text-xs text-gray-500">Поставщик</dt>
            <dd className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">
              {order.supplier.name}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">Номер заказа у поставщика</dt>
            <dd className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">
              {order.supplierOrderNumber || "—"}
            </dd>
          </div>
          <div>
            <div className="flex items-center gap-1">
              <dt className="text-xs text-gray-500">Трек-номер</dt>
              <button
                type="button"
                onClick={() => setDeliveryOpen(true)}
                aria-label={deliveryCarrier ? `Доставка: ${deliveryCarrier}` : "Доставка"}
                title={deliveryCarrier ? `Доставка: ${deliveryCarrier}` : "Доставка"}
                className={cn(
                  "inline-flex h-5 items-center justify-center overflow-hidden transition-colors",
                  deliveryCarrier
                    ? "rounded-md hover:opacity-80"
                    : "w-5 rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-100",
                )}
              >
                <CarrierButtonIcon carrier={deliveryCarrier} />
              </button>
              <button
                type="button"
                onClick={openTrackDialog}
                aria-label={
                  summaryShipment ? "Редактировать трек-номер" : "Добавить трек-номер"
                }
                title={summaryShipment ? "Редактировать" : "Добавить"}
                className="inline-flex size-5 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-100"
              >
                {summaryShipment ? (
                  <Pencil className="size-3.5" aria-hidden="true" />
                ) : (
                  <Plus className="size-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
            {summaryShipment ? (
              <>
                <dd className="mt-1 break-all text-sm font-medium text-gray-900 dark:text-gray-100">
                  {summaryShipment.trackNumber || "—"}
                </dd>
                {summaryShipment.carrier ? (
                  <dd className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                    {summaryShipment.carrier}
                  </dd>
                ) : null}
              </>
            ) : (
              <dd className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">—</dd>
            )}
          </div>
          <div>
            <dt className="text-xs text-gray-500">Склад получения</dt>
            <dd className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">
              {order.warehouse ? order.warehouse.name : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">Адрес приёма</dt>
            <dd className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">
              {formatOrderAddress(order)}
            </dd>
          </div>
        </dl>
        {order.comment ? (
          <div className="mt-4 border-t border-gray-100 pt-3 dark:border-white/10">
            {infoRow("Комментарий", order.comment)}
          </div>
        ) : null}
      </section>

      <section className={`${CARD_CLASS} mb-4 px-5 py-2`}>
        <Table>
          <TableHeader>
            <TableRow className="border-gray-100 hover:bg-transparent dark:border-white/10">
              <TableHead className="h-11 text-xs font-medium text-gray-500">Товар</TableHead>
              <TableHead className="h-11 w-[80px] text-center text-xs font-medium text-gray-500">
                Кол-во
              </TableHead>
              <TableHead className="h-11 w-[120px] text-right text-xs font-medium text-gray-500">
                Цена
              </TableHead>
              <TableHead className="h-11 w-[140px] text-right text-xs font-medium text-gray-500">
                Сумма
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {order.items.map((item) => (
              <TableRow key={item.id} className="border-gray-100 dark:border-white/10">
                <TableCell className="py-4">
                  <p className="text-[15px] font-medium text-gray-900 dark:text-gray-100">
                    {item.name}
                  </p>
                  {catalogProductCodeValues(item.sourceCodes) ? (
                    <p className="mt-1 text-xs text-gray-500">
                      {catalogProductCodeValues(item.sourceCodes)}
                    </p>
                  ) : null}
                  {item.comment ? (
                    <p className="mt-1 text-xs text-gray-400">{item.comment}</p>
                  ) : null}
                </TableCell>
                <TableCell className="text-center text-sm text-gray-700 dark:text-gray-200">
                  {item.quantity}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right text-sm font-medium text-gray-900 dark:text-gray-100">
                  {formatOrderAmount(item.unitUSD, order.currency)}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {formatOrderAmount(item.totalUSD, order.currency)}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">{formatRUB(item.totalRUB)}</p>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className={`${CARD_CLASS} mb-4 px-5 py-4`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 xl:grid-cols-6">
            {metric(
              "Доставка",
              formatOrderAmount(order.shippingUSD, order.currency),
              formatRUB(shippingRUB),
            )}
            {metric(
              "Всего",
              formatOrderAmount(order.totalUSD, order.currency),
              formatRUB(totalRUB),
            )}
            {metric(
              "Оплачено",
              formatOrderAmount(order.paidUSD, order.currency),
              formatRUB(paidRUB),
              order.paidUSD > 0
                ? "text-emerald-600 dark:text-[#4ADE80]"
                : "text-gray-900 dark:text-gray-100",
            )}
            {metric(
              "Остаток",
              formatOrderAmount(remaining, order.currency),
              formatRUB(remainingRUB),
              remaining > 0
                ? "text-amber-600 dark:text-[#F5B657]"
                : "text-gray-900 dark:text-gray-100",
            )}
            {metric(
              `Курс ${order.currency}`,
              order.exchangeRate ? `${order.exchangeRate} ₽` : "—",
              rateSourceLabel,
            )}
            {metric(
              "Получение",
              allReceived ? "Получен" : anyReceived ? "Частично получен" : "Не получен",
              allReceived ? formatDate(order.receivedAt) : "весь заказ",
            )}
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            {canReceive ? (
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => void receiveAll()}
                className="h-10 rounded-xl border-gray-300 px-4 text-sm font-medium text-gray-900 hover:bg-gray-100 dark:border-white/15 dark:bg-transparent dark:text-gray-100 dark:hover:bg-white/10"
              >
                Отметить получение
              </Button>
            ) : null}
            <Button
              type="button"
              onClick={() => {
                setPaymentError(null);
                if (!paymentDate) setPaymentDate(new Date().toISOString().slice(0, 10));
                setPaymentOpen(true);
              }}
              className="h-10 rounded-xl bg-[#CC0000] px-4 text-sm text-white hover:bg-[#A80000]"
            >
              Оплатить{remaining > 0 ? ` ${formatOrderAmount(remaining, order.currency)}` : ""}
            </Button>
          </div>
        </div>

        <div className="my-4 border-t border-gray-100 dark:border-white/10" />

        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Показать или скрыть оплаты"
            aria-expanded={paymentsOpen}
            onClick={() => setPaymentsOpen((value) => !value)}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-gray-300 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:border-white/15 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-100"
          >
            <ChevronDown
              className={cn("size-4 transition-transform", paymentsOpen && "rotate-180")}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={() => setPaymentsOpen((value) => !value)}
            className="text-base font-bold text-gray-900 dark:text-gray-100"
          >
            Оплаты: {order.payments.length}
            {order.payments.length > 0
              ? ` на ${formatOrderAmount(paymentsTotalUSD, order.currency)}`
              : ""}
          </button>
        </div>

        {paymentsOpen ? (
          order.payments.length === 0 ? (
            <p className="mt-3 text-sm text-gray-500">Платежей пока нет.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-gray-100 hover:bg-transparent dark:border-white/10">
                    <TableHead className="h-10 text-xs font-medium text-gray-500">
                      Дата оплаты
                    </TableHead>
                    <TableHead className="h-10 text-xs font-medium text-gray-500">
                      Инструмент
                    </TableHead>
                    <TableHead className="h-10 w-[120px] text-right text-xs font-medium text-gray-500">
                      Сумма, USD
                    </TableHead>
                    <TableHead className="h-10 w-[120px] text-right text-xs font-medium text-gray-500">
                      Сумма, ₽
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {order.payments.map((payment) => (
                    <TableRow key={payment.id} className="border-gray-100 dark:border-white/10">
                      <TableCell className="text-sm">{formatDate(payment.paidAt)}</TableCell>
                      <TableCell className="text-sm">
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <span>{payment.accountName || "—"}</span>
                          {payment.accountId ? (
                            <span className={TABLE_BADGE_CLASS}>{payment.accountId}</span>
                          ) : null}
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-sm font-semibold">
                        {formatUSD(payment.amountUSD)}
                      </TableCell>
                      <TableCell className="text-right text-sm font-semibold">
                        {formatRUB(payment.amountRUB)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )
        ) : null}
      </section>

      <div className="mb-4">
        <form onSubmit={(event) => void updateStatus(event)} className={`${CARD_CLASS} grid max-w-2xl gap-3`}>
          <h2 className="text-base font-bold text-gray-900">Статус заказа</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <FloatingSelect
              id="order-status"
              label="Статус"
              value={status}
              onValueChange={setStatus}
              options={ORDER_STATUSES.map((value) => ({
                value,
                label: ORDER_STATUS_LABELS[value] ?? value,
              }))}
            />
            <FloatingInput
              id="order-expected"
              label="Ожидаемая дата"
              type="date"
              value={statusExpectedAt}
              onChange={setStatusExpectedAt}
            />
          </div>
          <FloatingInput
            id="order-status-comment"
            label="Комментарий"
            value={statusComment}
            onChange={setStatusComment}
          />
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
      </div>

      {canReceive ? (
        <form onSubmit={(event) => void receive(event)} className={`${CARD_CLASS} mb-4 grid gap-3`}>
          <h2 className="text-base font-bold text-gray-900">Приёмка на склад</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <FloatingSelect
              id="receive-warehouse"
              label="Склад"
              value={receiveWarehouseId}
              onValueChange={setReceiveWarehouseId}
              options={warehouses.map((warehouse) => ({
                value: warehouse.id,
                label: `${warehouse.name}${warehouse.country ? ` (${warehouse.country})` : ""}`,
              }))}
            />
            <FloatingInput
              id="receive-note"
              label="Комментарий к приёмке"
              value={receiveNote}
              onChange={setReceiveNote}
            />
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
                  <FloatingInput
                    id={`receive-qty-${item.itemId}`}
                    label="Получено сейчас"
                    value={item.add}
                    onChange={(next) =>
                      setReceiveItems((current) =>
                        current.map((value, i) =>
                          i === index ? { ...value, add: next } : value,
                        ),
                      )
                    }
                    inputMode="numeric"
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
          <FloatingSelect
            id="track-type"
            label="Ветка"
            value={trackType}
            onValueChange={setTrackType}
            options={SHIPMENT_TYPES.map((value) => ({
              value,
              label: SHIPMENT_TYPE_LABELS[value] ?? value,
            }))}
          />
          <FloatingInput
            id="track-number"
            label="Трек-номер"
            value={trackNumber}
            onChange={(value) => {
              setTrackNumber(value);
              if (!trackCarrierManual) {
                setTrackCarrier(detectCarrier(value) ?? "");
              }
            }}
          />
          <FloatingInput
            id="track-carrier"
            label="Перевозчик"
            value={trackCarrier}
            onChange={(value) => {
              setTrackCarrier(value);
              setTrackCarrierManual(value.trim() !== "");
            }}
          />
          <FloatingSelect
            id="track-status"
            label="Статус"
            value={trackStatus}
            onValueChange={setTrackStatus}
            options={SHIPMENT_STATUSES.map((value) => ({
              value,
              label: SHIPMENT_STATUS_LABELS[value] ?? value,
            }))}
          />
          <FloatingInput
            id="track-sent"
            label="Дата отправки"
            type="date"
            value={trackSentAt}
            onChange={setTrackSentAt}
          />
          <FloatingInput
            id="track-expected"
            label="Ожидаемая дата"
            type="date"
            value={trackExpectedAt}
            onChange={setTrackExpectedAt}
          />
          <div className="lg:col-span-3">
            <FloatingInput
              id="track-notes"
              label="Комментарий"
              value={trackNotes}
              onChange={setTrackNotes}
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
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить заказ {order.number}?</AlertDialogTitle>
            <AlertDialogDescription>
              Заказ и его позиции будут удалены без возможности восстановления. Заказ с
              платежами, приёмкой или отправками удалить нельзя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteBusy}
              onClick={() => void deleteOrder()}
              className={`rounded-full ${RED_PILL_BUTTON_CLASS}`}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
        accountId={paymentAccountId}
        accountOptions={paymentAccountOptions(accounts)}
        onDateChange={setPaymentDate}
        onRateChange={setPaymentRate}
        onSourceChange={setPaymentSource}
        onAccountChange={choosePaymentAccount}
        onSubmit={() => void savePaymentDetails()}
        saving={saving}
        error={paymentError}
      />
      <Dialog
        open={trackDialogOpen}
        onOpenChange={(open) => {
          setTrackDialogOpen(open);
          if (!open) setTrackDialogError(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Трек-номер</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveSummaryTrack();
            }}
            className="grid gap-4"
          >
            {trackDialogError ? (
              <div role="alert" className={ERROR_BANNER_CLASS}>
                {trackDialogError}
              </div>
            ) : null}
            <FloatingInput
              id="order-track-number"
              label="Трек-номер"
              value={summaryTrackNumber}
              onChange={changeSummaryTrackNumber}
              autoFocus
            />
            <FloatingInput
              id="order-track-carrier"
              label="Транспортная компания"
              value={summaryTrackCarrier}
              onChange={changeSummaryTrackCarrier}
            />
            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setTrackDialogOpen(false)}
                className={cn("h-10 px-4", OUTLINE_PILL_BUTTON_CLASS)}
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={trackDialogSaving}
                className={cn("h-10 px-5", RED_PILL_BUTTON_CLASS)}
              >
                Сохранить
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <DeliveryModal
        open={deliveryOpen}
        onOpenChange={setDeliveryOpen}
        order={order}
        shipment={summaryShipment}
        onRefresh={load}
      />
    </AdminShell>
  );
}
