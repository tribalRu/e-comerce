"use client";

// Админка заказов orders: вход по паролю админки (cookie km_admin),
// список с фильтром и поиском, карточка заказа и смена статуса.
// При смене статуса API best-effort уведомляет сайт (Telegram).
// Тема (светлая/тёмная) хранится в localStorage.

import { useCallback, useEffect, useState } from "react";
import { formatRub, useAdminTheme } from "@/lib/admin-theme";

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
  prepaymentExpected: number;
  paidAmount: number;
  payments: {
    id: string;
    sequence: number;
    amount: number;
    kind: string;
    comment: string;
    createdAt: string;
  }[];
  delivery: string;
  carrier: string;
  payment: string;
  customerName: string;
  phone: string;
  email: string | null;
  address: string | null;
  addressRegion: string;
  addressCity: string;
  addressStreet: string;
  addressLine2: string;
  postalCode: string;
  comment: string | null;
  createdAt: string;
  items: AdminOrderItem[];
}

interface ProductOption {
  productId: number;
  name: string;
}

const STATUSES = [
  ["new", "Заказ оформлен"],
  ["prepayment", "Предоплата"],
  ["paid", "Оплачен"],
  ["shipped", "Отправлен"],
  ["ready", "Готов к выдаче"],
  ["delivered", "Доставлен"],
  ["cancelled", "Отменён"],
] as const;

const STATUS_LABELS: Record<string, string> = Object.fromEntries(STATUSES);
const STATUS_COLORS: Record<string, string> = {
  new: "#CC0000",
  paid: "#0f7b3f",
  shipped: "#1d4ed8",
  ready: "#b45309",
  delivered: "#0f7b3f",
  cancelled: "#6b7280",
};

const DELIVERY_LABELS: Record<string, string> = { pickup: "Самовывоз", courier: "Доставка" };
const CARRIER_LABELS: Record<string, string> = {
  post: "Почта России",
  yandex: "Яндекс Доставка",
  ozon: "OZON Доставка",
};
// Один select фильтра: значение кодирует и способ доставки, и ТК
const DELIVERY_FILTERS = [
  ["all", "Все доставки"],
  ["pickup", "Самовывоз"],
  ["courier", "Доставка (любая ТК)"],
  ["post", "Почта России"],
  ["yandex", "Яндекс Доставка"],
  ["ozon", "OZON Доставка"],
] as const;
const PAYMENT_LABELS: Record<string, string> = { card: "Картой", cash: "При получении" };

function statusLabel(value: string): string {
  return STATUS_LABELS[value] ?? value;
}

// Способ доставки: для ТК - название компании, а не общее «Доставка»
function deliveryLabel(order: { delivery: string; carrier: string }): string {
  if (order.delivery === "pickup") return DELIVERY_LABELS.pickup;
  return CARRIER_LABELS[order.carrier] ?? DELIVERY_LABELS.courier;
}

const SOURCE_CODE_LABELS: Record<string, string> = {
  amazon: "Amazon",
  target: "Target",
  walmart: "Walmart",
  mattel: "Mattel",
  sku: "SKU",
  upc: "UPC/EAN",
};

// Бейдж статуса в шапке карточки: цвет фона и текста по статусу
const STATUS_BADGE_STYLES: Record<string, { background: string; color: string }> = {
  new: { background: "#E8EFFD", color: "#1d4ed8" },
  prepayment: { background: "#FDF1E2", color: "#b45309" },
  paid: { background: "#E7F6EC", color: "#0f7b3f" },
  shipped: { background: "#E8EFFD", color: "#1d4ed8" },
  ready: { background: "#FDF1E2", color: "#b45309" },
  delivered: { background: "#E7F6EC", color: "#0f7b3f" },
  cancelled: { background: "#ECECEC", color: "#6b7280" },
};

// Копирование в буфер: clipboard API есть только в secure context, поэтому
// по HTTP (LAN) - fallback через execCommand.
async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // переходим к fallback
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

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

// Минипостер позиции: нет/битая картинка (старые заказы) - иконка товара
function ItemThumb({ src, border }: { src: string; border: string }) {
  const [failed, setFailed] = useState(false);
  const box: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 56,
    height: 56,
    borderRadius: 8,
    border: `1px solid ${border}`,
    background: "rgba(128, 128, 128, 0.15)",
    color: "#888",
    overflow: "hidden",
    flexShrink: 0,
  };
  if (!src || failed) {
    return (
      <span style={box}>
        <ProductIcon />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={56}
      height={56}
      onError={() => setFailed(true)}
      style={{ ...box, objectFit: "cover", background: "none" }}
    />
  );
}

