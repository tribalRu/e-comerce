"use client";

// Админка заказов orders: вход по паролю админки (cookie km_admin),
// список с фильтром и поиском, карточка заказа и смена статуса.
// При смене статуса API best-effort уведомляет сайт (Telegram).
// Тема (светлая/тёмная) хранится в localStorage.

import { useCallback, useEffect, useState } from "react";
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
    [statusFilter, search, deliveryFilter, productFilter],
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

  const logout = async () => {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null);
    setAdmin(false);
    setOrders(null);
  };

  const { card, input, button, secondary, themeButton } = adminStyles(p);

  if (admin === null) {
    return (
      <main style={{ padding: 24, minHeight: "100vh", background: p.page, color: p.text }}>
        Загружаем…
      </main>
    );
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
    <main
      style={{
        padding: 24,
        display: "grid",
        gap: 16,
        // Без этого грид растягивает auto-строки на всю высоту (100vh):
        // карточки получали огромные пустые поля
        alignContent: "start",
        minHeight: "100vh",
        boxSizing: "border-box",
        background: p.page,
        color: p.text,
      }}
    >
      <header style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>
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
        </h1>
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
        <button type="button" onClick={toggleTheme} style={themeButton} aria-label="Переключить тему">
          {dark ? "☀️" : "🌙"}
        </button>
        <button type="button" onClick={() => void logout()} style={secondary}>
          Выйти
        </button>
      </header>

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
          <button type="submit" style={{ ...button, background: p.secondaryBg, color: p.secondaryText, border: `1px solid ${p.inputBorder}` }}>
            Найти
          </button>
        </form>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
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
