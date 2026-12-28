"use client";

// Отслеживание поставок: список отправок (две ветки — supplier и forwarder),
// создание отправки и быстросмена статуса.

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
import type {
  ForwarderView,
  PurchaseOrderView,
  ShipmentView,
  SupplierView,
  WarehouseView,
} from "@/lib/admin-types";
import {
  SHIPMENT_STATUSES,
  SHIPMENT_STATUS_CLASSES,
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_TYPES,
  SHIPMENT_TYPE_LABELS,
} from "@/lib/purchase-ui";
import {
  CARD_CLASS,
  ERROR_BANNER_CLASS,
  RED_PILL_BUTTON_CLASS,
  SELECT_CLASS,
  SUCCESS_BANNER_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";
import { Loader2, Trash2 } from "lucide-react";

export function ShipmentsView() {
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
    setError(null);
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

  return (
    <AdminShell active="shipments">
      <AdminPageHeader
        title="Отправки"
        description="Поставки от поставщика к форвардеру и от форвардера в магазин"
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

      <form onSubmit={(event) => void save(event)} className={`${CARD_CLASS} mb-4 grid gap-3`}>
        <h2 className="text-base font-bold text-gray-900">Новая отправка</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label htmlFor="shipment-type">Ветка</Label>
            <select
              id="shipment-type"
              value={type}
              onChange={(event) => setType(event.target.value)}
              className={`mt-1.5 ${SELECT_CLASS}`}
            >
              {SHIPMENT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {SHIPMENT_TYPE_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <Label htmlFor="shipment-order">Заказ поставщику</Label>
            <select
              id="shipment-order"
              value={purchaseOrderId}
              onChange={(event) => setPurchaseOrderId(event.target.value)}
              className={`mt-1.5 ${SELECT_CLASS}`}
            >
              <option value="">— не привязан —</option>
              {orders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.number} · {order.supplier.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="shipment-status">Статус</Label>
            <select
              id="shipment-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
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
            <Label htmlFor="shipment-supplier">Поставщик</Label>
            <select
              id="shipment-supplier"
              value={supplierId}
              onChange={(event) => setSupplierId(event.target.value)}
              className={`mt-1.5 ${SELECT_CLASS}`}
            >
              <option value="">—</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="shipment-forwarder">Форвардер</Label>
            <select
              id="shipment-forwarder"
              value={forwarderId}
              onChange={(event) => setForwarderId(event.target.value)}
              className={`mt-1.5 ${SELECT_CLASS}`}
            >
              <option value="">—</option>
              {forwarders.map((forwarder) => (
                <option key={forwarder.id} value={forwarder.id}>
                  {forwarder.name}
                  {forwarder.country ? ` (${forwarder.country})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="shipment-from">Склад-отправитель</Label>
            <select
              id="shipment-from"
              value={fromWarehouseId}
              onChange={(event) => setFromWarehouseId(event.target.value)}
              className={`mt-1.5 ${SELECT_CLASS}`}
            >
              <option value="">—</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}{warehouse.country ? ` (${warehouse.country})` : ""}
                    </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="shipment-to">Склад-получатель</Label>
            <select
              id="shipment-to"
              value={toWarehouseId}
              onChange={(event) => setToWarehouseId(event.target.value)}
              className={`mt-1.5 ${SELECT_CLASS}`}
            >
              <option value="">—</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}{warehouse.country ? ` (${warehouse.country})` : ""}
                    </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="shipment-track">Трек-номер</Label>
            <Input
              id="shipment-track"
              value={trackNumber}
              onChange={(event) => setTrackNumber(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="shipment-carrier">Перевозчик</Label>
            <Input
              id="shipment-carrier"
              value={carrier}
              onChange={(event) => setCarrier(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="shipment-sent">Дата отправки</Label>
            <Input
              id="shipment-sent"
              type="date"
              value={sentAt}
              onChange={(event) => setSentAt(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="shipment-expected">Ожидаемая дата</Label>
            <Input
              id="shipment-expected"
              type="date"
              value={expectedAt}
              onChange={(event) => setExpectedAt(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="shipment-received">Дата получения</Label>
            <Input
              id="shipment-received"
              type="date"
              value={receivedAt}
              onChange={(event) => setReceivedAt(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <Label htmlFor="shipment-notes">Комментарий</Label>
            <Input
              id="shipment-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="mt-1.5"
            />
          </div>
        </div>
        <div>
          <Button
            type="submit"
            disabled={saving}
            className={`h-9 px-4 ${RED_PILL_BUTTON_CLASS}`}
          >
            {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Создать отправку
          </Button>
        </div>
      </form>

      <section className={CARD_CLASS}>
        <h2 className="mb-4 text-base font-bold text-gray-900">Отправки</h2>
        {shipments === null ? (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        ) : shipments.length === 0 ? (
          <p className="text-sm text-gray-500">Отправок пока нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-gray-100 hover:bg-transparent">
                  <TableHead>Ветка</TableHead>
                  <TableHead>Заказ</TableHead>
                  <TableHead>Трек-номер</TableHead>
                  <TableHead>Маршрут</TableHead>
                  <TableHead>Отправка</TableHead>
                  <TableHead>Ожидается</TableHead>
                  <TableHead>Получено</TableHead>
                  <TableHead>Дней</TableHead>
                  <TableHead>Статус</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shipments.map((shipment) => (
                  <TableRow key={shipment.id} className="border-gray-100">
                    <TableCell className="text-xs text-gray-700">
                      {SHIPMENT_TYPE_LABELS[shipment.type] ?? shipment.type}
                    </TableCell>
                    <TableCell>
                      {shipment.purchaseOrder ? (
                        <a
                          href={`/orders/${shipment.purchaseOrder.id}`}
                          className="text-sm font-semibold text-[#CC0000]"
                        >
                          {shipment.purchaseOrder.number}
                        </a>
                      ) : (
                        <span className="text-sm text-gray-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">
                      {shipment.trackNumber || "—"}
                      {shipment.carrier ? (
                        <span className="mt-0.5 block text-xs text-gray-400">
                          {shipment.carrier}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs text-gray-600">
                      {shipment.fromWarehouse?.name ?? "—"} → {shipment.toWarehouse?.name ?? "—"}
                      {shipment.supplier ? (
                        <span className="mt-0.5 block text-gray-400">{shipment.supplier.name}</span>
                      ) : null}
                      {shipment.forwarder ? (
                        <span className="mt-0.5 block text-gray-400">
                          {shipment.forwarder.name}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-gray-600">
                      {formatDate(shipment.sentAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-gray-600">
                      {formatDate(shipment.expectedAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-gray-600">
                      {formatDate(shipment.receivedAt)}
                    </TableCell>
                    <TableCell className="text-xs text-gray-600">
                      {shipment.deliveryDays || "—"}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                          SHIPMENT_STATUS_CLASSES[shipment.status] ?? "bg-gray-100 text-gray-600",
                        )}
                      >
                        {SHIPMENT_STATUS_LABELS[shipment.status] ?? shipment.status}
                      </span>
                      <select
                        value={shipment.status}
                        onChange={(event) => void updateStatus(shipment, event.target.value)}
                        aria-label="Статус отправки"
                        className="mt-1.5 block h-7 w-full rounded-md border border-gray-200 bg-transparent px-1.5 text-xs text-gray-600 outline-none dark:border-white/15"
                      >
                        {SHIPMENT_STATUSES.map((value) => (
                          <option key={value} value={value}>
                            {SHIPMENT_STATUS_LABELS[value]}
                          </option>
                        ))}
                      </select>
                      {shipment.notes ? (
                        <span className="mt-1 block text-xs text-gray-400">{shipment.notes}</span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => void remove(shipment)}
                        aria-label="Удалить отправку"
                        title="Удалить отправку"
                        className="size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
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
