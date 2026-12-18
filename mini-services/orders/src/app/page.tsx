"use client";

// Админка заказов orders: вход по паролю админки (cookie km_admin),
// список с фильтром и поиском, карточка заказа и смена статуса.
// При смене статуса API best-effort уведомляет сайт (Telegram).
// Тема (светлая/тёмная) хранится в localStorage.

import { useCallback, useEffect, useState } from "react";

interface AdminOrderItem {
  id: string;
  productId: number;
  name: string;
  nameOriginal: string;
  sourceCodes: string;
  price: number;
  quantity: number;
  shipperFee: number;
  image: string;
}

interface AdminOrder {
  id: string;
  userId: string | null;
  number: string;
  status: string;
  total: number;
  delivery: string;
  payment: string;
  customerName: string;
  phone: string;
  email: string | null;
  address: string | null;
  comment: string | null;
  createdAt: string;
  items: AdminOrderItem[];
}

const STATUSES = [
  ["new", "Заказ оформлен"],
  ["paid", "Оплачен"],
  ["shipped", "Отправлен"],
  ["ready", "Готов к выдаче"],
  ["cancelled", "Отменён"],
] as const;

const STATUS_LABELS: Record<string, string> = Object.fromEntries(STATUSES);
const STATUS_COLORS: Record<string, string> = {
  new: "#CC0000",
  paid: "#0f7b3f",
  shipped: "#1d4ed8",
  ready: "#b45309",
  cancelled: "#6b7280",
};

const DELIVERY_LABELS: Record<string, string> = { pickup: "Самовывоз", courier: "Доставка" };
const PAYMENT_LABELS: Record<string, string> = { card: "Картой", cash: "При получении" };

const THEME_KEY = "orders-admin-theme";

interface Palette {
  page: string;
  text: string;
  muted: string;
  card: string;
  border: string;
  inputBg: string;
  inputBorder: string;
  inputText: string;
  secondaryBg: string;
  secondaryText: string;
  accent: string;
  rowBorder: string;
}

const LIGHT: Palette = {
  page: "#f7f7f7",
  text: "#1f1f1f",
  muted: "#666",
  card: "#ffffff",
  border: "#e5e5e5",
  inputBg: "#ffffff",
  inputBorder: "#d4d4d4",
  inputText: "#1f1f1f",
  secondaryBg: "#ffffff",
  secondaryText: "#333333",
  accent: "#CC0000",
  rowBorder: "#eeeeee",
};

const DARK: Palette = {
  page: "#121212",
  text: "#f0f0f0",
  muted: "#9a9a9a",
  card: "#1c1c1c",
  border: "#333333",
  inputBg: "#242424",
  inputBorder: "#444444",
  inputText: "#f0f0f0",
  secondaryBg: "#1c1c1c",
  secondaryText: "#dddddd",
  accent: "#ff6b6b",
  rowBorder: "#2e2e2e",
};

