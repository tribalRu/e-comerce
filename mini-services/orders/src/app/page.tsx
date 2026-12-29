"use client";

// Админка заказов orders: вход по паролю админки (cookie km_admin),
// список с фильтром и поиском, карточка заказа и смена статуса.
// При смене статуса API best-effort уведомляет сайт (Telegram).
// Тема (светлая/тёмная) хранится в localStorage.

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/admin-header";
import { ProductMultiCombobox } from "@/components/product-multi-combobox";
import { adminStyles, formatRub, useAdminTheme } from "@/lib/admin-theme";
import {
  DELIVERY_FILTERS,
  STATUS_COLORS,
  STATUS_OPTIONS,
  deliveryLabel,
  statusLabel,
  type AdminOrder,
} from "@/lib/order-ui";

interface ProductOption {
  productId: number;
  name: string;
}

// Пиктограммы глаза для переключателя «Скрывать отменённые» (без зависимостей)
function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.9 4.24A10.4 10.4 0 0 1 12 4c6.5 0 10 7 10 7a17.7 17.7 0 0 1-3.06 4.24" />
      <path d="M6.6 6.6A17.6 17.6 0 0 0 2 11s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6" />
      <path d="M14.12 14.12A3 3 0 0 1 9.88 9.88" />
      <path d="m2 2 20 20" />
    </svg>
  );
}

