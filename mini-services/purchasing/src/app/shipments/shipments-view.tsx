"use client";

// Отслеживание поставок: список отправок (две ветки — supplier и forwarder),
// создание отправки, быстросмена статуса и удаление.

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, formatDate, useAdminTheme } from "@/lib/admin-theme";
import type {
  ForwarderView,
  PurchaseOrderView,
  ShipmentView,
  SupplierView,
  WarehouseView,
} from "@/lib/admin-types";
import {
  SHIPMENT_STATUSES,
  SHIPMENT_STATUS_COLORS,
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_TYPES,
  SHIPMENT_TYPE_LABELS,
} from "@/lib/purchase-ui";

export function ShipmentsView() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [shipments, setShipments] = useState<ShipmentView[] | null>(null);
  const [orders, setOrders] = useState<PurchaseOrderView[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierView[]>([]);
  const [forwarders, setForwarders] = useState<ForwarderView[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [type, setType] = useState("supplier");
  const [purchaseOrderId, setPurchaseOrderId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [forwarderId, setForwarderId] = useState("");
  const [fromWarehouseId, setFromWarehouseId] = useState("");
  const [toWarehouseId, setToWarehouseId] = useState("");
  const [trackNumber, setTrackNumber] = useState("");
  const [carrier, setCarrier] = useState("");
  const [status, setStatus] = useState("pending");
  const [sentAt, setSentAt] = useState("");
  const [expectedAt, setExpectedAt] = useState("");
  const [receivedAt, setReceivedAt] = useState("");
  const [notes, setNotes] = useState("");

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      fetch("/api/admin/shipments", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("shipments")),
      ),
      fetch("/api/admin/orders?limit=500", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("orders")),
      ),
      fetch("/api/admin/suppliers", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("suppliers")),
      ),
      fetch("/api/admin/forwarders", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("forwarders")),
      ),
      fetch("/api/admin/warehouses", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("warehouses")),
      ),
    ])
      .then(
        ([shipmentData, orderData, supplierData, forwarderData, warehouseData]: [
          { shipments: ShipmentView[] },
          { orders: PurchaseOrderView[] },
          { suppliers: SupplierView[] },
          { forwarders: ForwarderView[] },
          { warehouses: WarehouseView[] },
        ]) => {
          setShipments(shipmentData.shipments);
          setOrders(orderData.orders);
          setSuppliers(supplierData.suppliers);
          setForwarders(forwarderData.forwarders);
          setWarehouses(warehouseData.warehouses);
        },
      )
      .catch(() => {
        setError("Не удалось загрузить отправки");
        setShipments([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const datePayload = (value: string): string | undefined =>
    value ? new Date(`${value}T00:00:00`).toISOString() : undefined;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch("/api/admin/shipments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type,
        trackNumber: trackNumber.trim(),
        carrier: carrier.trim(),
        status,
        notes: notes.trim(),
        ...(purchaseOrderId ? { purchaseOrderId } : {}),
        ...(supplierId ? { supplierId } : {}),
        ...(forwarderId ? { forwarderId } : {}),
        ...(fromWarehouseId ? { fromWarehouseId } : {}),
        ...(toWarehouseId ? { toWarehouseId } : {}),
        ...(sentAt ? { sentAt: datePayload(sentAt) } : {}),
        ...(expectedAt ? { expectedAt: datePayload(expectedAt) } : {}),
        ...(receivedAt ? { receivedAt: datePayload(receivedAt) } : {}),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось создать отправку");
      return;
    }
    setNotice("Отправка создана");
    setTrackNumber("");
    setCarrier("");
    setNotes("");
    setSentAt("");
    setExpectedAt("");
    setReceivedAt("");
    load();
  };

  const updateStatus = async (shipment: ShipmentView, nextStatus: string) => {
    setError(null);
    const response = await fetch(`/api/admin/shipments/${shipment.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось обновить статус отправки");
      return;
    }
    load();
  };

  const remove = async (shipment: ShipmentView) => {
    if (!window.confirm("Удалить отправку?")) return;
    const response = await fetch(`/api/admin/shipments/${shipment.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось удалить отправку");
      return;
    }
    load();
  };

  const { page, card, input, button, secondary } = adminStyles(p);
  const field = { display: "grid", gap: 4, fontSize: 13 } as CSSProperties;
  const labelStyle = { color: p.muted, fontWeight: 600 } as CSSProperties;

  return (
    <main style={page}>
      <AdminHeader title="Отправки" current="shipments" dark={dark} p={p} toggleTheme={toggleTheme} />

      {error ? <p style={{ ...card, color: "#A80000", margin: 0, padding: 12 }}>{error}</p> : null}
      {notice ? (
        <p style={{ ...card, color: "#0f7b3f", margin: 0, padding: 12 }}>{notice}</p>
      ) : null}

      <form onSubmit={(event) => void save(event)} style={{ ...card, display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>Новая отправка</h2>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <label style={{ ...field, width: 210 }}>
            <span style={labelStyle}>Ветка</span>
            <select value={type} onChange={(event) => setType(event.target.value)} style={input}>
              {SHIPMENT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {SHIPMENT_TYPE_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...field, flex: "1 1 180px" }}>
            <span style={labelStyle}>Заказ поставщику</span>
            <select
              value={purchaseOrderId}
              onChange={(event) => setPurchaseOrderId(event.target.value)}
              style={input}
            >
              <option value="">— не привязан —</option>
              {orders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.number} · {order.supplier.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...field, flex: "1 1 160px" }}>
            <span style={labelStyle}>Поставщик</span>
            <select
              value={supplierId}
              onChange={(event) => setSupplierId(event.target.value)}
              style={input}
            >
              <option value="">—</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...field, flex: "1 1 160px" }}>
            <span style={labelStyle}>Форвардер</span>
            <select
              value={forwarderId}
              onChange={(event) => setForwarderId(event.target.value)}
              style={input}
            >
              <option value="">—</option>
              {forwarders.map((forwarder) => (
                <option key={forwarder.id} value={forwarder.id}>
                  {forwarder.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <label style={{ ...field, flex: "1 1 170px" }}>
            <span style={labelStyle}>Склад-отправитель</span>
            <select
              value={fromWarehouseId}
              onChange={(event) => setFromWarehouseId(event.target.value)}
              style={input}
            >
              <option value="">—</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...field, flex: "1 1 170px" }}>
            <span style={labelStyle}>Склад-получатель</span>
            <select
              value={toWarehouseId}
              onChange={(event) => setToWarehouseId(event.target.value)}
              style={input}
            >
              <option value="">—</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...field, flex: "1 1 150px" }}>
            <span style={labelStyle}>Трек-номер</span>
            <input value={trackNumber} onChange={(event) => setTrackNumber(event.target.value)} style={input} />
          </label>
          <label style={{ ...field, flex: "1 1 150px" }}>
            <span style={labelStyle}>Перевозчик</span>
            <input value={carrier} onChange={(event) => setCarrier(event.target.value)} style={input} />
          </label>
          <label style={{ ...field, width: 190 }}>
            <span style={labelStyle}>Статус</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)} style={input}>
              {SHIPMENT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {SHIPMENT_STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <label style={{ ...field, width: 170 }}>
            <span style={labelStyle}>Дата отправки</span>
            <input type="date" value={sentAt} onChange={(event) => setSentAt(event.target.value)} style={input} />
          </label>
          <label style={{ ...field, width: 170 }}>
            <span style={labelStyle}>Ожидаемая дата</span>
            <input
              type="date"
              value={expectedAt}
              onChange={(event) => setExpectedAt(event.target.value)}
              style={input}
            />
          </label>
          <label style={{ ...field, width: 170 }}>
            <span style={labelStyle}>Дата получения</span>
            <input
              type="date"
              value={receivedAt}
              onChange={(event) => setReceivedAt(event.target.value)}
              style={input}
            />
          </label>
          <label style={{ ...field, flex: "1 1 240px" }}>
            <span style={labelStyle}>Комментарий</span>
            <input value={notes} onChange={(event) => setNotes(event.target.value)} style={input} />
          </label>
        </div>
        <div>
          <button type="submit" style={button} disabled={saving}>
            {saving ? "Сохраняем…" : "Создать отправку"}
          </button>
        </div>
      </form>

      <section style={{ ...card, overflowX: "auto" }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Отправки</h2>
        {shipments === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : shipments.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Отправок нет.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", color: p.muted }}>
                <th style={{ padding: 6 }}>Ветка</th>
                <th style={{ padding: 6 }}>Заказ</th>
                <th style={{ padding: 6 }}>Трек-номер</th>
                <th style={{ padding: 6 }}>Маршрут</th>
                <th style={{ padding: 6 }}>Отправка</th>
                <th style={{ padding: 6 }}>Ожидается</th>
                <th style={{ padding: 6 }}>Получено</th>
                <th style={{ padding: 6 }}>Дней</th>
                <th style={{ padding: 6 }}>Статус</th>
                <th style={{ padding: 6 }} />
              </tr>
            </thead>
            <tbody>
              {shipments.map((shipment) => (
                <tr key={shipment.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6 }}>{SHIPMENT_TYPE_LABELS[shipment.type] ?? shipment.type}</td>
                  <td style={{ padding: 6 }}>
                    {shipment.purchaseOrder ? (
                      <a
                        href={`/orders/${shipment.purchaseOrder.id}`}
                        style={{ color: p.accent, fontWeight: 600 }}
                      >
                        {shipment.purchaseOrder.number}
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td style={{ padding: 6 }}>
                    {shipment.trackNumber || "—"}
                    {shipment.carrier ? (
                      <span style={{ display: "block", color: p.muted }}>{shipment.carrier}</span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6 }}>
                    {shipment.fromWarehouse?.name ?? "—"} → {shipment.toWarehouse?.name ?? "—"}
                    {shipment.supplier ? (
                      <span style={{ display: "block", color: p.muted }}>
                        {shipment.supplier.name}
                      </span>
                    ) : null}
                    {shipment.forwarder ? (
                      <span style={{ display: "block", color: p.muted }}>
                        {shipment.forwarder.name}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6 }}>{formatDate(shipment.sentAt)}</td>
                  <td style={{ padding: 6 }}>{formatDate(shipment.expectedAt)}</td>
                  <td style={{ padding: 6 }}>{formatDate(shipment.receivedAt)}</td>
                  <td style={{ padding: 6 }}>{shipment.deliveryDays || "—"}</td>
                  <td style={{ padding: 6 }}>
                    <select
                      value={shipment.status}
                      onChange={(event) => void updateStatus(shipment, event.target.value)}
                      aria-label="Статус отправки"
                      style={{
                        ...input,
                        height: 30,
                        fontSize: 13,
                        color: SHIPMENT_STATUS_COLORS[shipment.status] ?? p.text,
                      }}
                    >
                      {SHIPMENT_STATUSES.map((value) => (
                        <option key={value} value={value}>
                          {SHIPMENT_STATUS_LABELS[value]}
                        </option>
                      ))}
                    </select>
                    {shipment.notes ? (
                      <span style={{ display: "block", color: p.muted, fontSize: 12, marginTop: 4 }}>
                        {shipment.notes}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                    <button
                      type="button"
                      onClick={() => void remove(shipment)}
                      style={{ ...secondary, height: 30, fontSize: 13 }}
                    >
                      Удалить
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
