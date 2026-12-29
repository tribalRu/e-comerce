"use client";

// Страница создания заказа поставщику: поставщик с адресом приёма, склад
// получения, статус, позиции закупки из каталога сайта и оплата (дата, курс,
// источник курса) в модалке из шапки.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminPageHeader, AdminShell } from "@/components/admin-shell";
import {
  FloatingCurrencyInput,
  FloatingInput,
  FloatingSelect,
} from "@/components/floating-fields";
import {
  paymentAccountOptions,
  paymentAccountSelection,
} from "@/components/payment-account-options";
import { PaymentDetailsModal } from "@/components/payment-details-modal";
import { ProductSearchSelect } from "@/components/product-search-select";
import { formatUSD } from "@/lib/admin-theme";
import type {
  PaymentAccountView,
  PurchaseOrderView,
  SupplierView,
  WarehouseView,
} from "@/lib/admin-types";
import { currencyForCountry } from "@/lib/currencies";
import {
  catalogProductCodeValues,
  catalogProductOrderName,
  type CatalogProduct,
} from "@/lib/catalog-types";
import {
  ORDER_CREATE_STATUSES,
  ORDER_STATUS_LABELS,
} from "@/lib/purchase-ui";
import {
  CARD_CLASS,
  ERROR_BANNER_CLASS,
  OUTLINE_PILL_BUTTON_CLASS,
  RED_PILL_BUTTON_CLASS,
  SUCCESS_BANNER_CLASS,
} from "@/lib/ui";

