"use client";

// Карточка заказа поставщику: сведения, позиции, смена статуса, платежи,
// приёмка на склад и отслеживание отправок.

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { AdminHeader } from "@/components/admin-header";
import {
  adminStyles,
  formatDate,
  formatDateTime,
  formatUSD,
  useAdminTheme,
} from "@/lib/admin-theme";
import type {
  ExchangeRateView,
  PaymentAccountView,
  PurchaseOrderView,
  WarehouseView,
} from "@/lib/admin-types";
import {
  EXCHANGE_RATE_SOURCES,
  EXCHANGE_RATE_SOURCE_LABELS,
  ORDER_STATUSES,
  ORDER_STATUS_COLORS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  SHIPMENT_STATUSES,
  SHIPMENT_STATUS_COLORS,
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_TYPES,
  SHIPMENT_TYPE_LABELS,
} from "@/lib/purchase-ui";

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

export function OrderDetailView({ orderId }: { orderId: string }) {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [order, setOrder] = useState<PurchaseOrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [accounts, setAccounts] = useState<PaymentAccountView[]>([]);
  const [rates, setRates] = useState<ExchangeRateView[]>([]);

  const [status, setStatus] = useState("draft");
  const [statusExpectedAt, setStatusExpectedAt] = useState("");
  const [statusComment, setStatusComment] = useState("");

  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("card");
  const [payAccountId, setPayAccountId] = useState("");
  const [payAccountName, setPayAccountName] = useState("");
  const [payAccountRef, setPayAccountRef] = useState("");
  const [payTransactionId, setPayTransactionId] = useState("");
  const [payRate, setPayRate] = useState("");
  const [payRateSource, setPayRateSource] = useState("manual");
  const [payDate, setPayDate] = useState("");
  const [payComment, setPayComment] = useState("");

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
      if (loaded.exchangeRate !== null) {
        setPayRate((value) => value || String(loaded.exchangeRate));
        if (loaded.exchangeRateSource) setPayRateSource(loaded.exchangeRateSource);
      }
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
      fetch("/api/admin/exchange-rates?limit=20", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([warehouseData, accountData, rateData]) => {
      if (warehouseData) {
        const list = (warehouseData as { warehouses: WarehouseView[] }).warehouses;
        setWarehouses(list);
        setReceiveWarehouseId((value) => value || list[0]?.id || "");
      }
      if (accountData) {
        setAccounts((accountData as { accounts: PaymentAccountView[] }).accounts);
      }
      if (rateData) {
        const list = (rateData as { exchangeRates: ExchangeRateView[] }).exchangeRates;
        setRates(list);
        if (list[0]) {
          setPayRate((value) => value || String(list[0].rate));
          setPayRateSource((value) => (value !== "manual" ? value : list[0].source));
        }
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
        transactionId: payTransactionId.trim(),
        ...(payRate !== "" ? { exchangeRate: Number(payRate) } : {}),
        ...(payRate !== "" ? { exchangeRateSource: payRateSource } : {}),
        ...(payDate ? { paidAt: toIsoDate(payDate) } : {}),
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
    setPayDate("");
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

  const { page, card, input, button, secondary } = adminStyles(p);
  const field = { display: "grid", gap: 4, fontSize: 13 } as CSSProperties;
  const labelStyle = { color: p.muted, fontWeight: 600 } as CSSProperties;
  const infoRow = (label: string, value: React.ReactNode) => (
    <div key={label} style={{ display: "flex", gap: 8, fontSize: 14 }}>
      <span style={{ color: p.muted, minWidth: 170 }}>{label}</span>
      <span>{value}</span>
    </div>
  );

  if (!order) {
    return (
      <main style={page}>
        <AdminHeader
          title="Заказ поставщику"
          back={{ href: "/", label: "К заказам" }}
          current="orders"
          dark={dark}
          p={p}
          toggleTheme={toggleTheme}
        />
        <p style={{ ...card, margin: 0, padding: 16, color: error ? "#A80000" : p.muted }}>
          {error ?? "Загружаем…"}
        </p>
      </main>
    );
  }

  const remaining = Math.max(0, order.totalUSD - order.paidUSD);
  const canReceive =
    order.status !== "cancelled" && order.items.some((item) => item.receivedQuantity < item.quantity);

  return (
    <main style={page}>
      <AdminHeader
        title={
          <>
            Заказ {order.number}{" "}
            <span
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: ORDER_STATUS_COLORS[order.status] ?? p.text,
              }}
            >
              {ORDER_STATUS_LABELS[order.status] ?? order.status}
            </span>
          </>
        }
        back={{ href: "/", label: "К заказам" }}
        current="orders"
        dark={dark}
        p={p}
        toggleTheme={toggleTheme}
      />

      {error ? <p style={{ ...card, color: "#A80000", margin: 0, padding: 12 }}>{error}</p> : null}
      {notice ? (
        <p style={{ ...card, color: "#0f7b3f", margin: 0, padding: 12 }}>{notice}</p>
      ) : null}

      <section style={{ ...card, display: "grid", gap: 6 }}>
        <h2 style={{ fontSize: 16, margin: "0 0 6px" }}>Сведения о заказе</h2>
        {infoRow("Поставщик", order.supplier.name)}
        {infoRow(
          "Адрес приёма",
          order.supplierAddress
            ? `${order.supplierAddress.label ? `${order.supplierAddress.label}: ` : ""}${order.supplierAddress.address} (${order.supplierAddress.country})`
            : "—",
        )}
        {infoRow("Склад получения", order.warehouse ? order.warehouse.name : "—")}
        {infoRow("Валюта / курс", `${order.currency}${order.exchangeRate ? ` · ${order.exchangeRate} ₽` : ""}${order.exchangeRateSource ? ` (${EXCHANGE_RATE_SOURCE_LABELS[order.exchangeRateSource] ?? order.exchangeRateSource})` : ""}`)}
        {infoRow(
          "Суммы",
          `позиции ${formatUSD(order.subtotalUSD)} · доставка ${formatUSD(order.shippingUSD)} · итого ${formatUSD(order.totalUSD)} · оплачено ${formatUSD(order.paidUSD)} · остаток ${formatUSD(remaining)}`,
        )}
        {infoRow(
          "Даты",
          `создан ${formatDateTime(order.createdAt)} · предзаказ ${formatDate(order.orderedAt)} · оплата ${formatDate(order.paidAt)} · ожидается ${formatDate(order.expectedAt)} · получен ${formatDate(order.receivedAt)}`,
        )}
        {order.orderNumber ? infoRow("Заказ сайта", order.orderNumber) : null}
        {order.userId ? infoRow("Покупатель", order.userId) : null}
        {order.orderItemId ? infoRow("Позиция заказа сайта", order.orderItemId) : null}
        {order.comment ? infoRow("Комментарий", order.comment) : null}
      </section>

      <section style={{ ...card, overflowX: "auto" }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Позиции закупки</h2>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: "left", color: p.muted }}>
              <th style={{ padding: 6 }}>Товар</th>
              <th style={{ padding: 6 }}>Кол-во</th>
              <th style={{ padding: 6 }}>Получено</th>
              <th style={{ padding: 6 }}>Цена, USD</th>
              <th style={{ padding: 6 }}>Итого, USD</th>
              <th style={{ padding: 6 }}>Итого, ₽</th>
              <th style={{ padding: 6 }}>Коды площадок</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                <td style={{ padding: 6 }}>
                  <strong>#{item.productId}</strong> {item.name}
                  {item.comment ? (
                    <span style={{ display: "block", color: p.muted, fontSize: 12 }}>
                      {item.comment}
                    </span>
                  ) : null}
                </td>
                <td style={{ padding: 6 }}>{item.quantity}</td>
                <td style={{ padding: 6 }}>{item.receivedQuantity}</td>
                <td style={{ padding: 6 }}>{formatUSD(item.unitUSD)}</td>
                <td style={{ padding: 6, fontWeight: 600 }}>{formatUSD(item.totalUSD)}</td>
                <td style={{ padding: 6 }}>{formatUSD(item.totalRUB)}</td>
                <td style={{ padding: 6, fontSize: 12, maxWidth: 260, wordBreak: "break-word" }}>
                  {item.sourceCodes || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))" }}>
        <form onSubmit={(event) => void updateStatus(event)} style={{ ...card, display: "grid", gap: 10 }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>Статус заказа</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 200px" }}>
              <span style={labelStyle}>Статус</span>
              <select value={status} onChange={(event) => setStatus(event.target.value)} style={input}>
                {ORDER_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {ORDER_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, width: 170 }}>
              <span style={labelStyle}>Ожидаемая дата</span>
              <input
                type="date"
                value={statusExpectedAt}
                onChange={(event) => setStatusExpectedAt(event.target.value)}
                style={input}
              />
            </label>
          </div>
          <label style={field}>
            <span style={labelStyle}>Комментарий</span>
            <input
              value={statusComment}
              onChange={(event) => setStatusComment(event.target.value)}
              style={input}
            />
          </label>
          <div>
            <button type="submit" style={button} disabled={saving}>
              Обновить статус
            </button>
          </div>
        </form>

        <form onSubmit={(event) => void recordPayment(event)} style={{ ...card, display: "grid", gap: 10 }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>Учесть платёж</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 120px" }}>
              <span style={labelStyle}>Сумма, USD</span>
              <input
                value={payAmount}
                onChange={(event) => setPayAmount(event.target.value)}
                style={input}
                inputMode="numeric"
                required
              />
            </label>
            <label style={{ ...field, width: 140 }}>
              <span style={labelStyle}>Способ</span>
              <select value={payMethod} onChange={(event) => setPayMethod(event.target.value)} style={input}>
                {PAYMENT_METHODS.map((value) => (
                  <option key={value} value={value}>
                    {PAYMENT_METHOD_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, flex: "1 1 180px" }}>
              <span style={labelStyle}>Платёжный инструмент</span>
              <select
                value={payAccountId}
                onChange={(event) => chooseAccount(event.target.value)}
                style={input}
              >
                <option value="">— вручную —</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, width: 140 }}>
              <span style={labelStyle}>Дата оплаты</span>
              <input
                type="date"
                value={payDate}
                onChange={(event) => setPayDate(event.target.value)}
                style={input}
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 160px" }}>
              <span style={labelStyle}>Название инструмента</span>
              <input
                value={payAccountName}
                onChange={(event) => setPayAccountName(event.target.value)}
                style={input}
              />
            </label>
            <label style={{ ...field, flex: "1 1 180px" }}>
              <span style={labelStyle}>Реквизиты</span>
              <input
                value={payAccountRef}
                onChange={(event) => setPayAccountRef(event.target.value)}
                style={input}
              />
            </label>
            <label style={{ ...field, flex: "1 1 140px" }}>
              <span style={labelStyle}>Номер транзакции</span>
              <input
                value={payTransactionId}
                onChange={(event) => setPayTransactionId(event.target.value)}
                style={input}
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, width: 140 }}>
              <span style={labelStyle}>Курс ₽/USD</span>
              <input
                value={payRate}
                onChange={(event) => setPayRate(event.target.value)}
                style={input}
                inputMode="decimal"
              />
            </label>
            <label style={{ ...field, width: 190 }}>
              <span style={labelStyle}>Источник курса</span>
              <select
                value={payRateSource}
                onChange={(event) => setPayRateSource(event.target.value)}
                style={input}
              >
                {EXCHANGE_RATE_SOURCES.map((value) => (
                  <option key={value} value={value}>
                    {EXCHANGE_RATE_SOURCE_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, flex: "1 1 200px" }}>
              <span style={labelStyle}>Комментарий</span>
              <input
                value={payComment}
                onChange={(event) => setPayComment(event.target.value)}
                style={input}
              />
            </label>
          </div>
          {rates.length > 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: p.muted }}>
              Последние курсы:{" "}
              {rates
                .slice(0, 4)
                .map(
                  (item) =>
                    `${EXCHANGE_RATE_SOURCE_LABELS[item.source] ?? item.source} ${item.rate} (${formatDate(item.date)})`,
                )
                .join(" · ")}
            </p>
          ) : null}
          <div>
            <button type="submit" style={button} disabled={saving}>
              Записать платёж
            </button>
          </div>
        </form>
      </div>

      <section style={{ ...card, overflowX: "auto" }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Платежи</h2>
        {order.payments.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Платежей пока нет.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: p.muted }}>
                <th style={{ padding: 6 }}>Дата</th>
                <th style={{ padding: 6 }}>Способ</th>
                <th style={{ padding: 6 }}>Инструмент</th>
                <th style={{ padding: 6 }}>USD</th>
                <th style={{ padding: 6 }}>₽</th>
                <th style={{ padding: 6 }}>Курс</th>
                <th style={{ padding: 6 }}>Транзакция</th>
                <th style={{ padding: 6 }}>Комментарий</th>
              </tr>
            </thead>
            <tbody>
              {order.payments.map((payment) => (
                <tr key={payment.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6, whiteSpace: "nowrap" }}>{formatDate(payment.paidAt)}</td>
                  <td style={{ padding: 6 }}>
                    {PAYMENT_METHOD_LABELS[payment.paymentMethod] ?? payment.paymentMethod}
                  </td>
                  <td style={{ padding: 6 }}>
                    {payment.accountName || "—"}
                    {payment.accountId ? (
                      <span style={{ display: "block", color: p.muted, fontSize: 12 }}>
                        {payment.accountId}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6, fontWeight: 600 }}>{formatUSD(payment.amountUSD)}</td>
                  <td style={{ padding: 6, fontWeight: 600 }}>{formatUSD(payment.amountRUB)}</td>
                  <td style={{ padding: 6 }}>
                    {payment.exchangeRate ?? "—"}
                    {payment.exchangeRateSource ? (
                      <span style={{ display: "block", color: p.muted, fontSize: 12 }}>
                        {EXCHANGE_RATE_SOURCE_LABELS[payment.exchangeRateSource] ??
                          payment.exchangeRateSource}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6 }}>{payment.transactionId || "—"}</td>
                  <td style={{ padding: 6 }}>{payment.comment || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {canReceive ? (
        <form onSubmit={(event) => void receive(event)} style={{ ...card, display: "grid", gap: 10 }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>Приёмка на склад</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 200px" }}>
              <span style={labelStyle}>Склад</span>
              <select
                value={receiveWarehouseId}
                onChange={(event) => setReceiveWarehouseId(event.target.value)}
                style={input}
              >
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, flex: "1 1 240px" }}>
              <span style={labelStyle}>Комментарий к приёмке</span>
              <input
                value={receiveNote}
                onChange={(event) => setReceiveNote(event.target.value)}
                style={input}
              />
            </label>
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            {receiveItems.map((item, index) => (
              <div key={item.itemId} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
                <span style={{ fontSize: 14, flex: "1 1 220px" }}>
                  {item.name} <span style={{ color: p.muted }}>(заказано {item.ordered}, уже получено {item.received})</span>
                </span>
                <label style={{ ...field, width: 160 }}>
                  <span style={labelStyle}>Получено сейчас</span>
                  <input
                    value={item.add}
                    onChange={(event) =>
                      setReceiveItems((current) =>
                        current.map((value, i) =>
                          i === index ? { ...value, add: event.target.value } : value,
                        ),
                      )
                    }
                    style={input}
                    inputMode="numeric"
                  />
                </label>
              </div>
            ))}
          </div>
          <div>
            <button type="submit" style={button} disabled={saving}>
              Оприходовать
            </button>
          </div>
        </form>
      ) : null}

      <form onSubmit={(event) => void saveTracking(event)} style={{ ...card, display: "grid", gap: 10 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>Отслеживание отправки</h2>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <label style={{ ...field, width: 210 }}>
            <span style={labelStyle}>Ветка</span>
            <select value={trackType} onChange={(event) => setTrackType(event.target.value)} style={input}>
              {SHIPMENT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {SHIPMENT_TYPE_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...field, flex: "1 1 160px" }}>
            <span style={labelStyle}>Трек-номер</span>
            <input value={trackNumber} onChange={(event) => setTrackNumber(event.target.value)} style={input} />
          </label>
          <label style={{ ...field, flex: "1 1 160px" }}>
            <span style={labelStyle}>Перевозчик</span>
            <input value={trackCarrier} onChange={(event) => setTrackCarrier(event.target.value)} style={input} />
          </label>
          <label style={{ ...field, width: 180 }}>
            <span style={labelStyle}>Статус</span>
            <select value={trackStatus} onChange={(event) => setTrackStatus(event.target.value)} style={input}>
              {SHIPMENT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {SHIPMENT_STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...field, width: 160 }}>
            <span style={labelStyle}>Дата отправки</span>
            <input
              type="date"
              value={trackSentAt}
              onChange={(event) => setTrackSentAt(event.target.value)}
              style={input}
            />
          </label>
          <label style={{ ...field, width: 160 }}>
            <span style={labelStyle}>Ожидаемая дата</span>
            <input
              type="date"
              value={trackExpectedAt}
              onChange={(event) => setTrackExpectedAt(event.target.value)}
              style={input}
            />
          </label>
          <label style={{ ...field, flex: "1 1 200px" }}>
            <span style={labelStyle}>Комментарий</span>
            <input value={trackNotes} onChange={(event) => setTrackNotes(event.target.value)} style={input} />
          </label>
        </div>
        <div>
          <button type="submit" style={{ ...secondary, height: 38 }} disabled={saving}>
            Сохранить отслеживание
          </button>
        </div>
        {order.shipments.length === 0 ? (
          <p style={{ margin: 0, color: p.muted, fontSize: 13 }}>Отправок по заказу пока нет.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", color: p.muted }}>
                  <th style={{ padding: 6 }}>Ветка</th>
                  <th style={{ padding: 6 }}>Трек-номер</th>
                  <th style={{ padding: 6 }}>Перевозчик</th>
                  <th style={{ padding: 6 }}>Статус</th>
                  <th style={{ padding: 6 }}>Отправка</th>
                  <th style={{ padding: 6 }}>Ожидается</th>
                  <th style={{ padding: 6 }}>Получено</th>
                  <th style={{ padding: 6 }}>Дней</th>
                </tr>
              </thead>
              <tbody>
                {order.shipments.map((shipment) => (
                  <tr key={shipment.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                    <td style={{ padding: 6 }}>{SHIPMENT_TYPE_LABELS[shipment.type] ?? shipment.type}</td>
                    <td style={{ padding: 6 }}>{shipment.trackNumber || "—"}</td>
                    <td style={{ padding: 6 }}>{shipment.carrier || "—"}</td>
                    <td style={{ padding: 6, color: SHIPMENT_STATUS_COLORS[shipment.status] ?? p.text, fontWeight: 600 }}>
                      {SHIPMENT_STATUS_LABELS[shipment.status] ?? shipment.status}
                    </td>
                    <td style={{ padding: 6 }}>{formatDate(shipment.sentAt)}</td>
                    <td style={{ padding: 6 }}>{formatDate(shipment.expectedAt)}</td>
                    <td style={{ padding: 6 }}>{formatDate(shipment.receivedAt)}</td>
                    <td style={{ padding: 6 }}>{shipment.deliveryDays || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </form>
    </main>
  );
}