export default function OrdersAdminPage() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [orders, setOrders] = useState<AdminOrder[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [deliveryFilter, setDeliveryFilter] = useState("all");
  // Переключатель-глаз: скрывать отменённые заказы из списка
  const [hideCancelled, setHideCancelled] = useState(false);
  // Пустой массив - все товары, иначе заказы с любым из выбранных
  const [productFilter, setProductFilter] = useState<number[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  // Счётчики по выбранному товару: сколько покупателей и заказов с ним
  const [buyersCount, setBuyersCount] = useState<number | null>(null);
  const [productOrdersCount, setProductOrdersCount] = useState<number | null>(null);
  const [newCount, setNewCount] = useState(0);
  // offset > 0 - дозагрузка («Показать ещё») с добавлением к списку
  const load = useCallback(
    (offset = 0) => {
      setError(false);
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (hideCancelled) params.set("hideCancelled", "1");
      if (search) params.set("q", search);
      if (productFilter.length > 0) params.set("productIds", productFilter.join(","));
      if (deliveryFilter === "pickup" || deliveryFilter === "courier") {
        params.set("delivery", deliveryFilter);
      } else if (deliveryFilter !== "all") {
        params.set("carrier", deliveryFilter);
      }
      if (offset > 0) params.set("offset", String(offset));
      fetch(`/api/admin/orders?${params.toString()}`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
        .then(
          (data: {
            orders: AdminOrder[];
            total: number;
            buyersCount: number | null;
            productOrdersCount: number | null;
          }) => {
            setOrders((current) =>
              offset > 0 && current ? [...current, ...data.orders] : data.orders,
            );
            setTotal(data.total);
            setBuyersCount(data.buyersCount);
            setProductOrdersCount(data.productOrdersCount);
          },
        )
        .catch(() => setError(true));
      fetch("/api/admin/orders?count=1", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
        .then((data: { count: number }) => setNewCount(data.count))
        .catch(() => {});
    },
    [statusFilter, search, deliveryFilter, productFilter, hideCancelled],
  );

  useEffect(() => {
    fetch("/api/admin/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { admin: boolean }) => setAdmin(data.admin))
      .catch(() => setAdmin(false));
  }, []);

  useEffect(() => {
    if (admin) load();
  }, [admin, load]);

  // Справочник товаров для фильтра: один раз за сессию админки
  // shortcut: новый товар появится в фильтре только после перезагрузки страницы
  useEffect(() => {
    if (!admin) return;
    fetch("/api/admin/orders?products=1", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { products: ProductOption[] }) => setProducts(data.products))
      .catch(() => {});
  }, [admin]);

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoginError(null);
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setLoginError(data?.error ?? "Не удалось войти");
      return;
    }
    setPassword("");
    setAdmin(true);
  };

  const { page, card, input, button, secondary, themeButton } = adminStyles(p);

  if (admin === null) {
    return <main style={page}>Загружаем…</main>;
  }

  if (!admin) {
    return (
      <main
        style={{
          padding: 24,
          maxWidth: 360,
          minHeight: "100vh",
          boxSizing: "border-box",
          background: p.page,
          color: p.text,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1 style={{ fontSize: 22, marginTop: 0 }}>Заказы — вход</h1>
          <button type="button" onClick={toggleTheme} style={themeButton} aria-label="Переключить тему">
            {dark ? "☀️" : "🌙"}
          </button>
        </div>
        <form onSubmit={(event) => void login(event)} style={{ ...card, display: "grid", gap: 12 }}>
          <label htmlFor="admin-password" style={{ fontSize: 14, fontWeight: 600 }}>
            Пароль администратора
          </label>
          <input
            id="admin-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            style={input}
            autoComplete="current-password"
          />
          <button type="submit" style={button}>
            Войти
          </button>
          {loginError ? <p style={{ color: "#A80000", margin: 0 }}>{loginError}</p> : null}
        </form>
      </main>
    );
  }

  return (
    <main style={page}>
      <AdminHeader
        title={
          <>
            Заказы{" "}
            {newCount > 0 ? (
              <span
                style={{
                  background: "#CC0000",
                  color: "#fff",
                  borderRadius: 999,
                  padding: "2px 8px",
                  fontSize: 13,
                }}
              >
                новых: {newCount}
              </span>
            ) : null}
          </>
        }
        extra={
          <>
            <a
              href="/customer-orders"
              style={{
                ...secondary,
                display: "inline-flex",
                alignItems: "center",
                textDecoration: "none",
              }}
            >
              Заказы покупателей
            </a>
            <a
              href="/analytics"
              style={{
                ...secondary,
                display: "inline-flex",
                alignItems: "center",
                textDecoration: "none",
              }}
            >
              Аналитика
            </a>
            <a
              href="/banks"
              style={{
                ...secondary,
                display: "inline-flex",
                alignItems: "center",
                textDecoration: "none",
              }}
            >
              Банки
            </a>
            <a
              href="/delivery-terms"
              style={{
                ...secondary,
                display: "inline-flex",
                alignItems: "center",
                textDecoration: "none",
              }}
            >
              Сроки
            </a>
          </>
        }
        dark={dark}
        p={p}
        toggleTheme={toggleTheme}
      />

      <div style={{ ...card, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(query.trim());
          }}
          style={{ display: "flex", gap: 8 }}
        >
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Номер, имя или телефон"
            aria-label="Поиск заказов"
            style={{ ...input, width: 240 }}
          />
          <button type="submit" style={secondary}>
            Найти
          </button>
        </form>
        <select
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value);
            // Явно выбранные «Отменённые» не должны скрываться переключателем
            if (event.target.value === "cancelled") setHideCancelled(false);
          }}
          aria-label="Фильтр по статусу"
          style={input}
        >
          <option value="all">Все статусы</option>
          {STATUS_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={deliveryFilter}
          onChange={(event) => setDeliveryFilter(event.target.value)}
          aria-label="Фильтр по доставке"
          style={input}
        >
          {DELIVERY_FILTERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setHideCancelled((value) => !value)}
          title="Скрывать отменённые"
          aria-label="Скрывать отменённые"
          aria-pressed={hideCancelled}
          style={{
            ...secondary,
            width: 38,
            padding: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            background: hideCancelled ? p.accent : secondary.background,
            color: hideCancelled ? "#fff" : secondary.color,
            borderColor: hideCancelled ? p.accent : p.inputBorder,
          }}
        >
          {hideCancelled ? <EyeOffIcon /> : <EyeIcon />}
        </button>
        <ProductMultiCombobox
          products={products}
          value={productFilter}
          onChange={setProductFilter}
          p={p}
        />
        {productFilter.length > 0 && buyersCount !== null ? (
          <span style={{ fontSize: 13, color: p.muted }}>
            Покупателей: {buyersCount} · Заказов: {productOrdersCount ?? 0}
          </span>
        ) : null}
      </div>

      <section style={{ ...card, overflowX: "auto" }}>
        {error ? (
          <p style={{ margin: 0, color: "#A80000" }}>
            Не удалось загрузить заказы.{" "}
            <button type="button" onClick={() => load()} style={{ ...button, height: 28, padding: "0 10px" }}>
              Повторить
            </button>
          </p>
        ) : orders === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : orders.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Заказов нет.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: p.muted }}>
                <th style={{ padding: 6 }}>Номер</th>
                <th style={{ padding: 6 }}>Дата</th>
                <th style={{ padding: 6 }}>Покупатель</th>
                <th style={{ padding: 6 }}>Содержимое</th>
                <th style={{ padding: 6 }}>Сумма</th>
                <th style={{ padding: 6 }}>Доставка</th>
                <th style={{ padding: 6 }}>Статус</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6 }}>
                    <a
                      href={`/orders/${order.id}`}
                      style={{
                        fontWeight: 700,
                        color: p.accent,
                        textDecoration: "underline",
                      }}
                    >
                      {order.number}
                    </a>
                  </td>
                  <td style={{ padding: 6 }}>
                    {new Date(order.createdAt).toLocaleDateString("ru-RU")}
                  </td>
                  <td style={{ padding: 6 }}>
                    {order.customerName}
                    <br />
                    <span style={{ color: p.muted, fontSize: 12 }}>{order.phone}</span>
                  </td>
                  <td style={{ padding: 6, minWidth: 200 }}>
                    {order.items.length === 0 ? (
                      <span style={{ color: p.muted }}>—</span>
                    ) : (
                      <span style={{ display: "grid", gap: 2 }}>
                        {order.items.map((item) => (
                          <span key={item.id}>
                            {item.quantity > 1 ? `${item.quantity}× ` : ""}
                            {item.nameOriginal || item.name}
                            {item.quantity > 1 ? (
                              <span style={{ color: p.muted }}> · {formatRub(item.price)}/шт</span>
                            ) : null}
                          </span>
                        ))}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                    {formatRub(order.total)}
                    {order.paidAmount > 0 ? (
                      <span
                        style={{
                          display: "block",
                          fontSize: 12,
                          color: order.paidAmount >= order.total ? "#0f7b3f" : "#b45309",
                        }}
                      >
                        {order.paidAmount >= order.total
                          ? "оплачено"
                          : `оплачено ${formatRub(order.paidAmount)}`}
                      </span>
                    ) : order.prepaymentExpected > 0 ? (
                      <span style={{ display: "block", fontSize: 12, color: "#b45309" }}>
                        предоплата {formatRub(order.prepaymentExpected)}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6 }}>{deliveryLabel(order)}</td>
                  <td style={{ padding: 6 }}>
                    <span style={{ color: STATUS_COLORS[order.status] ?? p.text, fontWeight: 600 }}>
                      {statusLabel(order.status)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {orders && orders.length > 0 && orders.length < total ? (
          <div style={{ marginTop: 12, display: "flex", justifyContent: "center" }}>
            <button type="button" onClick={() => load(orders.length)} style={secondary}>
              Показать ещё ({orders.length} из {total})
            </button>
          </div>
        ) : null}
      </section>

    </main>
  );
}
