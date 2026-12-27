"use client";

// Страница создания заказа поставщику: поставщик с адресом приёма, склад
// получения, позиции закупки, курс валюты и предпросмотр сумм.

import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, formatUSD, useAdminTheme } from "@/lib/admin-theme";
import type {
  ExchangeRateView,
  SupplierView,
  WarehouseView,
} from "@/lib/admin-types";
import {
  EXCHANGE_RATE_SOURCES,
  EXCHANGE_RATE_SOURCE_LABELS,
} from "@/lib/purchase-ui";

interface ItemForm {
  productId: string;
  name: string;
  sourceCodes: string;
  quantity: string;
  unitUSD: string;
  comment: string;
}

const EMPTY_ITEM: ItemForm = {
  productId: "",
  name: "",
  sourceCodes: "",
  quantity: "1",
  unitUSD: "",
  comment: "",
};

function newIdempotencyKey(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `purchase-${Date.now()}-${random}`;
}

export function NewOrderView() {
  const router = useRouter();
  const { dark, p, toggleTheme } = useAdminTheme();
  const [suppliers, setSuppliers] = useState<SupplierView[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [idempotencyKey] = useState(newIdempotencyKey);
  const [supplierId, setSupplierId] = useState("");
  const [supplierAddressId, setSupplierAddressId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [userId, setUserId] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [orderItemId, setOrderItemId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [shippingUSD, setShippingUSD] = useState("0");
  const [exchangeRate, setExchangeRate] = useState("");
  const [exchangeRateSource, setExchangeRateSource] = useState("manual");
  const [expectedAt, setExpectedAt] = useState("");
  const [comment, setComment] = useState("");
  const [items, setItems] = useState<ItemForm[]>([{ ...EMPTY_ITEM }]);

  useEffect(() => {
    Promise.all([
      fetch("/api/admin/suppliers", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("suppliers")),
      ),
      fetch("/api/admin/warehouses", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("warehouses")),
      ),
      fetch("/api/admin/exchange-rates?limit=10", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("rates")),
      ),
    ])
      .then(
        ([supplierData, warehouseData, rateData]: [
          { suppliers: SupplierView[] },
          { warehouses: WarehouseView[] },
          { exchangeRates: ExchangeRateView[] },
        ]) => {
          setSuppliers(supplierData.suppliers);
          setWarehouses(warehouseData.warehouses);
          const firstSupplier = supplierData.suppliers[0];
          if (firstSupplier) {
            setSupplierId(firstSupplier.id);
            const defaultAddress =
              firstSupplier.addresses.find((address) => address.isDefault) ??
              firstSupplier.addresses[0];
            setSupplierAddressId(defaultAddress?.id ?? "");
          }
          const firstWarehouse = warehouseData.warehouses[0];
          if (firstWarehouse) setWarehouseId(firstWarehouse.id);
          const latestRate = rateData.exchangeRates[0];
          if (latestRate) {
            setExchangeRate(String(latestRate.rate));
            setExchangeRateSource(latestRate.source);
          }
        },
      )
      .catch(() => setLoadError("Не удалось загрузить справочники"));
  }, []);

  const selectedSupplier = suppliers.find((supplier) => supplier.id === supplierId);
  const addressOptions = selectedSupplier?.addresses ?? [];

  const totals = useMemo(() => {
    let subtotal = 0;
    for (const item of items) {
      const quantity = Number(item.quantity);
      const unitUSD = Number(item.unitUSD);
      if (Number.isFinite(quantity) && quantity > 0 && Number.isFinite(unitUSD) && unitUSD >= 0) {
        subtotal += quantity * unitUSD;
      }
    }
    const shipping = Number(shippingUSD);
    const total = subtotal + (Number.isFinite(shipping) && shipping >= 0 ? shipping : 0);
    const rate = Number(exchangeRate);
    const totalRUB = Number.isFinite(rate) && rate > 0 ? Math.round(total * rate) : null;
    return { subtotal, total, totalRUB };
  }, [items, shippingUSD, exchangeRate]);

  const changeSupplier = (nextId: string) => {
    setSupplierId(nextId);
    const supplier = suppliers.find((value) => value.id === nextId);
    const defaultAddress =
      supplier?.addresses.find((address) => address.isDefault) ?? supplier?.addresses[0];
    setSupplierAddressId(defaultAddress?.id ?? "");
  };

  const patchItem = (index: number, patch: Partial<ItemForm>) => {
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const payloadItems = items.map((item, index) => ({
      productId: Number(item.productId),
      name: item.name.trim(),
      sourceCodes: item.sourceCodes.trim(),
      quantity: Number(item.quantity),
      unitUSD: Number(item.unitUSD),
      comment: item.comment.trim(),
    }));
    if (payloadItems.length === 0) {
      setError("Добавьте хотя бы одну позицию");
      return;
    }
    const invalidIndex = payloadItems.findIndex(
      (item) =>
        item.productId <= 0 ||
        !Number.isInteger(item.productId) ||
        item.name.length === 0 ||
        item.quantity <= 0 ||
        !Number.isInteger(item.quantity) ||
        item.unitUSD < 0 ||
        !Number.isFinite(item.unitUSD),
    );
    if (invalidIndex !== -1) {
      setError(`Проверьте позицию №${invalidIndex + 1}`);
      return;
    }

    setSaving(true);
    const response = await fetch("/api/admin/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        supplierId,
        warehouseId: warehouseId || undefined,
        supplierAddressId: supplierAddressId || undefined,
        userId: userId.trim() || undefined,
        orderNumber: orderNumber.trim() || undefined,
        orderItemId: orderItemId.trim() || undefined,
        currency: currency.trim().toUpperCase(),
        shippingUSD: Number(shippingUSD || 0),
        ...(exchangeRate !== "" ? { exchangeRate: Number(exchangeRate) } : {}),
        ...(exchangeRate !== "" ? { exchangeRateSource } : {}),
        ...(expectedAt ? { expectedAt: new Date(`${expectedAt}T00:00:00`).toISOString() } : {}),
        comment: comment.trim(),
        idempotencyKey,
        items: payloadItems,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось создать заказ");
      return;
    }
    const data = (await response.json()) as { order: { id: string } };
    router.push(`/orders/${data.order.id}`);
  };

  const { page, card, input, button, secondary } = adminStyles(p);
  const field = { display: "grid", gap: 4, fontSize: 13 } as CSSProperties;
  const labelStyle = { color: p.muted, fontWeight: 600 } as CSSProperties;

  return (
    <main style={page}>
      <AdminHeader
        title="Новый заказ поставщику"
        back={{ href: "/", label: "К заказам" }}
        current="orders"
        dark={dark}
        p={p}
        toggleTheme={toggleTheme}
      />

      {loadError ? (
        <p style={{ ...card, color: "#A80000", margin: 0, padding: 12 }}>{loadError}</p>
      ) : null}
      {error ? <p style={{ ...card, color: "#A80000", margin: 0, padding: 12 }}>{error}</p> : null}

      <form onSubmit={(event) => void save(event)} style={{ display: "grid", gap: 16 }}>
        <section style={{ ...card, display: "grid", gap: 12 }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>Поставщик и склад</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 200px" }}>
              <span style={labelStyle}>Поставщик</span>
              <select
                value={supplierId}
                onChange={(event) => changeSupplier(event.target.value)}
                style={input}
                required
              >
                <option value="" disabled>
                  Выберите поставщика
                </option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name} ({supplier.country || "—"})
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, flex: "1 1 280px" }}>
              <span style={labelStyle}>Адрес приёма заказа</span>
              <select
                value={supplierAddressId}
                onChange={(event) => setSupplierAddressId(event.target.value)}
                style={input}
              >
                <option value="">— не выбран —</option>
                {addressOptions.map((address) => (
                  <option key={address.id} value={address.id}>
                    {address.isDefault ? "★ " : ""}
                    {address.label ? `${address.label}: ` : ""}
                    {address.address}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, flex: "1 1 200px" }}>
              <span style={labelStyle}>Склад получения</span>
              <select
                value={warehouseId}
                onChange={(event) => setWarehouseId(event.target.value)}
                style={input}
              >
                <option value="">— не выбран —</option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 160px" }}>
              <span style={labelStyle}>ID покупателя сайта</span>
              <input value={userId} onChange={(event) => setUserId(event.target.value)} style={input} />
            </label>
            <label style={{ ...field, flex: "1 1 160px" }}>
              <span style={labelStyle}>Заказ сайта (номер)</span>
              <input
                value={orderNumber}
                onChange={(event) => setOrderNumber(event.target.value)}
                style={input}
                placeholder="КМ-000123"
              />
            </label>
            <label style={{ ...field, flex: "1 1 160px" }}>
              <span style={labelStyle}>ID позиции заказа сайта</span>
              <input
                value={orderItemId}
                onChange={(event) => setOrderItemId(event.target.value)}
                style={input}
              />
            </label>
            <label style={{ ...field, width: 100 }}>
              <span style={labelStyle}>Валюта</span>
              <input
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                style={input}
                maxLength={3}
              />
            </label>
            <label style={{ ...field, width: 160 }}>
              <span style={labelStyle}>Доставка, USD</span>
              <input
                value={shippingUSD}
                onChange={(event) => setShippingUSD(event.target.value)}
                style={input}
                inputMode="numeric"
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, width: 150 }}>
              <span style={labelStyle}>Курс ₽/USD</span>
              <input
                value={exchangeRate}
                onChange={(event) => setExchangeRate(event.target.value)}
                style={input}
                inputMode="decimal"
              />
            </label>
            <label style={{ ...field, width: 190 }}>
              <span style={labelStyle}>Источник курса</span>
              <select
                value={exchangeRateSource}
                onChange={(event) => setExchangeRateSource(event.target.value)}
                style={input}
              >
                {EXCHANGE_RATE_SOURCES.map((value) => (
                  <option key={value} value={value}>
                    {EXCHANGE_RATE_SOURCE_LABELS[value]}
                  </option>
                ))}
              </select>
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
            <label style={{ ...field, flex: "1 1 240px" }}>
              <span style={labelStyle}>Комментарий</span>
              <input value={comment} onChange={(event) => setComment(event.target.value)} style={input} />
            </label>
          </div>
        </section>

        <section style={{ ...card, display: "grid", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h2 style={{ fontSize: 16, margin: 0 }}>Позиции закупки</h2>
            <button
              type="button"
              onClick={() => setItems((current) => [...current, { ...EMPTY_ITEM }])}
              style={{ ...secondary, height: 32, fontSize: 13, marginLeft: "auto" }}
            >
              + Позиция
            </button>
          </div>
          <div style={{ display: "grid", gap: 10 }}>
            {items.map((item, index) => (
              <div
                key={index}
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  alignItems: "flex-end",
                  border: `1px solid ${p.border}`,
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <span style={{ color: p.muted, fontSize: 13, height: 38, display: "flex", alignItems: "center" }}>
                  №{index + 1}
                </span>
                <label style={{ ...field, width: 90 }}>
                  <span style={labelStyle}>ID товара</span>
                  <input
                    value={item.productId}
                    onChange={(event) => patchItem(index, { productId: event.target.value })}
                    style={input}
                    inputMode="numeric"
                    required
                  />
                </label>
                <label style={{ ...field, flex: "1 1 220px" }}>
                  <span style={labelStyle}>Название</span>
                  <input
                    value={item.name}
                    onChange={(event) => patchItem(index, { name: event.target.value })}
                    style={input}
                    required
                  />
                </label>
                <label style={{ ...field, width: 100 }}>
                  <span style={labelStyle}>Кол-во</span>
                  <input
                    value={item.quantity}
                    onChange={(event) => patchItem(index, { quantity: event.target.value })}
                    style={input}
                    inputMode="numeric"
                    required
                  />
                </label>
                <label style={{ ...field, width: 120 }}>
                  <span style={labelStyle}>Цена, USD</span>
                  <input
                    value={item.unitUSD}
                    onChange={(event) => patchItem(index, { unitUSD: event.target.value })}
                    style={input}
                    inputMode="decimal"
                    required
                  />
                </label>
                <label style={{ ...field, flex: "1 1 180px" }}>
                  <span style={labelStyle}>Коды площадок (JSON)</span>
                  <input
                    value={item.sourceCodes}
                    onChange={(event) => patchItem(index, { sourceCodes: event.target.value })}
                    style={input}
                    placeholder='{"amazon":"B0…"}'
                  />
                </label>
                <label style={{ ...field, flex: "1 1 150px" }}>
                  <span style={labelStyle}>Комментарий</span>
                  <input
                    value={item.comment}
                    onChange={(event) => patchItem(index, { comment: event.target.value })}
                    style={input}
                  />
                </label>
                {items.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
                    style={{ ...secondary, height: 38, fontSize: 13 }}
                  >
                    Убрать
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 14 }}>
              Позиции: <strong>{formatUSD(totals.subtotal)}</strong>
            </span>
            <span style={{ fontSize: 14 }}>
              Итого: <strong>{formatUSD(totals.total)}</strong>
            </span>
            {totals.totalRUB !== null ? (
              <span style={{ fontSize: 14, color: p.muted }}>
                ≈ {new Intl.NumberFormat("ru-RU").format(totals.totalRUB)} ₽ по курсу
              </span>
            ) : null}
          </div>
          <div>
            <button type="submit" style={button} disabled={saving || suppliers.length === 0}>
              {saving ? "Создаём…" : "Создать заказ"}
            </button>
          </div>
        </section>
      </form>
    </main>
  );
}