interface ItemForm {
  itemId?: string;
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

function normalizeCountry(value: string): string {
  return value.trim().toUpperCase();
}

function warehousesForSupplier(
  all: WarehouseView[],
  supplier: SupplierView | undefined,
): WarehouseView[] {
  const country = normalizeCountry(supplier?.country ?? "");
  if (!country) return all;
  return all.filter((warehouse) => normalizeCountry(warehouse.country) === country);
}

function addressesForSupplier(
  supplier: SupplierView | undefined,
): Array<{ value: string; label: string; address?: string }> {
  if (!supplier) return [];
  const country = normalizeCountry(supplier.country);
  const sameCountry = (value: string) =>
    !country || !normalizeCountry(value) || normalizeCountry(value) === country;

  const forwarder = supplier.defaultForwarder;
  const forwarderAddresses = (forwarder?.addresses ?? []).filter((address) =>
    sameCountry(address.country),
  );
  if (forwarder && forwarderAddresses.length > 0) {
    return forwarderAddresses.map((address) => ({
      value: `fw:${address.id}`,
      address: address.address,
      label: `${address.isDefault ? "★ " : ""}${
        address.label.trim() ? `${address.label.trim()}: ` : ""
      }${address.address}`,
    }));
  }

  const supplierAddresses = supplier.addresses.filter((address) =>
    sameCountry(address.country),
  );
  const rows = supplierAddresses.length > 0 ? supplierAddresses : supplier.addresses;
  return rows.map((address) => ({
    value: `sa:${address.id}`,
    address: address.address,
    label: `${address.isDefault ? "★ " : ""}${
      address.label ? `${address.label}: ` : ""
    }${address.address}`,
  }));
}

function preferredAddressValue(
  supplier: SupplierView | undefined,
  options = addressesForSupplier(supplier),
): string {
  if (!supplier) return "";
  const forwarderKey = supplier.defaultForwarderAddressId
    ? `fw:${supplier.defaultForwarderAddressId}`
    : "";
  if (forwarderKey && options.some((option) => option.value === forwarderKey)) {
    return forwarderKey;
  }
  const defaultSupplierAddress =
    supplier.addresses.find((address) => address.isDefault) ?? supplier.addresses[0];
  const supplierKey = defaultSupplierAddress ? `sa:${defaultSupplierAddress.id}` : "";
  if (supplierKey && options.some((option) => option.value === supplierKey)) {
    return supplierKey;
  }
  return options[0]?.value ?? "";
}

export function NewOrderView({ orderId }: { orderId?: string } = {}) {
  const router = useRouter();
  const [suppliers, setSuppliers] = useState<SupplierView[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [accounts, setAccounts] = useState<PaymentAccountView[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [idempotencyKey] = useState(newIdempotencyKey);
  const [supplierId, setSupplierId] = useState("");
  const [supplierOrderNumber, setSupplierOrderNumber] = useState("");
  const [supplierAddressId, setSupplierAddressId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [status, setStatus] = useState<string>("ordered");
  const [shippingUSD, setShippingUSD] = useState("0");
  const [comment, setComment] = useState("");
  const [items, setItems] = useState<ItemForm[]>([{ ...EMPTY_ITEM }]);

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState("");
  const [exchangeRate, setExchangeRate] = useState("");
  const [exchangeRateSource, setExchangeRateSource] = useState("manual");
  const [paymentAccountId, setPaymentAccountId] = useState("");
  const [paymentAccountName, setPaymentAccountName] = useState("");
  const [paymentAccountRef, setPaymentAccountRef] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("card");
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [persistedTotalUSD, setPersistedTotalUSD] = useState(0);
  const [persistedPaidUSD, setPersistedPaidUSD] = useState(0);
  const [pendingPayment, setPendingPayment] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState("");

  useEffect(() => {
    const orderRequest = orderId
      ? fetch(`/api/admin/orders/${orderId}`, { cache: "no-store" }).then((res) =>
          res.ok ? res.json() : Promise.reject(new Error("order")),
        )
      : Promise.resolve(null);
    const accountsRequest = fetch("/api/admin/payment-accounts", {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
    Promise.all([
      fetch("/api/admin/suppliers", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("suppliers")),
      ),
      fetch("/api/admin/warehouses", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("warehouses")),
      ),
      accountsRequest,
      orderRequest,
    ])
      .then(
        ([supplierData, warehouseData, accountData, orderData]: [
          { suppliers: SupplierView[] },
          { warehouses: WarehouseView[] },
          { accounts: PaymentAccountView[] } | null,
          { order: PurchaseOrderView } | null,
        ]) => {
          setSuppliers(supplierData.suppliers);
          setWarehouses(warehouseData.warehouses);
          if (accountData) setAccounts(accountData.accounts);
          if (orderData) {
            const order = orderData.order;
            const supplier = supplierData.suppliers.find(
              (item) => item.id === order.supplierId,
            );
            const options = addressesForSupplier(supplier);
            const bySnapshotId = order.supplierAddressId
              ? options.find((option) => option.value === `sa:${order.supplierAddressId}`)
              : undefined;
            const byAddress = order.supplierAddress
              ? options.find((option) => option.address === order.supplierAddress?.address)
              : undefined;
            setOrderNumber(order.number);
            setSupplierId(order.supplierId);
            setSupplierOrderNumber(order.supplierOrderNumber ?? "");
            setSupplierAddressId(
              bySnapshotId?.value ??
                byAddress?.value ??
                preferredAddressValue(supplier, options),
            );
            setWarehouseId(order.warehouseId ?? "");
            setCurrency(order.currency);
            setStatus(order.status);
            setShippingUSD(String(order.shippingUSD ?? 0));
            setComment(order.comment);
            setItems(
              order.items.map((item) => ({
                itemId: item.id,
                productId: String(item.productId),
                name: item.name,
                sourceCodes: catalogProductCodeValues(item.sourceCodes),
                quantity: String(item.quantity),
                unitUSD: String(item.unitUSD),
                comment: item.comment,
              })),
            );
            setPaymentDate(order.paidAt ? order.paidAt.slice(0, 10) : "");
            setExchangeRate(
              order.exchangeRate !== null ? String(order.exchangeRate) : "",
            );
            setExchangeRateSource(order.exchangeRateSource ?? "manual");
            setPersistedTotalUSD(order.totalUSD);
            setPersistedPaidUSD(order.paidUSD);
            return;
          }
          const firstSupplier = supplierData.suppliers[0];
          if (firstSupplier) {
            setSupplierId(firstSupplier.id);
            setSupplierAddressId(preferredAddressValue(firstSupplier));
            const mappedCurrency = currencyForCountry(firstSupplier.country);
            if (mappedCurrency) setCurrency(mappedCurrency);
          }
          const firstWarehouse = warehousesForSupplier(
            warehouseData.warehouses,
            firstSupplier,
          )[0];
          setWarehouseId(firstWarehouse?.id ?? "");
        },
      )
      .catch(() =>
        setLoadError(
          orderId ? "Не удалось загрузить заказ" : "Не удалось загрузить справочники",
        ),
      );
  }, [orderId]);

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
  const addressOptions = useMemo(() => addressesForSupplier(selectedSupplier), [selectedSupplier]);
  const statusOptions = useMemo<Array<{ value: string; label: string }>>(() => {
    const options: Array<{ value: string; label: string }> = ORDER_CREATE_STATUSES.map((value) => ({
      value,
      label: ORDER_STATUS_LABELS[value] ?? value,
    }));
    if (status && !options.some((option) => option.value === status)) {
      options.push({ value: status, label: ORDER_STATUS_LABELS[status] ?? status });
    }
    return options;
  }, [status]);
  const filteredWarehouses = useMemo(
    () => warehousesForSupplier(warehouses, selectedSupplier),
    [warehouses, selectedSupplier],
  );

  const totals = useMemo(() => {
    let total = 0;
    for (const item of items) {
      const quantity = Number(item.quantity);
      const unitUSD = Number(item.unitUSD);
      if (Number.isFinite(quantity) && quantity > 0 && Number.isFinite(unitUSD) && unitUSD >= 0) {
        total += quantity * unitUSD;
      }
    }
    const shipping = Number(shippingUSD);
    if (Number.isFinite(shipping) && shipping > 0) total += shipping;
    const rate = Number(exchangeRate);
    const totalRUB = Number.isFinite(rate) && rate > 0 ? Math.round(total * rate) : null;
    return { total, totalRUB };
  }, [items, shippingUSD, exchangeRate]);

  const changeSupplier = (nextId: string) => {
    if (!nextId) return;
    setSupplierId(nextId);
    const supplier = suppliers.find((value) => value.id === nextId);
    setSupplierAddressId(preferredAddressValue(supplier));
    const mappedCurrency = supplier ? currencyForCountry(supplier.country) : "";
    if (mappedCurrency) setCurrency(mappedCurrency);
    const matchingWarehouses = warehousesForSupplier(warehouses, supplier);
    setWarehouseId((current) =>
      matchingWarehouses.some((warehouse) => warehouse.id === current)
        ? current
        : (matchingWarehouses[0]?.id ?? ""),
    );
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

  const choosePaymentAccount = (id: string) => {
    const selection = paymentAccountSelection(accounts, id, currency);
    setPaymentAccountId(selection.paymentAccountId);
    setPaymentAccountName(selection.name);
    setPaymentAccountRef(selection.accountId);
    setPaymentMethod(selection.method);
    if (selection.topUpRate !== null) {
      setExchangeRate(String(selection.topUpRate));
    }
  };

  const savePayment = async () => {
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
    const paidAt = paymentDate
      ? new Date(`${paymentDate}T00:00:00`).toISOString()
      : undefined;
    const rate = exchangeRate.trim() !== "" ? Number(exchangeRate) : undefined;
    if (!orderId) {
      setPendingPayment(true);
      setStatus((current) => (current === "ordered" ? "paid" : current));
      setPaymentOpen(false);
      return;
    }
    const remaining = Math.max(0, persistedTotalUSD - persistedPaidUSD);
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
          ...(paidAt ? { paidAt } : {}),
          ...(rate !== undefined ? { exchangeRate: rate } : {}),
          exchangeRateSource,
        }),
      }).catch(() => null);
    } else {
      const nextStatus =
        status === "draft" || status === "ordered" ? "paid" : status;
      response = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...(paidAt ? { paidAt } : {}),
          ...(rate !== undefined ? { exchangeRate: rate } : {}),
          exchangeRateSource,
        }),
      }).catch(() => null);
    }
    if (!response?.ok) {
      setSaving(false);
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setPaymentError(data?.error ?? "Не удалось сохранить оплату");
      return;
    }
    const data = (await response.json().catch(() => null)) as
      | { order?: PurchaseOrderView }
      | null;
    if (data?.order) {
      setPersistedTotalUSD(data.order.totalUSD);
      setPersistedPaidUSD(data.order.paidUSD);
      setStatus(data.order.status);
    } else if (status === "draft" || status === "ordered") {
      setStatus("paid");
    }
    setSaving(false);
    setPaymentOpen(false);
    setNotice("Оплата сохранена");
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const payloadItems = items.map((item) => ({
      ...(item.itemId ? { id: item.itemId } : {}),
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
    const shippingValue = shippingUSD.trim() === "" ? 0 : Number(shippingUSD);
    if (!Number.isFinite(shippingValue) || shippingValue < 0 || !Number.isInteger(shippingValue)) {
      setError("Укажите корректную сумму доставки");
      return;
    }

    setNotice(null);
    setSaving(true);
    const addressPayload = supplierAddressId.startsWith("fw:")
      ? { forwarderAddressId: supplierAddressId.slice(3) }
      : supplierAddressId.startsWith("sa:")
        ? { supplierAddressId: supplierAddressId.slice(3) }
        : supplierAddressId
          ? { supplierAddressId }
          : orderId
            ? { supplierAddressId: null }
            : {};
    const response = await fetch(
      orderId ? `/api/admin/orders/${orderId}` : "/api/admin/orders",
      {
        method: orderId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId,
          warehouseId: warehouseId ? warehouseId : orderId ? null : undefined,
          ...addressPayload,
          ...(supplierOrderNumber.trim()
            ? { supplierOrderNumber: supplierOrderNumber.trim() }
            : orderId
              ? { supplierOrderNumber: null }
              : {}),
          currency: currency.trim().toUpperCase(),
          shippingUSD: shippingValue,
          status,
          exchangeRate: exchangeRate !== "" ? Number(exchangeRate) : orderId ? null : undefined,
          ...(exchangeRate !== "" ? { exchangeRateSource } : {}),
          ...(paymentDate
            ? { paidAt: new Date(`${paymentDate}T00:00:00`).toISOString() }
            : orderId
              ? { paidAt: null }
              : {}),
          comment: comment.trim(),
          ...(orderId ? {} : { idempotencyKey }),
          items: payloadItems,
        }),
      },
    ).catch(() => null);
    if (!response?.ok) {
      setSaving(false);
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? (orderId ? "Не удалось сохранить заказ" : "Не удалось создать заказ"));
      return;
    }
    const data = (await response.json()) as { order: PurchaseOrderView };
    if (!orderId && pendingPayment) {
      const remaining = Math.max(0, data.order.totalUSD - data.order.paidUSD);
      if (remaining > 0) {
        const paymentResponse = await fetch(`/api/admin/orders/${data.order.id}/payments`, {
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
            ...(paymentDate
              ? { paidAt: new Date(`${paymentDate}T00:00:00`).toISOString() }
              : {}),
            ...(exchangeRate.trim() !== ""
              ? { exchangeRate: Number(exchangeRate) }
              : {}),
            exchangeRateSource,
          }),
        }).catch(() => null);
        if (!paymentResponse?.ok) {
          setSaving(false);
          const paymentData = (await paymentResponse?.json().catch(() => null)) as {
            error?: string;
          } | null;
          setError(
            paymentData?.error
              ? `Заказ создан, но оплата не сохранена: ${paymentData.error}`
              : "Заказ создан, но оплата не сохранена",
          );
          return;
        }
      }
    }
    setSaving(false);
    router.push(`/orders/${orderId ?? data.order.id}`);
  };

  return (
    <AdminShell active="orders">
      <AdminPageHeader
        title={orderId ? (orderNumber ? `Заказ ${orderNumber}` : "Редактирование заказа") : "Новый заказ поставщику"}
        description={
          orderId
            ? "Редактирование состава и условий заказа поставщику"
            : "Закупка у поставщика: позиции и склад получения"
        }
        back={{ href: orderId ? `/orders/${orderId}` : "/", label: orderId ? "К заказу" : "К заказам" }}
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
      {notice ? (
        <div role="status" className={`mb-4 ${SUCCESS_BANNER_CLASS}`}>
          {notice}
        </div>
      ) : null}

      <form onSubmit={(event) => void save(event)} className="grid gap-4">
        <section className={`${CARD_CLASS} grid gap-4`}>
          <h2 className="text-base font-bold text-gray-900">Поставщик и склад</h2>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <FloatingSelect
              id="new-order-supplier"
              label="Поставщик"
              value={supplierId}
              onValueChange={changeSupplier}
              options={suppliers.map((supplier) => ({
                value: supplier.id,
                label: `${supplier.name} (${supplier.country || "—"})`,
              }))}
              required
            />
            <FloatingInput
              id="new-order-supplier-order-number"
              label="Номер заказа"
              value={supplierOrderNumber}
              onChange={setSupplierOrderNumber}
            />
            <FloatingInput
              id="new-order-shipping"
              label="Доставка"
              value={shippingUSD}
              onChange={setShippingUSD}
              inputMode="decimal"
            />
            <FloatingCurrencyInput
              id="new-order-currency"
              label="Валюта"
              value={currency}
              onChange={setCurrency}
            />
            <FloatingSelect
              id="new-order-status"
              label="Статус"
              value={status}
              onValueChange={setStatus}
              options={statusOptions}
            />
            <div>
              <FloatingSelect
                id="new-order-warehouse"
                label="Склад получения"
                value={warehouseId}
                onValueChange={setWarehouseId}
                options={filteredWarehouses.map((warehouse) => ({
                  value: warehouse.id,
                  label: `${warehouse.name}${warehouse.country ? ` (${warehouse.country})` : ""}`,
                }))}
              />
              {filteredWarehouses.length === 0 && selectedSupplier?.country ? (
                <p className="mt-1.5 text-xs text-gray-400">
                  В стране поставщика ({selectedSupplier.country}) нет складов — добавьте склад в
                  разделе «Склады»
                </p>
              ) : null}
            </div>
            <div className="lg:col-span-4">
              <FloatingSelect
                id="new-order-address"
                label="Адрес приёма заказа"
                value={supplierAddressId}
                onValueChange={setSupplierAddressId}
                options={addressOptions}
              />
              {addressOptions.length === 0 && supplierId ? (
                <p className="mt-1.5 text-xs text-gray-400">
                  У поставщика не выбран форвардер по умолчанию — адрес можно задать в
                  карточке поставщика
                </p>
              ) : null}
            </div>
            <div className="sm:col-span-2 lg:col-span-5">
              <FloatingInput
                id="new-order-comment"
                label="Комментарий"
                value={comment}
                onChange={setComment}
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
                  <FloatingInput
                    id={`item-codes-${index}`}
                    label="Коды площадок"
                    value={item.sourceCodes}
                    onChange={(value) => patchItem(index, { sourceCodes: value })}
                  />
                </div>
                <div className="lg:col-span-4">
                  <ProductSearchSelect
                    id={`item-name-${index}`}
                    label="Название"
                    products={products}
                    productId={item.productId}
                    name={item.name}
                    onType={(value) => patchItem(index, { productId: "", name: value })}
                    onPick={(product) =>
                      patchItem(index, {
                        productId: String(product.id),
                        name: catalogProductOrderName(product),
                        sourceCodes: catalogProductCodeValues(product.sourceCodes),
                      })
                    }
                    onClear={() => patchItem(index, { productId: "", name: "" })}
                    required
                  />
                </div>
                <div className="lg:col-span-1">
                  <FloatingInput
                    id={`item-qty-${index}`}
                    label="Кол-во"
                    value={item.quantity}
                    onChange={(value) => patchItem(index, { quantity: value })}
                    inputMode="numeric"
                    required
                  />
                </div>
                <div className="lg:col-span-2">
                  <FloatingInput
                    id={`item-price-${index}`}
                    label="Цена, USD"
                    value={item.unitUSD}
                    onChange={(value) => patchItem(index, { unitUSD: value })}
                    inputMode="decimal"
                    required
                  />
                </div>
                <div className="lg:col-span-2">
                  <FloatingInput
                    id={`item-comment-${index}`}
                    label="Комментарий"
                    value={item.comment}
                    onChange={(value) => patchItem(index, { comment: value })}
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

          <div className="flex flex-wrap items-center justify-end gap-6 border-t border-gray-100 pt-3 text-sm text-gray-700">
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
              {saving
                ? orderId
                  ? "Сохраняем…"
                  : "Создаём…"
                : orderId
                  ? "Сохранить изменения"
                  : "Создать заказ"}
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
        accountId={paymentAccountId}
        accountOptions={paymentAccountOptions(accounts)}
        onDateChange={setPaymentDate}
        onRateChange={setExchangeRate}
        onSourceChange={setExchangeRateSource}
        onAccountChange={choosePaymentAccount}
        onSubmit={() => void savePayment()}
        error={paymentError}
      />
    </AdminShell>
  );
}
