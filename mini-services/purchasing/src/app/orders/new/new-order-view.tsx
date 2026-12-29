"use client";

// Страница создания заказа поставщику: поставщик с адресом приёма, склад
// получения, статус, позиции закупки из каталога сайта и оплата (дата, курс,
// источник курса) в модалке из шапки.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AdminPageHeader, AdminShell } from "@/components/admin-shell";
import { PaymentDetailsModal } from "@/components/payment-details-modal";
import { ProductSearchSelect } from "@/components/product-search-select";
import { formatUSD } from "@/lib/admin-theme";
import type { SupplierView, WarehouseView } from "@/lib/admin-types";
import type { CatalogProduct } from "@/lib/catalog-types";
import {
  ORDER_CREATE_STATUSES,
  ORDER_STATUS_LABELS,
} from "@/lib/purchase-ui";
import {
  CARD_CLASS,
  ERROR_BANNER_CLASS,
  OUTLINE_PILL_BUTTON_CLASS,
  RED_PILL_BUTTON_CLASS,
  SELECT_CLASS,
} from "@/lib/ui";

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

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatOrderAmount(amount: number, currency: string): string {
  const code = currency.trim().toUpperCase();
  if (!code || code === "USD") return formatUSD(amount);
  return `${new Intl.NumberFormat("ru-RU").format(amount)} ${code}`;
}

function newIdempotencyKey(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `purchase-${Date.now()}-${random}`;
}