function formatRub(value: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(value)} ₽`;
}

function statusLabel(value: string): string {
  return STATUS_LABELS[value] ?? value;
}

const SOURCE_CODE_LABELS: Record<string, string> = {
  amazon: "Amazon",
  target: "Target",
  walmart: "Walmart",
  mattel: "Mattel",
  sku: "SKU",
  upc: "UPC/EAN",
};

// sourceCodes хранится JSON-строкой из админки каталога; битый/пустой - []
function parseSourceCodes(value: string): [string, string][] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return Object.entries(SOURCE_CODE_LABELS).flatMap(([key, label]) =>
      typeof parsed[key] === "string" && parsed[key] ? [[label, parsed[key] as string]] : [],
    );
  } catch {
    return [];
  }
}

// Минипостер позиции: битая/относительная картинка (старые заказы) - заглушка
function ItemThumb({ src, border }: { src: string; border: string }) {
  const [failed, setFailed] = useState(false);
  const box: React.CSSProperties = {
    display: "inline-block",
    width: 40,
    height: 40,
    borderRadius: 6,
    border: `1px solid ${border}`,
  };
  if (!src || failed) return <span style={{ ...box, background: "rgba(128, 128, 128, 0.25)" }} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={40}
      height={40}
      onError={() => setFailed(true)}
      style={{ ...box, objectFit: "cover" }}
    />
  );
}

function MailIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-10 6L2 7" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

export default function OrdersAdminPage() {
  const [dark, setDark] = useState(false);
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [orders, setOrders] = useState<AdminOrder[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [newCount, setNewCount] = useState(0);
  const [selected, setSelected] = useState<AdminOrder | null>(null);
  const [draftStatus, setDraftStatus] = useState("new");
  const [saving, setSaving] = useState(false);

  const p = dark ? DARK : LIGHT;

  // Сумма позиций и стоимость доставки: total заказа включает доставку,
  // отдельного поля нет - восстанавливаем вычитанием.
  const itemsSum =
    selected?.items.reduce(
      (sum, item) => sum + item.price * item.quantity + item.shipperFee * item.quantity,
      0,
    ) ?? 0;
  const deliveryCost = selected ? Math.max(0, selected.total - itemsSum) : 0;

  useEffect(() => {
    try {
      setDark(window.localStorage.getItem(THEME_KEY) === "dark");
    } catch {
      /* localStorage недоступен - остаёмся на светлой */
    }
  }, []);

  const toggleTheme = () => {
    setDark((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
      } catch {
        /* игнорируем */
      }
      return next;
    });
  };

  // offset > 0 - дозагрузка («Показать ещё») с добавлением к списку
  const load = useCallback(
    (offset = 0) => {
      setError(false);
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (search) params.set("q", search);
      if (offset > 0) params.set("offset", String(offset));
      fetch(`/api/admin/orders?${params.toString()}`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
        .then((data: { orders: AdminOrder[]; total: number }) => {
          setOrders((current) =>
            offset > 0 && current ? [...current, ...data.orders] : data.orders,
          );
          setTotal(data.total);
        })
        .catch(() => setError(true));
      fetch("/api/admin/orders?count=1", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
        .then((data: { count: number }) => setNewCount(data.count))
        .catch(() => {});
    },
    [statusFilter, search],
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

  // Карточка заказа - модальная панель: Escape закрывает
  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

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

  const openOrder = (order: AdminOrder) => {
    setSelected(order);
    setDraftStatus(order.status);
  };

  const saveStatus = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/orders/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: draftStatus }),
      });
      if (!response.ok) return;
      setSelected(null);
      load();
    } finally {
      setSaving(false);
    }
  };

  // Общие стили текущей палитры
  const card: React.CSSProperties = {
    background: p.card,
    border: `1px solid ${p.border}`,
    borderRadius: 12,
    padding: 16,
    color: p.text,
  };
  // Блок карточки заказа: отдельная рамка с заголовком, как карточки на сайте
  const block: React.CSSProperties = {
    border: `1px solid ${p.border}`,
    borderRadius: 10,
    padding: "12px 14px",
    display: "grid",
    gap: 6,
  };
  const blockTitle: React.CSSProperties = {
    margin: 0,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: p.muted,
  };
  const iconRow: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 6,
    color: p.muted,
  };
  const input: React.CSSProperties = {
    height: 38,
    padding: "0 12px",
    border: `1px solid ${p.inputBorder}`,
    borderRadius: 8,
    fontSize: 14,
    background: p.inputBg,
    color: p.inputText,
  };
  const button: React.CSSProperties = {
    height: 38,
    padding: "0 16px",
    border: "none",
    borderRadius: 8,
    background: "#CC0000",
    color: "#fff",
    fontWeight: 600,
    fontSize: 14,
    cursor: "pointer",
  };
  const secondary: React.CSSProperties = {
    ...button,
    background: p.secondaryBg,
    color: p.secondaryText,
    border: `1px solid ${p.inputBorder}`,
  };
  const themeButton: React.CSSProperties = {
    ...secondary,
    width: 38,
    padding: 0,
    fontSize: 16,
  };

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
          {STATUSES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <section style={card}>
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
                <th style={{ padding: 6 }}>Сумма</th>
                <th style={{ padding: 6 }}>Доставка</th>
                <th style={{ padding: 6 }}>Статус</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6 }}>
                    <button
                      type="button"
                      onClick={() => openOrder(order)}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        font: "inherit",
                        fontWeight: 700,
                        color: p.accent,
                        cursor: "pointer",
                        textDecoration: "underline",
                      }}
                    >
                      {order.number}
                    </button>
                  </td>
                  <td style={{ padding: 6 }}>
                    {new Date(order.createdAt).toLocaleDateString("ru-RU")}
                  </td>
                  <td style={{ padding: 6 }}>
                    {order.customerName}
                    <br />
                    <span style={{ color: p.muted, fontSize: 12 }}>{order.phone}</span>
                  </td>
                  <td style={{ padding: 6, whiteSpace: "nowrap" }}>{formatRub(order.total)}</td>
                  <td style={{ padding: 6 }}>{DELIVERY_LABELS[order.delivery] ?? order.delivery}</td>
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

      {selected ? (
        // Оверлей поверх страницы: карточка не уезжает вниз при длинном списке
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Заказ ${selected.number}`}
          onClick={() => setSelected(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 50,
            background: "rgba(0, 0, 0, 0.55)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            padding: 24,
            overflowY: "auto",
          }}
        >
          <section
            onClick={(event) => event.stopPropagation()}
            style={{ ...card, width: "100%", maxWidth: 640, marginTop: 40, marginBottom: 40 }}
          >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Заказ {selected.number}</h2>
            <button type="button" onClick={() => setSelected(null)} style={secondary}>
              Закрыть
            </button>
          </div>

          <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
            {/* 1. Сводка заказа */}
            <section style={block}>
              <h3 style={blockTitle}>Заказ</h3>
              <p style={{ margin: 0 }}>
                {new Date(selected.createdAt).toLocaleDateString("ru-RU")} в{" "}
                {new Date(selected.createdAt).toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                · {DELIVERY_LABELS[selected.delivery] ?? selected.delivery} ·{" "}
                {PAYMENT_LABELS[selected.payment] ?? selected.payment}
              </p>
              {selected.comment ? (
                <p style={{ margin: 0, color: p.muted }}>Комментарий: {selected.comment}</p>
              ) : null}
            </section>

            {/* 2. Покупатель */}
            <section style={block}>
              <h3 style={blockTitle}>Покупатель</h3>
              <strong style={{ fontSize: 15 }}>{selected.customerName}</strong>
              {selected.email ? (
                <span style={iconRow}>
                  <MailIcon /> {selected.email}
                </span>
              ) : null}
              <span style={iconRow}>
                <PhoneIcon /> {selected.phone}
              </span>
            </section>

            {/* 3. Адрес */}
            {selected.address ? (
              <section style={block}>
                <h3 style={blockTitle}>Адрес</h3>
                <div style={{ ...iconRow, alignItems: "flex-start" }}>
                  <span style={{ marginTop: 2 }}>
                    <PinIcon />
                  </span>
                  {/* Хранится одной строкой из оформления: показываем построчно,
                      без разбора на область/индекс/город */}
                  <span style={{ whiteSpace: "pre-line", color: p.muted }}>
                    {selected.address
                      .split(",")
                      .map((part) => part.trim())
                      .filter(Boolean)
                      .join("\n")}
                  </span>
                </div>
              </section>
            ) : null}

            {/* 4. Содержимое заказа */}
            <section style={block}>
              <h3 style={blockTitle}>Содержимое заказа</h3>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr style={{ textAlign: "left", color: p.muted }}>
                    <th style={{ padding: 6 }} aria-label="Постер" />
                    <th style={{ padding: 6 }}>Название</th>
                    <th style={{ padding: 6 }}>Код</th>
                    <th style={{ padding: 6 }}>Кол-во</th>
                    <th style={{ padding: 6, textAlign: "right" }}>Стоимость</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.items.map((item) => (
                    <tr key={item.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                      <td style={{ padding: 6, width: 52 }}>
                        <ItemThumb src={item.image} border={p.border} />
                      </td>
                      <td style={{ padding: 6 }}>
                        {item.nameOriginal ? (
                          <span style={{ display: "block", color: p.muted, fontSize: 12 }}>
                            {item.nameOriginal}
                          </span>
                        ) : null}
                        <span style={{ display: "block", fontWeight: 600 }}>{item.name}</span>
                      </td>
                      <td style={{ padding: 6, color: p.muted, whiteSpace: "nowrap" }}>
                        {parseSourceCodes(item.sourceCodes).length === 0 ? (
                          `#${item.productId}`
                        ) : (
                          <span style={{ display: "grid", gap: 2 }}>
                            {parseSourceCodes(item.sourceCodes).map(([label, code]) => (
                              <span key={label} style={{ fontSize: 12 }}>
                                {label}: {code}
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: 6, whiteSpace: "nowrap" }}>×{item.quantity}</td>
                      <td style={{ padding: 6, textAlign: "right", whiteSpace: "nowrap" }}>
                        {formatRub(item.price * item.quantity + item.shipperFee * item.quantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ display: "grid", justifyItems: "end", gap: 4, marginTop: 4 }}>
                <span>Доставка: {formatRub(deliveryCost)}</span>
                <span style={{ fontWeight: 800, fontSize: 16 }}>
                  Итого: {formatRub(selected.total)}
                </span>
              </div>
            </section>

            {/* 5. Статус */}
            <section style={block}>
              <h3 style={blockTitle}>Статус</h3>
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <select
                  value={draftStatus}
                  onChange={(event) => setDraftStatus(event.target.value)}
                  aria-label="Новый статус заказа"
                  style={input}
                >
                  {!STATUS_LABELS[selected.status] ? (
                    <option value={selected.status} disabled>
                      {selected.status} (устаревший)
                    </option>
                  ) : null}
                  {STATUSES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={saving || draftStatus === selected.status || !STATUS_LABELS[draftStatus]}
                  onClick={() => void saveStatus()}
                  style={{ ...button, opacity: saving ? 0.6 : 1 }}
                >
                  Сохранить статус
                </button>
              </div>
              <p style={{ color: p.muted, fontSize: 12, margin: 0 }}>
                При смене статуса покупатель получит уведомление в Телеграм, если он подключён.
              </p>
            </section>
          </div>
        </section>
        </div>
      ) : null}
    </main>
  );
}