// Базовая SVG-обёртка иконок (без внешних зависимостей)
function IconBase({ children, size = 16 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      {children}
    </svg>
  );
}

function MailIcon() {
  return (
    <IconBase>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-10 6L2 7" />
    </IconBase>
  );
}

function PhoneIcon() {
  return (
    <IconBase>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
    </IconBase>
  );
}

function PinIcon() {
  return (
    <IconBase>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </IconBase>
  );
}

function ClockIcon() {
  return (
    <IconBase>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </IconBase>
  );
}

function PackageIcon() {
  return (
    <IconBase>
      <path d="m7.5 4.27 9 5.15" />
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </IconBase>
  );
}

function CardIcon() {
  return (
    <IconBase>
      <rect width="20" height="14" x="2" y="5" rx="2" />
      <line x1="2" x2="22" y1="10" y2="10" />
    </IconBase>
  );
}

function CopyIcon() {
  return (
    <IconBase>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </IconBase>
  );
}

function CloseIcon() {
  return (
    <IconBase>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </IconBase>
  );
}

function ProductIcon() {
  return (
    <IconBase size={22}>
      <path d="m7.5 4.27 9 5.15" />
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </IconBase>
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
  const [productFilter, setProductFilter] = useState("");
  const [products, setProducts] = useState<ProductOption[]>([]);
  // Счётчики по выбранному товару: сколько покупателей и заказов с ним
  const [buyersCount, setBuyersCount] = useState<number | null>(null);
  const [productOrdersCount, setProductOrdersCount] = useState<number | null>(null);
  const [newCount, setNewCount] = useState(0);
  const [selected, setSelected] = useState<AdminOrder | null>(null);
  const [draftStatus, setDraftStatus] = useState("new");
  // Чекбокс «Уведомить в Telegram»: по умолчанию да, менеджер может отключить
  const [notifyTelegram, setNotifyTelegram] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Ручная оплата в карточке заказа
  const [paymentAmount, setPaymentAmount] = useState("");

  // Сумма позиций и стоимость доставки: total заказа включает доставку,
  // отдельного поля нет - восстанавливаем вычитанием.
  const itemsSum =
    selected?.items.reduce(
      (sum, item) => sum + item.price * item.quantity + item.shipperFee * item.quantity,
      0,
    ) ?? 0;
  const deliveryCost = selected ? Math.max(0, selected.total - itemsSum) : 0;
  // Остаток к оплате и признак полной оплаты
  const remaining = selected ? Math.max(0, selected.total - selected.paidAmount) : 0;

  // Адрес: части из заказа, если есть; иначе готовая строка
  const addressParts = selected
    ? [
        selected.postalCode,
        selected.addressRegion,
        selected.addressCity,
        [selected.addressStreet, selected.addressLine2].filter(Boolean).join(", "),
      ].filter(Boolean)
    : [];

  // offset > 0 - дозагрузка («Показать ещё») с добавлением к списку
  const load = useCallback(
    (offset = 0) => {
      setError(false);
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (search) params.set("q", search);
      if (productFilter) params.set("productId", productFilter);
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
    setNotifyTelegram(true);
    setCopied(null);
  };

  const saveStatus = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/orders/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: draftStatus, notifyTelegram }),
      });
      if (!response.ok) return;
      setSelected(null);
      load();
    } finally {
      setSaving(false);
    }
  };

  // Ручная запись оплаты: предоплата, доплата или произвольная сумма
  const recordOrderPayment = async (amount: number) => {
    if (!selected || !Number.isFinite(amount) || amount === 0) return;
    const response = await fetch(`/api/admin/orders/${selected.id}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount }),
    }).catch(() => null);
    if (!response?.ok) return;
    const data = (await response.json()) as { order: AdminOrder };
    setSelected(data.order);
    setPaymentAmount("");
    load();
  };

  const copyContact = async (value: string) => {
    if (!(await copyText(value))) return;
    setCopied(value);
    window.setTimeout(() => setCopied((current) => (current === value ? null : current)), 1500);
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
  const chip: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 10px",
    borderRadius: 999,
    border: `1px solid ${p.border}`,
    fontSize: 13,
    color: p.muted,
  };
  const contactLink: React.CSSProperties = {
    color: "inherit",
    textDecoration: "underline",
    overflowWrap: "anywhere",
  };
  const copyButton: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 22,
    height: 22,
    padding: 0,
    border: "none",
    borderRadius: 6,
    background: "none",
    color: "inherit",
    cursor: "pointer",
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
          {STATUSES.map(([value, label]) => (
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
        <select
          value={productFilter}
          onChange={(event) => setProductFilter(event.target.value)}
          aria-label="Фильтр по товару"
          style={{ ...input, maxWidth: 320 }}
        >
          <option value="">Все товары</option>
          {products.map((product) => (
            <option key={product.productId} value={String(product.productId)}>
              {product.name}
            </option>
          ))}
        </select>
        {productFilter && buyersCount !== null ? (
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
            style={{
              ...card,
              width: "100%",
              maxWidth: 860,
              marginTop: 40,
              marginBottom: 40,
              padding: 0,
              display: "flex",
              flexDirection: "column",
              maxHeight: "calc(100vh - 80px)",
              overflow: "hidden",
            }}
          >
            {/* Копирование контактов: иконка появляется при наведении и фокусе */}
            <style>{`
              .contact-copy { opacity: 0; transition: opacity 120ms; }
              .contact-row:hover .contact-copy, .contact-copy:focus-visible { opacity: 1; }
            `}</style>

            {/* Шапка: номер, текущий статус и закрытие */}
            <header
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "16px 24px",
                borderBottom: `1px solid ${p.border}`,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 18 }}>Заказ {selected.number}</h2>
              <span
                style={{
                  padding: "2px 10px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                  ...(STATUS_BADGE_STYLES[selected.status] ?? {
                    background: "rgba(128, 128, 128, 0.2)",
                    color: p.text,
                  }),
                }}
              >
                <span aria-hidden="true">●</span> {statusLabel(selected.status)}
              </span>
              {selected.paidAmount > 0 ? (
                <span
                  style={{
                    padding: "2px 10px",
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    background: selected.paidAmount >= selected.total ? "#E7F6EC" : "#FDF1E2",
                    color: selected.paidAmount >= selected.total ? "#0f7b3f" : "#b45309",
                  }}
                >
                  {selected.paidAmount >= selected.total
                    ? "Полностью оплачено"
                    : `Оплачено ${formatRub(selected.paidAmount)} · остаток ${formatRub(
                        Math.max(0, selected.total - selected.paidAmount),
                      )}`}
                </span>
              ) : selected.prepaymentExpected > 0 ? (
                <span
                  style={{
                    padding: "2px 10px",
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    background: "#FDF1E2",
                    color: "#b45309",
                  }}
                >
                  К предоплате {formatRub(selected.prepaymentExpected)}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Закрыть"
                style={{
                  marginLeft: "auto",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  border: `1px solid ${p.inputBorder}`,
                  background: "none",
                  color: p.text,
                  cursor: "pointer",
                }}
              >
                <CloseIcon />
              </button>
            </header>

            {/* Прокручиваемое содержимое: панель действий остаётся внизу */}
            <div style={{ padding: "16px 24px", overflowY: "auto", display: "grid", gap: 16 }}>
              {/* Метаданные чипами */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <span style={chip}>
                  <ClockIcon />
                  {new Date(selected.createdAt).toLocaleDateString("ru-RU")}{" "}
                  {new Date(selected.createdAt).toLocaleTimeString("ru-RU", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span style={chip}>
                  <PackageIcon /> {deliveryLabel(selected)}
                </span>
                <span style={chip}>
                  <CardIcon /> {PAYMENT_LABELS[selected.payment] ?? selected.payment}
                </span>
              </div>

              {selected.comment ? (
                <p style={{ margin: 0, color: p.muted }}>Комментарий: {selected.comment}</p>
              ) : null}

              {/* Покупатель и адрес в две колонки (на узком экране - в одну) */}
              <div
                style={{
                  display: "grid",
                  gap: 16,
                  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                }}
              >
                <section style={block}>
                  <h3 style={blockTitle}>Покупатель</h3>
                  <strong style={{ fontSize: 15 }}>{selected.customerName}</strong>
                  {selected.email ? (
                    <span className="contact-row" style={iconRow}>
                      <MailIcon />
                      <a href={`mailto:${selected.email}`} style={contactLink}>
                        {selected.email}
                      </a>
                      <button
                        type="button"
                        className="contact-copy"
                        onClick={() => void copyContact(selected.email ?? "")}
                        style={copyButton}
                        aria-label="Скопировать почту"
                      >
                        {copied === selected.email ? "✓" : <CopyIcon />}
                      </button>
                    </span>
                  ) : null}
                  <span className="contact-row" style={iconRow}>
                    <PhoneIcon />
                    <a href={`tel:${selected.phone.replace(/[^\d+]/g, "")}`} style={contactLink}>
                      {selected.phone}
                    </a>
                    <button
                      type="button"
                      className="contact-copy"
                      onClick={() => void copyContact(selected.phone)}
                      style={copyButton}
                      aria-label="Скопировать телефон"
                    >
                      {copied === selected.phone ? "✓" : <CopyIcon />}
                    </button>
                  </span>
                </section>

                {selected.address || addressParts.length > 0 ? (
                  <section style={block}>
                    <h3 style={blockTitle}>
                      {selected.delivery === "pickup" ? "Адрес покупателя" : "Адрес доставки"}
                    </h3>
                    <div style={{ ...iconRow, alignItems: "flex-start" }}>
                      <span style={{ marginTop: 2 }}>
                        <PinIcon />
                      </span>
                      {addressParts.length > 0 ? (
                        <span
                          style={{ display: "grid", gap: 2, overflowWrap: "anywhere" }}
                        >
                          {addressParts.map((line) => (
                            <span key={line}>{line}</span>
                          ))}
                        </span>
                      ) : (
                        <span style={{ overflowWrap: "anywhere" }}>{selected.address}</span>
                      )}
                    </div>
                    {selected.delivery === "pickup" ? (
                      <span style={{ fontSize: 12, color: p.muted }}>
                        Самовывоз: доставка не требуется
                      </span>
                    ) : null}
                  </section>
                ) : null}
              </div>

              {/* Товары */}
              <section style={block}>
                <h3 style={blockTitle}>Товары</h3>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: p.muted }}>
                      <th style={{ padding: 6 }} aria-label="Постер" />
                      <th style={{ padding: 6 }}>Название</th>
                      <th style={{ padding: 6 }}>Код производителя</th>
                      <th style={{ padding: 6, textAlign: "right" }}>Кол-во</th>
                      <th style={{ padding: 6, textAlign: "right" }}>Стоимость</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.items.map((item) => (
                      <tr key={item.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                        <td style={{ padding: "8px 6px", width: 68 }}>
                          <ItemThumb src={item.image} border={p.border} />
                        </td>
                        <td style={{ padding: "8px 6px" }}>
                          {/* EN - основное название, RU - справочное мельче */}
                          <span style={{ display: "block", fontWeight: 600 }}>
                            {item.nameOriginal || item.name}
                          </span>
                          {item.nameOriginal ? (
                            <span style={{ display: "block", color: p.muted, fontSize: 12 }}>
                              {item.name}
                            </span>
                          ) : null}
                        </td>
                        <td
                          style={{ padding: "8px 6px", color: p.muted, whiteSpace: "nowrap" }}
                        >
                          {parseSourceCodes(item.sourceCodes).length === 0 ? (
                            "—"
                          ) : (
                            <span style={{ display: "grid", gap: 2, fontSize: 12 }}>
                              {parseSourceCodes(item.sourceCodes).map(([label, code]) => (
                                <span key={label}>
                                  {label}: {code}
                                </span>
                              ))}
                            </span>
                          )}
                        </td>
                        <td
                          style={{
                            padding: "8px 6px",
                            textAlign: "right",
                            whiteSpace: "nowrap",
                            color: p.muted,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          ×{item.quantity}
                        </td>
                        <td
                          style={{
                            padding: "8px 6px",
                            textAlign: "right",
                            whiteSpace: "nowrap",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {formatRub(item.price * item.quantity + item.shipperFee * item.quantity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Итоги отдельной карточкой справа */}
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
                  <div
                    style={{
                      minWidth: 260,
                      display: "grid",
                      gap: 6,
                      padding: "12px 14px",
                      borderRadius: 10,
                      background: dark ? "#242424" : "#f3f3f3",
                      border: `1px solid ${p.border}`,
                    }}
                  >
                    <span style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
                      <span style={{ color: p.muted }}>Товары</span>
                      <span style={{ fontVariantNumeric: "tabular-nums" }}>
                        {formatRub(itemsSum)}
                      </span>
                    </span>
                    <span style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
                      <span style={{ color: p.muted }}>Доставка</span>
                      <span style={{ fontVariantNumeric: "tabular-nums" }}>
                        {deliveryCost === 0 ? "Бесплатно" : formatRub(deliveryCost)}
                      </span>
                    </span>
                    <span
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 16,
                        borderTop: `1px solid ${p.border}`,
                        paddingTop: 8,
                        fontWeight: 800,
                        fontSize: 16,
                      }}
                    >
                      <span>Итого</span>
                      <span style={{ fontVariantNumeric: "tabular-nums" }}>
                        {formatRub(selected.total)}
                      </span>
                    </span>
                  </div>
                </div>
              </section>

              {/* Оплаты: предоплата и доплата вносятся вручную */}
              <section style={block}>
                <h3 style={blockTitle}>Оплаты</h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontWeight: 700 }}>
                    Оплачено: {formatRub(selected.paidAmount)} из {formatRub(selected.total)}
                  </span>
                  {selected.prepaymentExpected > 0 ? (
                    <span
                      style={{
                        background: "#FDF1E2",
                        color: "#b45309",
                        borderRadius: 999,
                        padding: "2px 8px",
                        fontSize: 12,
                        fontWeight: 700,
                      }}
                    >
                      Предоплата {formatRub(selected.prepaymentExpected)}
                    </span>
                  ) : null}
                  {selected.paidAmount >= selected.total && selected.total > 0 ? (
                    <span
                      style={{
                        background: "#E7F6EC",
                        color: "#0f7b3f",
                        borderRadius: 999,
                        padding: "2px 8px",
                        fontSize: 12,
                        fontWeight: 700,
                      }}
                    >
                      Полностью оплачено
                    </span>
                  ) : null}
                </div>

                {(selected.payments ?? []).length > 0 ? (
                  <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
                    {(selected.payments ?? []).map((payment) => (
                      <li
                        key={payment.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 12,
                          borderTop: `1px solid ${p.rowBorder}`,
                          paddingTop: 4,
                          fontSize: 13,
                        }}
                      >
                        <span>
                          Инвойс {selected.number}/{payment.sequence} ·{" "}
                          {new Date(payment.createdAt).toLocaleDateString("ru-RU")}
                          {payment.comment ? ` · ${payment.comment}` : ""}
                        </span>
                        <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                          {formatRub(payment.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p style={{ margin: 0, color: p.muted, fontSize: 13 }}>Оплат пока нет.</p>
                )}

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {selected.prepaymentExpected > 0 && remaining > 0 ? (
                    <button
                      type="button"
                      style={secondary}
                      onClick={() =>
                        void recordOrderPayment(Math.min(selected.prepaymentExpected, remaining))
                      }
                    >
                      Предоплата {formatRub(Math.min(selected.prepaymentExpected, remaining))}
                    </button>
                  ) : null}
                  {remaining > 0 ? (
                    <button
                      type="button"
                      style={secondary}
                      onClick={() => void recordOrderPayment(remaining)}
                    >
                      Доплата {formatRub(remaining)}
                    </button>
                  ) : null}
                  <input
                    type="number"
                    min={0}
                    value={paymentAmount}
                    onChange={(event) => setPaymentAmount(event.target.value)}
                    placeholder="Сумма, ₽"
                    aria-label="Сумма платежа"
                    style={{ ...input, width: 140 }}
                  />
                  <button
                    type="button"
                    style={button}
                    disabled={!Number(paymentAmount)}
                    onClick={() => void recordOrderPayment(Number(paymentAmount))}
                  >
                    Записать
                  </button>
                </div>
              </section>
            </div>

            {/* Панель действий прижата к низу карточки */}
            <footer
              style={{
                display: "flex",
                alignItems: "center",
                gap: 16,
                flexWrap: "wrap",
                padding: "12px 24px",
                borderTop: `1px solid ${p.border}`,
              }}
            >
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
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={notifyTelegram}
                  onChange={(event) => setNotifyTelegram(event.target.checked)}
                />
                Уведомить покупателя в Telegram
              </label>
              <button
                type="button"
                disabled={
                  saving || draftStatus === selected.status || !STATUS_LABELS[draftStatus]
                }
                onClick={() => void saveStatus()}
                style={{
                  ...button,
                  marginLeft: "auto",
                  background:
                    saving || draftStatus === selected.status || !STATUS_LABELS[draftStatus]
                      ? dark
                        ? "#3a3a3a"
                        : "#dcdcdc"
                      : "#CC0000",
                  color:
                    saving || draftStatus === selected.status || !STATUS_LABELS[draftStatus]
                      ? p.muted
                      : "#fff",
                  cursor:
                    saving || draftStatus === selected.status || !STATUS_LABELS[draftStatus]
                      ? "not-allowed"
                      : "pointer",
                  opacity: saving ? 0.6 : 1,
                }}
              >
                Сохранить статус
              </button>
              <p style={{ flexBasis: "100%", margin: 0, color: p.muted, fontSize: 12 }}>
                Кнопка станет активной, когда вы выберете другой статус. Уведомление придёт,
                если покупатель подключил Telegram.
              </p>
            </footer>
          </section>
        </div>
      ) : null}
    </main>
  );
}
