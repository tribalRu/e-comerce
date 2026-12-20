"use client";

// Карточка заказа отдельной страницей: покупатель, адрес, позиции, оплаты
// и смена статуса. Дату оплаты можно ввести вручную (исторические данные),
// а не только текущую.

import { useCallback, useEffect, useState } from "react";
import { adminStyles, formatRub, useAdminTheme } from "@/lib/admin-theme";
import {
  PAYMENT_LABELS,
  STATUS_BADGE_STYLES,
  STATUS_OPTIONS,
  deliveryLabel,
  statusLabel,
  type AdminOrder,
} from "@/lib/order-ui";

const SOURCE_CODE_LABELS: Record<string, string> = {
  amazon: "Amazon",
  target: "Target",
  walmart: "Walmart",
  mattel: "Mattel",
  sku: "SKU",
  upc: "UPC/EAN",
};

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
      typeof parsed[key] === "string" && parsed[key]
        ? [[label, parsed[key] as string]]
        : [],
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

// Значение для input[type=datetime-local] в локальном времени
function toDateTimeLocal(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OrderView({ orderId }: { orderId: string }) {
  const { dark, p, toggleTheme } = useAdminTheme();
  const { card, input, button, secondary, themeButton } = adminStyles(p);
  const [order, setOrder] = useState<AdminOrder | null>(null);
  const [error, setError] = useState(false);
  const [draftStatus, setDraftStatus] = useState("new");
  // Чекбокс «Уведомить в Telegram»: по умолчанию да, менеджер может отключить
  const [notifyTelegram, setNotifyTelegram] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Ручная оплата: сумма и дата совершения (по умолчанию сейчас)
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => toDateTimeLocal(new Date()));

  const load = useCallback(() => {
    setError(false);
    fetch(`/api/admin/orders/${orderId}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { order: AdminOrder }) => {
        setOrder(data.order);
        setDraftStatus(data.order.status);
      })
      .catch(() => setError(true));
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  // Сумма позиций и стоимость доставки: total заказа включает доставку,
  // отдельного поля нет - восстанавливаем вычитанием.
  const itemsSum =
    order?.items.reduce(
      (sum, item) => sum + item.price * item.quantity + item.shipperFee * item.quantity,
      0,
    ) ?? 0;
  const deliveryCost = order ? Math.max(0, order.total - itemsSum) : 0;
  // Остаток к оплате и признак полной оплаты
  const remaining = order ? Math.max(0, order.total - order.paidAmount) : 0;

  // Адрес: части из заказа, если есть; иначе готовая строка
  const addressParts = order
    ? [
        order.postalCode,
        order.addressRegion,
        order.addressCity,
        [order.addressStreet, order.addressLine2].filter(Boolean).join(", "),
      ].filter(Boolean)
    : [];

  // Инвойсы по порядку номера: ответ оплаты может прийти неотсортированным
  const payments = [...(order?.payments ?? [])].sort((a, b) => a.sequence - b.sequence);

  const saveStatus = async () => {
    if (!order) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: draftStatus, notifyTelegram }),
      });
      if (!response.ok) return;
      // Ответ без позиций и оплат: обновляем статус локально
      setOrder((current) => (current ? { ...current, status: draftStatus } : current));
    } finally {
      setSaving(false);
    }
  };

  // withDate - записать платёж с датой из формы (исторические данные)
  const recordOrderPayment = async (amount: number, withDate: boolean) => {
    if (!order || !Number.isFinite(amount) || amount === 0) return;
    const response = await fetch(`/api/admin/orders/${order.id}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount,
        ...(withDate && paymentDate
          ? { createdAt: new Date(paymentDate).toISOString() }
          : {}),
      }),
    }).catch(() => null);
    if (!response?.ok) return;
    const data = (await response.json()) as { order: AdminOrder };
    setOrder(data.order);
    setPaymentAmount("");
    setPaymentDate(toDateTimeLocal(new Date()));
  };

  const copyContact = async (value: string) => {
    if (!(await copyText(value))) return;
    setCopied(value);
    window.setTimeout(() => setCopied((current) => (current === value ? null : current)), 1500);
  };

  // Блок карточки заказа: отдельная рамка с заголовком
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
  const badge: React.CSSProperties = {
    padding: "2px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 700,
    ...(order
      ? (STATUS_BADGE_STYLES[order.status] ?? {
          background: "rgba(128, 128, 128, 0.2)",
          color: p.text,
        })
      : {}),
  };
  const knownStatus = order
    ? STATUS_OPTIONS.some(([value]) => value === order.status)
    : false;
  const saveDisabled =
    saving ||
    !order ||
    draftStatus === order.status ||
    !STATUS_OPTIONS.some(([value]) => value === draftStatus);

  return (
    <main
      style={{
        padding: 24,
        display: "grid",
        gap: 16,
        alignContent: "start",
        minHeight: "100vh",
        boxSizing: "border-box",
        background: p.page,
        color: p.text,
      }}
    >
      {/* Копирование контактов: иконка появляется при наведении и фокусе */}
      <style>{`
        .contact-copy { opacity: 0; transition: opacity 120ms; }
        .contact-row:hover .contact-copy, .contact-copy:focus-visible { opacity: 1; }
      `}</style>
      <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <a href="/" style={{ ...secondary, textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
          ← Заказы
        </a>
        <h1 style={{ fontSize: 22, margin: 0 }}>
          {order ? `Заказ ${order.number}` : "Заказ"}
        </h1>
        {order ? (
          <span style={badge}>
            <span aria-hidden="true">●</span> {statusLabel(order.status)}
          </span>
        ) : null}
        {order && order.paidAmount > 0 ? (
          <span
            style={{
              padding: "2px 10px",
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
              background: order.paidAmount >= order.total ? "#E7F6EC" : "#FDF1E2",
              color: order.paidAmount >= order.total ? "#0f7b3f" : "#b45309",
            }}
          >
            {order.paidAmount >= order.total
              ? "Полностью оплачено"
              : `Оплачено ${formatRub(order.paidAmount)} · остаток ${formatRub(
                  Math.max(0, order.total - order.paidAmount),
                )}`}
          </span>
        ) : order && order.prepaymentExpected > 0 ? (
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
            К предоплате {formatRub(order.prepaymentExpected)}
          </span>
        ) : null}
        <button
          type="button"
          onClick={toggleTheme}
          style={{ ...themeButton, marginLeft: "auto" }}
          aria-label="Переключить тему"
        >
          {dark ? "☀️" : "🌙"}
        </button>
      </header>

      {error ? (
        <section style={card}>
          <p style={{ margin: 0, color: "#A80000" }}>
            Не удалось загрузить заказ.{" "}
            <button type="button" onClick={() => load()} style={{ ...button, height: 28, padding: "0 10px" }}>
              Повторить
            </button>
          </p>
        </section>
      ) : !order ? (
        <section style={card}>
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        </section>
      ) : (
        <>
          <section style={{ ...card, display: "grid", gap: 16, maxWidth: 960 }}>
            {/* Метаданные чипами */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <span style={chip}>
                <ClockIcon />
                {new Date(order.createdAt).toLocaleDateString("ru-RU")}{" "}
                {new Date(order.createdAt).toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
              <span style={chip}>
                <PackageIcon /> {deliveryLabel(order)}
              </span>
              <span style={chip}>
                <CardIcon /> {PAYMENT_LABELS[order.payment] ?? order.payment}
              </span>
            </div>

            {order.comment ? (
              <p style={{ margin: 0, color: p.muted }}>Комментарий: {order.comment}</p>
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
                <strong style={{ fontSize: 15 }}>{order.customerName}</strong>
                {order.email ? (
                  <span className="contact-row" style={iconRow}>
                    <MailIcon />
                    <a href={`mailto:${order.email}`} style={contactLink}>
                      {order.email}
                    </a>
                    <button
                      type="button"
                      className="contact-copy"
                      onClick={() => void copyContact(order.email ?? "")}
                      style={copyButton}
                      aria-label="Скопировать почту"
                    >
                      {copied === order.email ? "✓" : <CopyIcon />}
                    </button>
                  </span>
                ) : null}
                <span className="contact-row" style={iconRow}>
                  <PhoneIcon />
                  <a href={`tel:${order.phone.replace(/[^\d+]/g, "")}`} style={contactLink}>
                    {order.phone}
                  </a>
                  <button
                    type="button"
                    className="contact-copy"
                    onClick={() => void copyContact(order.phone)}
                    style={copyButton}
                    aria-label="Скопировать телефон"
                  >
                    {copied === order.phone ? "✓" : <CopyIcon />}
                  </button>
                </span>
              </section>

              {order.address || addressParts.length > 0 ? (
                <section style={block}>
                  <h3 style={blockTitle}>
                    {order.delivery === "pickup" ? "Адрес покупателя" : "Адрес доставки"}
                  </h3>
                  <div style={{ ...iconRow, alignItems: "flex-start" }}>
                    <span style={{ marginTop: 2 }}>
                      <PinIcon />
                    </span>
                    {addressParts.length > 0 ? (
                      <span style={{ display: "grid", gap: 2, overflowWrap: "anywhere" }}>
                        {addressParts.map((line) => (
                          <span key={line}>{line}</span>
                        ))}
                      </span>
                    ) : (
                      <span style={{ overflowWrap: "anywhere" }}>{order.address}</span>
                    )}
                  </div>
                  {order.delivery === "pickup" ? (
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
                  {order.items.map((item) => (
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
                      <td style={{ padding: "8px 6px", color: p.muted, whiteSpace: "nowrap" }}>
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
                      {formatRub(order.total)}
                    </span>
                  </span>
                </div>
              </div>
            </section>

            {/* Оплаты: журнал с датами и ручная запись */}
            <section style={block}>
              <h3 style={blockTitle}>Оплаты</h3>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontWeight: 700 }}>
                  Оплачено: {formatRub(order.paidAmount)} из {formatRub(order.total)}
                </span>
                {order.prepaymentExpected > 0 ? (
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
                    Предоплата {formatRub(order.prepaymentExpected)}
                  </span>
                ) : null}
                {order.paidAmount >= order.total && order.total > 0 ? (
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

              {payments.length > 0 ? (
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
                  {payments.map((payment) => (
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
                        Инвойс {order.number}/{payment.sequence} ·{" "}
                        {formatDateTime(payment.createdAt)}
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
                {order.prepaymentExpected > 0 && remaining > 0 ? (
                  <button
                    type="button"
                    style={secondary}
                    onClick={() =>
                      void recordOrderPayment(
                        Math.min(order.prepaymentExpected, remaining),
                        false,
                      )
                    }
                  >
                    Предоплата {formatRub(Math.min(order.prepaymentExpected, remaining))}
                  </button>
                ) : null}
                {remaining > 0 ? (
                  <button
                    type="button"
                    style={secondary}
                    onClick={() => void recordOrderPayment(remaining, false)}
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
                <input
                  type="datetime-local"
                  value={paymentDate}
                  onChange={(event) => setPaymentDate(event.target.value)}
                  aria-label="Дата платежа"
                  style={{ ...input, width: 210 }}
                />
                <button
                  type="button"
                  style={button}
                  disabled={!Number(paymentAmount)}
                  onClick={() => void recordOrderPayment(Number(paymentAmount), true)}
                >
                  Записать
                </button>
              </div>
              <p style={{ margin: 0, color: p.muted, fontSize: 12 }}>
                Дата платежа подставляется текущая, но её можно изменить - для
                исторических оплат.
              </p>
            </section>
          </section>

          <section style={{ ...card, maxWidth: 960, display: "grid", gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Статус заказа</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
              <select
                value={draftStatus}
                onChange={(event) => setDraftStatus(event.target.value)}
                aria-label="Новый статус заказа"
                style={input}
              >
                {!knownStatus ? (
                  <option value={order.status} disabled>
                    {order.status} (устаревший)
                  </option>
                ) : null}
                {STATUS_OPTIONS.map(([value, label]) => (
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
                disabled={saveDisabled}
                onClick={() => void saveStatus()}
                style={{
                  ...button,
                  marginLeft: "auto",
                  background: saveDisabled ? (dark ? "#3a3a3a" : "#dcdcdc") : "#CC0000",
                  color: saveDisabled ? p.muted : "#fff",
                  cursor: saveDisabled ? "not-allowed" : "pointer",
                  opacity: saving ? 0.6 : 1,
                }}
              >
                Сохранить статус
              </button>
            </div>
            <p style={{ margin: 0, color: p.muted, fontSize: 12 }}>
              Кнопка станет активной, когда вы выберете другой статус. Уведомление придёт,
              если покупатель подключил Telegram.
            </p>
          </section>
        </>
      )}
    </main>
  );
}