export function NewOrderView() {
  const router = useRouter();
  const [suppliers, setSuppliers] = useState<SupplierView[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [idempotencyKey] = useState(newIdempotencyKey);
  const [supplierId, setSupplierId] = useState("");
  const [supplierAddressId, setSupplierAddressId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [status, setStatus] = useState<string>("ordered");
  const [comment, setComment] = useState("");
  const [items, setItems] = useState<ItemForm[]>([{ ...EMPTY_ITEM }]);

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState("");
  const [exchangeRate, setExchangeRate] = useState("");
  const [exchangeRateSource, setExchangeRateSource] = useState("manual");
  const [paymentError, setPaymentError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/admin/suppliers", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("suppliers")),
      ),
      fetch("/api/admin/warehouses", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("warehouses")),
      ),
    ])
      .then(
        ([supplierData, warehouseData]: [
          { suppliers: SupplierView[] },
          { warehouses: WarehouseView[] },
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
        },
      )
      .catch(() => setLoadError("Не удалось загрузить справочники"));
  }, []);

  useEffect(() => {
    fetch("/api/admin/catalog-products", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as
          | { products?: CatalogProduct[]; error?: string }
          | null;
        if (!response.ok || !data?.products) {
          throw new Error(data?.error ?? "Не удалось загрузить позиции сайта");
        }
        return data.products;
      })
      .then((loaded) => {
        setProductsError(null);
        setProducts(loaded);
      })
      .catch((loadError: unknown) => {
        setProductsError(
          loadError instanceof Error
            ? loadError.message
            : "Не удалось загрузить позиции сайта",
        );
      });
  }, []);

  const selectedSupplier = suppliers.find((supplier) => supplier.id === supplierId);
  const addressOptions = selectedSupplier?.addresses ?? [];

  const totals = useMemo(() => {
    let total = 0;
    for (const item of items) {
      const quantity = Number(item.quantity);
      const unitUSD = Number(item.unitUSD);
      if (Number.isFinite(quantity) && quantity > 0 && Number.isFinite(unitUSD) && unitUSD >= 0) {
        total += quantity * unitUSD;
      }
    }
    const rate = Number(exchangeRate);
    const totalRUB = Number.isFinite(rate) && rate > 0 ? Math.round(total * rate) : null;
    return { total, totalRUB };
  }, [items, exchangeRate]);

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

  const openPayment = () => {
    setPaymentError(null);
    if (!paymentDate) setPaymentDate(today());
    setPaymentOpen(true);
  };

  const savePayment = () => {
    setPaymentError(null);
    if (exchangeRate.trim() !== "") {
      const rate = Number(exchangeRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        setPaymentError("Укажите корректный курс");
        return;
      }
    }
    if (paymentDate.trim() !== "" && Number.isNaN(new Date(`${paymentDate}T00:00:00`).getTime())) {
      setPaymentError("Укажите корректную дату");
      return;
    }
    setStatus((current) => (current === "ordered" ? "paid" : current));
    setPaymentOpen(false);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const payloadItems = items.map((item) => ({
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
      setError(`Проверьте позицию №${invalidIndex + 1}: выберите товар из списка на сайте`);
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
        currency: currency.trim().toUpperCase(),
        status,
        ...(exchangeRate !== "" ? { exchangeRate: Number(exchangeRate) } : {}),
        ...(exchangeRate !== "" ? { exchangeRateSource } : {}),
        ...(paymentDate
          ? { paidAt: new Date(`${paymentDate}T00:00:00`).toISOString() }
          : {}),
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

  return (
    <AdminShell active="orders">
      <AdminPageHeader
        title="Новый заказ поставщику"
        description="Закупка у поставщика: позиции и склад получения"
        back={{ href: "/", label: "К заказам" }}
        actions={
          <div className="flex items-center gap-3">
            <span className="text-base font-bold text-gray-900 dark:text-gray-100">
              {formatOrderAmount(totals.total, currency)}
            </span>
            <Button
              type="button"
              onClick={openPayment}
              className={`h-10 px-4 ${RED_PILL_BUTTON_CLASS}`}
            >
              Оплатить
            </Button>
          </div>
        }
      />

      {loadError ? (
        <div role="alert" className={`mb-4 ${ERROR_BANNER_CLASS}`}>
          {loadError}
        </div>
      ) : null}
      {productsError ? (
        <div role="alert" className={`mb-4 ${ERROR_BANNER_CLASS}`}>
          {productsError}
        </div>
      ) : null}
      {error ? (
        <div role="alert" className={`mb-4 ${ERROR_BANNER_CLASS}`}>
          {error}
        </div>
      ) : null}

      <form onSubmit={(event) => void save(event)} className="grid gap-4">
        <section className={`${CARD_CLASS} grid gap-4`}>
          <h2 className="text-base font-bold text-gray-900">Поставщик и склад</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <Label htmlFor="new-order-supplier">Поставщик *</Label>
              <select
                id="new-order-supplier"
                value={supplierId}
                onChange={(event) => changeSupplier(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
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
            </div>
            <div className="lg:col-span-2">
              <Label htmlFor="new-order-address">Адрес приёма заказа</Label>
              <select
                id="new-order-address"
                value={supplierAddressId}
                onChange={(event) => setSupplierAddressId(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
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
              {addressOptions.length === 0 && supplierId ? (
                <p className="mt-1.5 text-xs text-gray-400">
                  У поставщика не выбран форвардер по умолчанию — адрес можно задать в
                  карточке поставщика
                </p>
              ) : null}
            </div>

            <div>
              <Label htmlFor="new-order-warehouse">Склад получения</Label>
              <select
                id="new-order-warehouse"
                value={warehouseId}
                onChange={(event) => setWarehouseId(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                <option value="">— не выбран —</option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                    {warehouse.country ? ` (${warehouse.country})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="new-order-currency">Валюта</Label>
              <Input
                id="new-order-currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                maxLength={3}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="new-order-status">Статус</Label>
              <select
                id="new-order-status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
              >
                {ORDER_CREATE_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {ORDER_STATUS_LABELS[value] ?? value}
                  </option>
                ))}
              </select>
            </div>
            <div className="lg:col-span-3">
              <Label htmlFor="new-order-comment">Комментарий</Label>
              <Input
                id="new-order-comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>
        </section>

        <section className={`${CARD_CLASS} grid gap-4`}>
          <div className="flex flex-wrap items-center gap-8">
            <h2 className="text-base font-bold text-gray-900">Позиции закупки</h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setItems((current) => [...current, { ...EMPTY_ITEM }])}
              className={`ml-auto h-8 ${OUTLINE_PILL_BUTTON_CLASS}`}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Позиция
            </Button>
          </div>

          <div className="grid gap-3">
            {items.map((item, index) => (
              <div
                key={index}
                className="grid gap-3 rounded-xl border border-gray-200 p-3 lg:grid-cols-12 dark:border-white/10"
              >
                <div className="lg:col-span-2">
                  <Label htmlFor={`item-codes-${index}`}>Коды площадок</Label>
                  <Input
                    id={`item-codes-${index}`}
                    value={item.sourceCodes}
                    onChange={(event) => patchItem(index, { sourceCodes: event.target.value })}
                    placeholder='{"amazon":"B0…"}'
                    className="mt-1.5"
                  />
                </div>
                <div className="lg:col-span-4">
                  <Label htmlFor={`item-name-${index}`}>Название *</Label>
                  <ProductSearchSelect
                    id={`item-name-${index}`}
                    products={products}
                    productId={item.productId}
                    name={item.name}
                    onType={(value) => patchItem(index, { productId: "", name: value })}
                    onPick={(product) =>
                      patchItem(index, {
                        productId: String(product.id),
                        name: product.name,
                        sourceCodes: product.sourceCodes,
                      })
                    }
                    onClear={() => patchItem(index, { productId: "", name: "" })}
                    required
                    className="mt-1.5"
                  />
                </div>
                <div className="lg:col-span-1">
                  <Label htmlFor={`item-qty-${index}`}>Кол-во</Label>
                  <Input
                    id={`item-qty-${index}`}
                    value={item.quantity}
                    onChange={(event) => patchItem(index, { quantity: event.target.value })}
                    inputMode="numeric"
                    className="mt-1.5"
                    required
                  />
                </div>
                <div className="lg:col-span-2">
                  <Label htmlFor={`item-price-${index}`}>Цена, USD</Label>
                  <Input
                    id={`item-price-${index}`}
                    value={item.unitUSD}
                    onChange={(event) => patchItem(index, { unitUSD: event.target.value })}
                    inputMode="decimal"
                    className="mt-1.5"
                    required
                  />
                </div>
                <div className="lg:col-span-2">
                  <Label htmlFor={`item-comment-${index}`}>Комментарий</Label>
                  <Input
                    id={`item-comment-${index}`}
                    value={item.comment}
                    onChange={(event) => patchItem(index, { comment: event.target.value })}
                    className="mt-1.5"
                  />
                </div>
                <div className="flex items-end lg:col-span-1">
                  {items.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
                      aria-label="Убрать позицию"
                      title="Убрать позицию"
                      className="size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8]"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-6 border-t border-gray-100 pt-3 text-sm text-gray-700">
            <span>
              Итого:{" "}
              <strong className="text-gray-900">
                {formatOrderAmount(totals.total, currency)}
              </strong>
            </span>
            {totals.totalRUB !== null ? (
              <span className="text-gray-500">
                ≈ {new Intl.NumberFormat("ru-RU").format(totals.totalRUB)} ₽ по курсу
              </span>
            ) : null}
          </div>

          <div>
            <Button
              type="submit"
              disabled={saving || suppliers.length === 0}
              className={`h-10 px-5 ${RED_PILL_BUTTON_CLASS}`}
            >
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {saving ? "Создаём…" : "Создать заказ"}
            </Button>
          </div>
        </section>
      </form>

      <PaymentDetailsModal
        open={paymentOpen}
        onOpenChange={(open) => {
          setPaymentOpen(open);
          if (!open) setPaymentError(null);
        }}
        currency={currency}
        date={paymentDate}
        rate={exchangeRate}
        source={exchangeRateSource}
        onDateChange={setPaymentDate}
        onRateChange={setExchangeRate}
        onSourceChange={setExchangeRateSource}
        onSubmit={savePayment}
        error={paymentError}
      />
    </AdminShell>
  );
}
