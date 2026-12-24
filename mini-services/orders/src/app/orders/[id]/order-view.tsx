"use client";

// Карточка заказа отдельной страницей (редизайн по макету):
// слева - товары и оплаты, справа - статус, покупатель, получение.
// Доставка оплачивается отдельно от товаров; дату оплаты можно ввести
// вручную для исторических данных.

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, formatRub, useAdminTheme } from "@/lib/admin-theme";
import {
  DELIVERY_STATUS_LABELS,
  PAYMENT_KIND_LABELS,
  PAYMENT_LABELS,
  STATUS_OPTIONS,
  STATUS_STEP_LABELS,
  deliveryLabel,
  deliveryStatus,
  statusLabel,
  type AdminOrder,
  type DeliveryStatus,
} from "@/lib/order-ui";

// Точные цвета макета: заполненные плашки самодостаточны в обеих темах,
// для прозрачных элементов в светлой теме берём палитру
const AMBER = "#F5B657";
const AMBER_BG = "#3A2A10";
const AMBER_BORDER = "#4A3A1C";
const GREEN = "#4ADE80";
const GREEN_BG = "#12301F";
const RED = "#F87171";
const RED_BG = "#3A1517";
const NEUTRAL_BG = "#232326";
const NEUTRAL_TEXT = "#A1A1AA";
const CHIP_TEXT = "#D4D4D8";
const CHIP_BORDER = "#34343A";
const TRACK = "#2C2C30";
const FUTURE = "#34343A";

// Тон состояния оплаты: не оплачен / частично / оплачен полностью
function paymentTone(paid: number, total: number): { background: string; color: string } {
  if (paid <= 0) return { background: RED_BG, color: RED };
  if (total > 0 && paid >= total) return { background: GREEN_BG, color: GREEN };
  return { background: AMBER_BG, color: AMBER };
}

const SOURCE_CODE_LABELS: Record<string, string> = {
  amazon: "Amazon",
  target: "Target",
  walmart: "Walmart",
  mattel: "Mattel",
  sku: "SKU",
  upc: "UPC/EAN",
};

// Шаги полосы статусов: условные отмечаются пунктиром
const STATUS_STEPS = [
  "new",
  "prepayment",
  "paid",
  "ordered",
  "ready",
  "shipped",
  "delivered",
] as const;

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
    <IconBase size={24}>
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
function ItemThumb({ src, border, size = 64 }: { src: string; border: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const box: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: size,
    height: size,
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
      width={size}
      height={size}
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

// Значение для input[type=date] в локальном времени
function toDateInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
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

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

// Мобильная вёрстка (одна колонка): стартует с false, включается после mount
function useIsMobile(maxWidth = 900): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [maxWidth]);
  return mobile;
}

function ProgressBar({
  percent,
  track,
  fill,
}: {
  percent: number;
  track: string;
  fill: string;
}) {
  return (
    <div style={{ height: 6, borderRadius: 999, background: track, overflow: "hidden" }}>
      <div style={{ height: "100%", width: `${percent}%`, background: fill }} />
    </div>
  );
}

export function OrderView({ orderId }: { orderId: string }) {
  const { dark, p, toggleTheme } = useAdminTheme();
  const { page, card, input, button, secondary } = adminStyles(p);
  const isMobile = useIsMobile();
  const [order, setOrder] = useState<AdminOrder | null>(null);
  const [error, setError] = useState(false);
  const [draftStatus, setDraftStatus] = useState("new");
  // Чекбокс «Уведомить в Telegram»: по умолчанию да, менеджер может отключить
  const [notifyTelegram, setNotifyTelegram] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Ручная оплата: сумма, дата совершения (по умолчанию сейчас) и банк
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => toDateTimeLocal(new Date()));
  const [banks, setBanks] = useState<string[]>([]);
  const [paymentBank, setPaymentBank] = useState("");
  // Редактирование записи журнала: поля формы и ошибка операции
  const [editingPayment, setEditingPayment] = useState<{
    id: string;
    amount: string;
    date: string;
    kind: string;
    bank: string;
    comment: string;
  } | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  // Черновики полей доставки и трек-номера
  const [deliveryCostInput, setDeliveryCostInput] = useState("");
  const [trackNumberInput, setTrackNumberInput] = useState("");
  const [savingDelivery, setSavingDelivery] = useState(false);
  // Ручная правка даты получения (статус «Доставлено» ставится вручную)
  const [editingDeliveredAt, setEditingDeliveredAt] = useState(false);
  const [deliveredAtInput, setDeliveredAtInput] = useState("");
  const [savingDeliveredAt, setSavingDeliveredAt] = useState(false);
  const [deliveredAtError, setDeliveredAtError] = useState<string | null>(null);

  const applyOrder = useCallback((next: AdminOrder) => {
    setOrder(next);
    setDeliveryCostInput(next.deliveryCost > 0 ? String(next.deliveryCost) : "");
    setTrackNumberInput(next.trackNumber);
  }, []);

  const load = useCallback(() => {
    setError(false);
    fetch(`/api/admin/orders/${orderId}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { order: AdminOrder }) => {
        applyOrder(data.order);
        setDraftStatus(data.order.status);
      })
      .catch(() => setError(true));
  }, [orderId, applyOrder]);

  useEffect(() => {
    load();
  }, [load]);

  // Справочник банков для выбора при записи платежа
  useEffect(() => {
    fetch("/api/admin/banks", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { banks: { name: string }[] }) =>
        setBanks(data.banks.map((bank) => bank.name)),
      )
      .catch(() => {});
  }, []);

  // Модалка редактирования платежа закрывается по Esc
  useEffect(() => {
    if (!editingPayment) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !paymentBusy) setEditingPayment(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingPayment, paymentBusy]);

  // Тип записи платежа: отрицательная сумма - сторно
  const paymentKindLabel = (kind: string, amount: number): string =>
    amount < 0 ? "Сторно" : (PAYMENT_KIND_LABELS[kind] ?? kind);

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
      const data = (await response.json()) as { order: AdminOrder };
      applyOrder(data.order);
      setDraftStatus(data.order.status);
    } finally {
      setSaving(false);
    }
  };

  // Ручная правка даты получения: статус ставится вручную, дату уточняет менеджер.
  // Справочник сроков уточнит API по исправленной дате.
  const saveDeliveredAt = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!order || !deliveredAtInput) return;
    setSavingDeliveredAt(true);
    setDeliveredAtError(null);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveredAt: deliveredAtInput, notifyTelegram: false }),
      });
      const data = (await response.json().catch(() => null)) as
        | { order?: AdminOrder; error?: string }
        | null;
      if (!response.ok || !data?.order) {
        setDeliveredAtError(data?.error ?? "Не удалось сохранить дату");
        return;
      }
      applyOrder(data.order);
      setEditingDeliveredAt(false);
    } catch {
      setDeliveredAtError("Сервер недоступен — попробуйте ещё раз");
    } finally {
      setSavingDeliveredAt(false);
    }
  };

  // withDate - записать платёж с датой из формы (исторические данные);
  // kind - тип платежа для письма покупателю (предоплата/доплата/ручная сумма)
  const recordOrderPayment = async (    amount: number,
    withDate: boolean,
    kind: "prepayment" | "final" | "manual" = "manual",
  ) => {
    if (!order || !Number.isFinite(amount) || amount === 0) return;
    const response = await fetch(`/api/admin/orders/${order.id}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount,
        kind,
        bank: paymentBank,
        ...(withDate && paymentDate
          ? { createdAt: new Date(paymentDate).toISOString() }
          : {}),
      }),
    }).catch(() => null);
    if (!response?.ok) return;
    const data = (await response.json()) as { order: AdminOrder };
    applyOrder(data.order);
    setPaymentAmount("");
    setPaymentDate(toDateTimeLocal(new Date()));
  };

  // Изменение/удаление записи журнала: только админская БД, без уведомлений
  const startEditPayment = (payment: NonNullable<AdminOrder["payments"]>[number]) => {
    setPaymentError(null);
    setEditingPayment({
      id: payment.id,
      amount: String(payment.amount),
      date: toDateTimeLocal(new Date(payment.createdAt)),
      kind: payment.kind,
      bank: payment.bank,
      comment: payment.comment,
    });
  };

  const savePayment = async () => {
    if (!order || !editingPayment || paymentBusy) return;
    const amount = Number(editingPayment.amount);
    if (!Number.isFinite(amount) || amount === 0) {
      setPaymentError("Сумма платежа должна быть ненулевой");
      return;
    }
    setPaymentBusy(true);
    setPaymentError(null);
    try {
      const response = await fetch(
        `/api/admin/orders/${order.id}/payments/${editingPayment.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: Math.round(amount),
            kind: editingPayment.kind,
            bank: editingPayment.bank,
            comment: editingPayment.comment,
            ...(editingPayment.date
              ? { createdAt: new Date(editingPayment.date).toISOString() }
              : {}),
          }),
        },
      ).catch(() => null);
      const data = (await response?.json().catch(() => null)) as
        | { order?: AdminOrder; error?: string }
        | null;
      if (!response?.ok || !data?.order) {
        setPaymentError(data?.error ?? "Не удалось сохранить платёж");
        return;
      }
      applyOrder(data.order);
      setEditingPayment(null);
    } finally {
      setPaymentBusy(false);
    }
  };

  const removePayment = async (paymentId: string) => {
    if (!order || paymentBusy) return;
    if (!window.confirm("Удалить платёж? Покупателю уведомление не отправится.")) return;
    setPaymentBusy(true);
    setPaymentError(null);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}/payments/${paymentId}`, {
        method: "DELETE",
      }).catch(() => null);
      const data = (await response?.json().catch(() => null)) as
        | { order?: AdminOrder; error?: string }
        | null;
      if (!response?.ok || !data?.order) {
        setPaymentError(data?.error ?? "Не удалось удалить платёж");
        return;
      }
      applyOrder(data.order);
      setEditingPayment((current) => (current?.id === paymentId ? null : current));
    } finally {
      setPaymentBusy(false);
    }
  };

  // Стоимость доставки: вносится менеджером перед отправкой
  const saveDeliveryCost = async () => {
    if (!order || deliveryCostInput === "") return;
    const value = Number(deliveryCostInput);
    if (!Number.isFinite(value) || value < 0) return;
    setSavingDelivery(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryCost: Math.round(value) }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as { order: AdminOrder };
      applyOrder(data.order);
    } finally {
      setSavingDelivery(false);
    }
  };

  // Отметить доставку оплаченной (второй, независимый платёж)
  const payDelivery = async () => {
    if (!order) return;
    const response = await fetch(`/api/admin/orders/${order.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deliveryPaid: true }),
    }).catch(() => null);
    if (!response?.ok) return;
    const data = (await response.json()) as { order: AdminOrder };
    applyOrder(data.order);
  };

  const saveTrackNumber = async () => {
    if (!order) return;
    const response = await fetch(`/api/admin/orders/${order.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackNumber: trackNumberInput }),
    }).catch(() => null);
    if (!response?.ok) return;
    const data = (await response.json()) as { order: AdminOrder };
    applyOrder(data.order);
  };

  const copyContact = async (value: string) => {
    if (!(await copyText(value))) return;
    setCopied(value);
    window.setTimeout(() => setCopied((current) => (current === value ? null : current)), 1500);
  };

  // Сводка по товарам: доставка считается отдельно и в эти суммы не входит
  const itemsSum =
    order?.items.reduce(
      (sum, item) => sum + item.price * item.quantity + item.shipperFee * item.quantity,
      0,
    ) ?? 0;
  const goodsRemaining = order ? Math.max(0, itemsSum - order.paidAmount) : 0;
  const paidPercent =
    order && itemsSum > 0 ? Math.min(100, Math.round((order.paidAmount / itemsSum) * 100)) : 0;
  // ТК имеет смысл только для доставки: у самовывоза carrier может быть
  // заполнен адресом покупателя и не должен показываться
  const hasCarrier = order ? order.delivery !== "pickup" && Boolean(order.carrier) : false;
  const delivery: DeliveryStatus = order ? deliveryStatus(order) : "none";
  const payments = [...(order?.payments ?? [])].sort((a, b) => a.sequence - b.sequence);
  // Остаток по инвойсу при редактировании: сумма товаров минус все прочие оплаты
  const editingPaymentOriginal = editingPayment
    ? payments.find((payment) => payment.id === editingPayment.id)
    : undefined;
  const editingRemaining =
    editingPaymentOriginal && order
      ? Math.max(0, itemsSum - (order.paidAmount - editingPaymentOriginal.amount))
      : 0;

  // Адрес ПВЗ/доставки: готовая строка заказа, иначе части адреса.
  // Индекс добавляется только если его нет в строке.
  const addressBase = order
    ? order.address?.trim() ||
      [
        order.addressRegion,
        order.addressCity,
        [order.addressStreet, order.addressLine2].filter(Boolean).join(", "),
      ]
        .filter(Boolean)
        .join(", ")
    : "";
  const addressLine = order
    ? [
        order.postalCode && !addressBase.includes(order.postalCode) ? order.postalCode : "",
        addressBase,
      ]
        .filter(Boolean)
        .join(", ")
    : "";

  // Шаги полосы: «Отправлено ТК» только для доставки через ТК
  const steps = STATUS_STEPS.filter((step) => step !== "shipped" || hasCarrier);
  const currentIndex =
    order && order.status !== "cancelled" ? steps.indexOf(order.status as never) : -1;
  const statusChoices = STATUS_OPTIONS.filter(([value]) => value !== "shipped" || hasCarrier);

  const saveDisabled =
    saving ||
    !order ||
    draftStatus === order.status ||
    !STATUS_OPTIONS.some(([value]) => value === draftStatus);

  // Общие блоки страницы
  const block: React.CSSProperties = {
    border: `1px solid ${p.border}`,
    borderRadius: 10,
    padding: "16px 18px",
    display: "grid",
    gap: 10,
  };
  const blockTitle: React.CSSProperties = {
    margin: 0,
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: p.muted,
  };
  const paidTone = paymentTone(order?.paidAmount ?? 0, itemsSum);
  // Цвета шагов: в тёмной теме - точные из макета, в светлой - читаемые
  const passedColor = dark ? GREEN : "#0f7b3f";
  const futureColor = dark ? FUTURE : p.border;
  const currentColor = dark ? AMBER : "#b45309";
  const futureText = dark ? NEUTRAL_TEXT : p.muted;
  const chip: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "5px 12px",
    borderRadius: 999,
    border: `1px solid ${dark ? CHIP_BORDER : p.border}`,
    fontSize: 14,
    color: dark ? CHIP_TEXT : p.text,
  };
  const contactLink: React.CSSProperties = {
    color: "inherit",
    textDecoration: "underline",
    overflowWrap: "anywhere",
    fontSize: 16,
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
  const muted: React.CSSProperties = { color: p.muted, fontSize: 14 };
  const smallMuted: React.CSSProperties = { color: p.muted, fontSize: 13 };
  // Плашки в шапке как в макете: статус - залитая тоном оплаты,
  // доставка - прозрачная с янтарной рамкой
  const badge: React.CSSProperties = {
    padding: "3px 10px",
    borderRadius: 999,
    fontSize: 14,
    fontWeight: 600,
    ...(order?.status === "cancelled"
      ? { background: NEUTRAL_BG, color: NEUTRAL_TEXT }
      : paidTone),
  };
  const deliveryColor = delivery === "paid" ? GREEN : AMBER;
  const deliveryOutline: React.CSSProperties = {
    padding: "3px 10px",
    borderRadius: 999,
    fontSize: 14,
    fontWeight: 600,
    background: "transparent",
    border: `1px solid ${
      dark ? (delivery === "paid" ? GREEN_BG : AMBER_BORDER) : p.inputBorder
    }`,
    color: dark ? deliveryColor : p.muted,
  };
  // Залитая плашка этапа доставки: текущий - тон, неактивный - нейтральный
  const deliveryPill = (value: DeliveryStatus): React.CSSProperties => ({
    padding: "2px 10px",
    borderRadius: 999,
    fontSize: 13,
    fontWeight: 700,
    ...(value === delivery
      ? delivery === "paid"
        ? { background: GREEN_BG, color: GREEN }
        : { background: AMBER_BG, color: AMBER }
      : { background: NEUTRAL_BG, color: NEUTRAL_TEXT }),
  });
  const kindBadge = (kind: string, amount: number): React.CSSProperties => ({
    padding: "2px 8px",
    borderRadius: 999,
    fontSize: 13,
    fontWeight: 700,
    ...(amount < 0
      ? { background: RED_BG, color: RED }
      : kind === "prepayment"
        ? { background: AMBER_BG, color: AMBER }
        : kind === "final"
          ? { background: GREEN_BG, color: GREEN }
          : { background: NEUTRAL_BG, color: NEUTRAL_TEXT }),
  });

  // Строка справки с разделителем: на широком экране места много,
  // поэтому крупный шрифт и воздух между строками
  const InfoRow = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 12,
        fontSize: 16,
        padding: "6px 0",
      }}
    >
      <span style={{ color: p.muted, flexShrink: 0 }}>{label}</span>
      <span style={{ textAlign: "right", overflowWrap: "anywhere" }}>{value}</span>
    </div>
  );
  const SummaryRow = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
      <span style={{ color: p.muted }}>{label}</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );

  return (
    <main style={page}>
      {/* Копирование контактов: иконка появляется при наведении и фокусе */}
      <style>{`
        .contact-copy { opacity: 0; transition: opacity 120ms; }
        .contact-row:hover .contact-copy, .contact-copy:focus-visible { opacity: 1; }
      `}</style>

      <AdminHeader
        back={{ href: "/", label: "← Заказы" }}
        extra={
          isMobile ? undefined : (
            <span style={{ color: p.muted, fontSize: 14 }}>/ {order?.number ?? "…"}</span>
          )
        }
        dark={dark}
        p={p}
        toggleTheme={toggleTheme}
      />

      {error ? (
        <section style={card}>
          <p style={{ margin: 0, color: "#A80000" }}>
            Не удалось загрузить заказ.{" "}
            <button
              type="button"
              onClick={() => load()}
              style={{ ...button, height: 28, padding: "0 10px" }}
            >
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
          {/* Шапка: заголовок с плашками и остаток к оплате по товарам */}
          <section
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 16,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "grid", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <h1 style={{ margin: 0, fontSize: 30 }}>Заказ {order.number}</h1>
                <span style={badge}>{statusLabel(order.status)}</span>
                {order.delivery !== "pickup" ? (
                  <span style={deliveryOutline}>
                    Доставка: {DELIVERY_STATUS_LABELS[delivery].toLowerCase()}
                  </span>
                ) : null}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span style={chip}>
                  <ClockIcon /> {formatDateTime(order.createdAt)}
                </span>
                {order.deliveredAt ? (
                  <span style={chip}>
                    <ClockIcon /> Получен: {formatDate(order.deliveredAt)}
                  </span>
                ) : null}
                {order.status === "delivered" && !editingDeliveredAt ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveredAtInput(
                        order.deliveredAt
                          ? toDateInput(new Date(order.deliveredAt))
                          : toDateInput(new Date()),
                      );
                      setDeliveredAtError(null);
                      setEditingDeliveredAt(true);
                    }}
                    style={{ ...chip, cursor: "pointer", background: "transparent" }}
                  >
                    Изменить дату
                  </button>
                ) : null}
                <span style={chip}>
                  <PackageIcon /> {deliveryLabel(order)}
                </span>
                <span style={chip}>
                  <CardIcon /> {PAYMENT_LABELS[order.payment] ?? order.payment}
                </span>
              </div>
              {editingDeliveredAt && order.status === "delivered" ? (
                <form
                  onSubmit={(event) => void saveDeliveredAt(event)}
                  style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
                >
                  <input
                    type="date"
                    value={deliveredAtInput}
                    onChange={(event) => setDeliveredAtInput(event.target.value)}
                    aria-label="Дата получения заказа"
                    min={toDateInput(new Date(order.createdAt))}
                    max={toDateInput(new Date())}
                    style={{ ...input, width: 170 }}
                  />
                  <button
                    type="submit"
                    disabled={savingDeliveredAt || !deliveredAtInput}
                    style={{ ...button, height: 36, opacity: savingDeliveredAt ? 0.6 : 1 }}
                  >
                    Сохранить
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingDeliveredAt(false)}
                    style={{ ...secondary, height: 36 }}
                  >
                    Отмена
                  </button>
                  {deliveredAtError ? <span style={{ color: RED }}>{deliveredAtError}</span> : null}
                </form>
              ) : null}
            </div>
            <div
              style={
                isMobile
                  ? {
                      display: "grid",
                      gap: 8,
                      flexBasis: "100%",
                      padding: "14px 16px",
                      border: `1px solid ${dark ? "#2C2C30" : p.border}`,
                      borderRadius: 10,
                      background: dark ? "#1B1B1D" : p.card,
                    }
                  : { display: "grid", justifyItems: "end", gap: 2 }
              }
            >
              <span style={{ ...muted, color: dark ? NEUTRAL_TEXT : p.muted }}>
                Осталось оплатить · без доставки
              </span>
              <span
                style={{
                  fontSize: 34,
                  fontWeight: 800,
                  fontVariantNumeric: "tabular-nums",
                  color: dark ? AMBER : p.text,
                }}
              >
                {formatRub(goodsRemaining)}
              </span>
              {isMobile ? (
                <>
                  <ProgressBar
                    percent={paidPercent}
                    track={dark ? TRACK : "#eeeeee"}
                    fill={paidTone.color}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 8,
                      ...smallMuted,
                      color: dark ? NEUTRAL_TEXT : p.muted,
                    }}
                  >
                    <span>Оплачено {formatRub(order.paidAmount)}</span>
                    <span>из {formatRub(itemsSum)}</span>
                  </div>
                </>
              ) : null}
            </div>
          </section>

          {/* Полоса статусов (на мобильном - компактная внутри блока статуса) */}
          {!isMobile ? (
          <section style={{ ...card, padding: "18px 24px" }}>
            <div style={{ display: "flex", alignItems: "flex-start" }}>
              {steps.map((step, index) => {
                const passed = currentIndex >= 0 && index < currentIndex;
                const current = index === currentIndex;
                const optional = step === "ordered";
                return (
                  <div
                    key={step}
                    style={{
                      flex: 1,
                      display: "grid",
                      justifyItems: "center",
                      gap: 6,
                      position: "relative",
                      minWidth: 0,
                    }}
                  >
                    {index > 0 ? (
                      <span
                        style={{
                          position: "absolute",
                          top: 5,
                          right: "50%",
                          width: "100%",
                          height: 2,
                          background: index <= currentIndex ? passedColor : futureColor,
                        }}
                      />
                    ) : null}
                    <span
                      style={{
                        position: "relative",
                        zIndex: 1,
                        width: 12,
                        height: 12,
                        boxSizing: "border-box",
                        borderRadius: 999,
                        background: passed ? passedColor : current ? currentColor : p.card,
                        border:
                          optional && !current && !passed
                            ? `2px dashed ${dark ? "#8B8B94" : p.muted}`
                            : passed
                              ? `2px solid ${passedColor}`
                              : current
                                ? `2px solid ${currentColor}`
                                : `2px solid ${futureColor}`,
                        boxShadow: current
                          ? `0 0 0 3px ${dark ? AMBER_BG : "rgba(180, 83, 9, 0.25)"}`
                          : "none",
                      }}
                    />
                    <span
                      style={{
                        fontSize: 13,
                        textAlign: "center",
                        color: current ? currentColor : passed ? p.text : futureText,
                        fontWeight: current ? 700 : 400,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {STATUS_STEP_LABELS[step] ?? step}
                    </span>
                    {optional ? (
                      <span
                        style={{ fontSize: 11, color: futureText, textAlign: "center" }}
                      >
                        если нет в наличии
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {order.status === "cancelled" ? (
              <p style={{ margin: "10px 0 0", color: "#A80000", fontSize: 14 }}>
                Заказ отменён
                {order.cancelledAt ? ` ${formatDateTime(order.cancelledAt)}` : ""} - шаги не
                применяются.
              </p>
            ) : null}
          </section>
          ) : null}

          {/* Две колонки: работа менеджера слева, управление и справка справа.
              На мобильном - одна колонка, порядок блоков задаётся order. */}
          <div
            style={{
              display: "grid",
              gap: 16,
              gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 2fr) minmax(320px, 1fr)",
              alignItems: "start",
            }}
          >
            <div style={{ display: isMobile ? "contents" : "grid", gap: 16 }}>
              {/* Товары и итоги */}
              <section style={{ ...card, order: isMobile ? 2 : undefined }}>
                <h2 style={{ margin: "0 0 12px", fontSize: 14, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", color: p.muted }}>
                  Товары · {order.items.length}
                </h2>
                <div style={{ display: "grid", gap: 10 }}>
                  {order.items.map((item) => {
                    const codes = parseSourceCodes(item.sourceCodes);
                    return (
                      <div
                        key={item.id}
                        style={{
                          display: "flex",
                          gap: 12,
                          alignItems: "flex-start",
                          flexWrap: isMobile ? "wrap" : undefined,
                          paddingBottom: 10,
                          borderBottom: `1px solid ${p.rowBorder}`,
                        }}
                      >
                        <ItemThumb src={item.image} border={p.border} />
                        <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 4 }}>
                          <strong style={{ fontSize: 16 }}>
                            {item.nameOriginal || item.name}
                          </strong>
                          {item.nameOriginal ? (
                            <span style={{ color: p.muted, fontSize: 14 }}>{item.name}</span>
                          ) : null}
                          {codes.length > 0 ? (
                            <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              {codes.map(([label, code]) => (
                                <span
                                  key={label}
                                  style={{
                                    padding: "2px 8px",
                                    borderRadius: 999,
                                    background: dark ? NEUTRAL_BG : "#f0f0f0",
                                    color: dark ? NEUTRAL_TEXT : p.muted,
                                    fontSize: 13,
                                  }}
                                >
                                  {label} {code}
                                </span>
                              ))}
                            </span>
                          ) : null}
                        </div>
                        <div
                          style={
                            isMobile
                              ? {
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "baseline",
                                  gap: 8,
                                  width: "100%",
                                  paddingLeft: 76,
                                  whiteSpace: "nowrap",
                                }
                              : {
                                  display: "grid",
                                  gap: 2,
                                  textAlign: "right",
                                  whiteSpace: "nowrap",
                                }
                          }
                        >
                          <span style={{ color: p.muted, fontSize: 14 }}>
                            {item.quantity} × {formatRub(item.price)}
                          </span>
                          <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                            {formatRub(item.price * item.quantity + item.shipperFee * item.quantity)}
                          </strong>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Итоги справа: доставка отдельно от товаров */}
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
                  <div style={{ width: "min(440px, 100%)", display: "grid", gap: 8 }}>
                    <SummaryRow label="Товары" value={formatRub(itemsSum)} />
                    {order.delivery !== "pickup" ? (
                      <>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <span style={{ color: p.muted }}>Доставка до ПВЗ</span>
                          <span style={deliveryPill(delivery)}>
                            {DELIVERY_STATUS_LABELS[delivery]}
                          </span>
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                          <input
                            type="number"
                            min={0}
                            value={deliveryCostInput}
                            onChange={(event) => setDeliveryCostInput(event.target.value)}
                            placeholder="Стоимость доставки, ₽"
                            aria-label="Стоимость доставки"
                            style={{ ...input, flex: 1, minWidth: 0 }}
                          />
                          <button
                            type="button"
                            onClick={() => void saveDeliveryCost()}
                            disabled={deliveryCostInput === "" || savingDelivery}
                            style={secondary}
                          >
                            Указать
                          </button>
                        </div>
                        <span style={smallMuted}>
                          Вносится перед отправкой получателю. Оплачивается отдельно и не
                          входит в итог и остаток по заказу.
                        </span>
                      </>
                    ) : null}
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
                      <span>Итого за товары</span>
                      <span style={{ fontVariantNumeric: "tabular-nums" }}>
                        {formatRub(itemsSum)}
                      </span>
                    </span>
                  </div>
                </div>
              </section>

              {/* Оплаты */}
              <section style={{ ...card, order: isMobile ? 3 : undefined }}>
                <h2 style={{ margin: "0 0 12px", fontSize: 14, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", color: p.muted }}>
                  Оплаты
                </h2>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: 20, fontWeight: 800 }}>
                    {formatRub(order.paidAmount)}{" "}
                    <span style={{ color: p.muted, fontSize: 15, fontWeight: 400 }}>
                      из {formatRub(itemsSum)}
                    </span>
                  </span>
                  <span style={muted}>{paidPercent}% оплачено</span>
                </div>
                <div style={{ marginTop: 8 }}>
                  <ProgressBar
                    percent={paidPercent}
                    track={dark ? TRACK : "#eeeeee"}
                    fill={paidTone.color}
                  />
                </div>

                <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
                  {payments.map((payment) => (
                    <div
                      key={payment.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        flexWrap: "wrap",
                        padding: "10px 12px",
                        borderRadius: 10,
                        border: `1px solid ${p.border}`,
                      }}
                    >
                      <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
                        <strong style={{ fontSize: 15 }}>
                          Инвойс {order.number}/{payment.sequence}
                        </strong>
                        <span style={{ color: p.muted, fontSize: 13 }}>
                          {formatDateTime(payment.createdAt)}
                          {payment.bank ? ` · Банк: ${payment.bank}` : ""}
                          {payment.comment ? ` · ${payment.comment}` : ""}
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={kindBadge(payment.kind, payment.amount)}>
                          {paymentKindLabel(payment.kind, payment.amount)}
                        </span>
                        <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                          {formatRub(payment.amount)}
                        </strong>
                        <button
                          type="button"
                          onClick={() => startEditPayment(payment)}
                          disabled={paymentBusy}
                          style={{ ...secondary, height: 28, padding: "0 10px", fontSize: 13 }}
                        >
                          Изменить
                        </button>
                        <button
                          type="button"
                          onClick={() => void removePayment(payment.id)}
                          disabled={paymentBusy}
                          style={{
                            ...secondary,
                            height: 28,
                            padding: "0 10px",
                            fontSize: 13,
                            color: p.accent,
                          }}
                        >
                          Удалить
                        </button>
                      </div>
                    </div>
                  ))}
                  {paymentError ? (
                    <p style={{ margin: 0, color: "#A80000", fontSize: 13 }}>{paymentError}</p>
                  ) : null}
                  {payments.length === 0 ? (
                    <p style={{ margin: 0, ...smallMuted }}>Оплат пока нет.</p>
                  ) : null}
                </div>

                {/* Доставка - второй, независимый платёж */}
                {order.delivery !== "pickup" ? (
                  <div
                    style={{
                      border: `1px dashed ${p.border}`,
                      borderRadius: 10,
                      padding: "10px 12px",
                      display: "grid",
                      gap: 8,
                      marginTop: 12,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ display: "grid", gap: 2 }}>
                        <strong style={{ fontSize: 15 }}>Доставка до ПВЗ</strong>
                        <span style={smallMuted}>
                          Оплачивается отдельно, после расчёта стоимости
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {(["none", "pending", "paid"] as const).map((step) => (
                          <span key={step} style={deliveryPill(step)}>
                            {DELIVERY_STATUS_LABELS[step]}
                          </span>
                        ))}
                      </div>
                    </div>
                    {delivery === "pending" ? (
                      <button
                        type="button"
                        onClick={() => void payDelivery()}
                        style={{ ...button, justifySelf: "start" }}
                      >
                        Оплатить доставку{" "}
                        {formatRub(order.deliveryCost - order.deliveryPaidAmount)}
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {/* Запись платежа: быстрые кнопки или своя сумма с датой */}
                <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
                  <strong style={{ fontSize: 15 }}>Записать платёж</strong>
                  <label style={{ display: "grid", gap: 4, fontSize: 13, color: p.muted }}>
                    Банк, на карту которого пришла оплата
                    <select
                      value={paymentBank}
                      onChange={(event) => setPaymentBank(event.target.value)}
                      aria-label="Банк платежа"
                      style={{ ...input, width: "100%" }}
                    >
                      <option value="">Банк не указан</option>
                      {paymentBank && !banks.includes(paymentBank) ? (
                        <option value={paymentBank}>{paymentBank} (нет в списке)</option>
                      ) : null}
                      {banks.map((bank) => (
                        <option key={bank} value={bank}>
                          {bank}
                        </option>
                      ))}
                    </select>
                  </label>
                  {banks.length === 0 ? (
                    <span style={smallMuted}>
                      Список банков пуст.{" "}
                      <a href="/banks" style={{ color: p.accent, textDecoration: "underline" }}>
                        Настроить список банков
                      </a>
                    </span>
                  ) : null}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {order.prepaymentExpected > 0 && goodsRemaining > 0 ? (
                      <button
                        type="button"
                        style={isMobile ? { ...secondary, width: "100%" } : secondary}
                        onClick={() =>
                          void recordOrderPayment(
                            Math.min(order.prepaymentExpected, goodsRemaining),
                            false,
                            "prepayment",
                          )
                        }
                      >
                        Предоплата{" "}
                        {formatRub(Math.min(order.prepaymentExpected, goodsRemaining))}
                      </button>
                    ) : null}
                    {goodsRemaining > 0 ? (
                      <button
                        type="button"
                        style={isMobile ? { ...secondary, width: "100%" } : secondary}
                        onClick={() => void recordOrderPayment(goodsRemaining, false, "final")}
                      >
                        Доплата {formatRub(goodsRemaining)}
                      </button>
                    ) : null}
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      type="number"
                      min={0}
                      value={paymentAmount}
                      onChange={(event) => setPaymentAmount(event.target.value)}
                      placeholder="Своя сумма, ₽"
                      aria-label="Сумма платежа"
                      style={
                        isMobile
                          ? { ...input, width: "100%" }
                          : { ...input, flex: 1, minWidth: 140 }
                      }
                    />
                    <input
                      type="datetime-local"
                      value={paymentDate}
                      onChange={(event) => setPaymentDate(event.target.value)}
                      aria-label="Дата платежа"
                      style={isMobile ? { ...input, width: "100%" } : { ...input, width: 210 }}
                    />
                    <button
                      type="button"
                      style={isMobile ? { ...button, width: "100%" } : button}
                      disabled={!Number(paymentAmount)}
                      onClick={() => void recordOrderPayment(Number(paymentAmount), true)}
                    >
                      Записать
                    </button>
                  </div>
                  <span style={smallMuted}>
                    Дата подставляется текущая - измените её для исторических оплат.
                  </span>
                </div>
              </section>
            </div>

            <div style={{ display: isMobile ? "contents" : "grid", gap: 16 }}>
              {/* Главное действие: смена статуса */}
              <section
                style={{
                  ...block,
                  border: "1px solid #b45309",
                  gap: 12,
                  order: isMobile ? 1 : undefined,
                }}
              >
                <h3 style={blockTitle}>Статус заказа</h3>
                {/* Компактная полоса статусов для мобильного */}
                {isMobile ? (
                  <div style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", gap: 4 }}>
                      {steps.map((step, index) => (
                        <span
                          key={step}
                          style={{
                            flex: 1,
                            height: 4,
                            borderRadius: 999,
                            background:
                              currentIndex >= 0 && index < currentIndex
                                ? passedColor
                                : index === currentIndex
                                  ? currentColor
                                  : futureColor,
                          }}
                        />
                      ))}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                        fontSize: 14,
                        flexWrap: "wrap",
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>
                        {currentIndex >= 0
                          ? `Шаг ${currentIndex + 1} из ${steps.length} · ${
                              STATUS_STEP_LABELS[order.status] ?? statusLabel(order.status)
                            }`
                          : statusLabel(order.status)}
                      </span>
                      {currentIndex >= 0 && currentIndex < steps.length - 1 ? (
                        <span style={{ color: p.muted }}>
                          Далее: {STATUS_STEP_LABELS[steps[currentIndex + 1]] ?? steps[currentIndex + 1]}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                <select
                  value={draftStatus}
                  onChange={(event) => setDraftStatus(event.target.value)}
                  aria-label="Новый статус заказа"
                  style={{ ...input, width: "100%" }}
                >
                  {!statusChoices.some(([value]) => value === order.status) ? (
                    <option value={order.status} disabled>
                      {order.status} (устаревший)
                    </option>
                  ) : null}
                  {statusChoices.map(([value, label]) => (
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
                    fontSize: 14,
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
                    width: "100%",
                    cursor: saveDisabled ? "not-allowed" : "pointer",
                    opacity: saveDisabled ? 0.5 : saving ? 0.6 : 1,
                  }}
                >
                  Сохранить статус
                </button>
                <span style={smallMuted}>
                  Кнопка активна после выбора другого статуса. Уведомление придёт, если
                  покупатель подключил Telegram.
                </span>
              </section>

              {/* Покупатель */}
              <section style={{ ...block, order: isMobile ? 5 : undefined }}>
                <h3 style={blockTitle}>Покупатель</h3>
                <strong style={{ fontSize: 16 }}>{order.customerName}</strong>
                {order.email ? (
                  <span className="contact-row" style={{ display: "flex", alignItems: "center", gap: 6 }}>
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
                <span className="contact-row" style={{ display: "flex", alignItems: "center", gap: 6 }}>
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
                {isMobile ? (
                  <a
                    href={`tel:${order.phone.replace(/[^\d+]/g, "")}`}
                    style={{
                      ...secondary,
                      textDecoration: "none",
                      justifyContent: "center",
                      width: "100%",
                    }}
                  >
                    Позвонить
                  </a>
                ) : null}
              </section>

              {/* Получение: способ и оплата; ТК, ПВЗ и трек - только при доставке */}
              <section style={{ ...block, order: isMobile ? 4 : undefined }}>
                <h3 style={blockTitle}>Получение</h3>
                <div>
                  <InfoRow label="Способ" value={deliveryLabel(order)} />
                  <InfoRow
                    label="Оплата"
                    value={PAYMENT_LABELS[order.payment] ?? order.payment}
                  />
                </div>

                {order.delivery !== "pickup" && (order.pointId || addressLine) ? (
                  <div
                    style={{
                      display: "grid",
                      gap: 4,
                      borderTop: `1px solid ${p.rowBorder}`,
                      paddingTop: 10,
                    }}
                  >
                    <span style={{ color: p.muted, fontSize: 14 }}>
                      {order.pointId ? "Пункт выдачи" : "Адрес доставки"}
                    </span>
                    {order.pointId ? (
                      <span style={{ fontSize: 16 }}>Код ПВЗ: {order.pointId}</span>
                    ) : null}
                    {addressLine ? (
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                        <span style={{ overflowWrap: "anywhere", fontSize: 16, flex: 1 }}>
                          {addressLine}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyContact(addressLine)}
                          aria-label="Скопировать адрес"
                          style={{
                            ...copyButton,
                            width: 34,
                            height: 34,
                            border: `1px solid ${p.inputBorder}`,
                            borderRadius: 8,
                            flexShrink: 0,
                          }}
                        >
                          {copied === addressLine ? "✓" : <CopyIcon />}
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {hasCarrier ? (
                  <div
                    style={{
                      display: "grid",
                      gap: 6,
                      borderTop: `1px solid ${p.rowBorder}`,
                      paddingTop: 10,
                    }}
                  >
                    <span style={{ color: p.muted, fontSize: 14 }}>Трек-номер</span>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        value={trackNumberInput}
                        onChange={(event) => setTrackNumberInput(event.target.value)}
                        placeholder="Добавить трек-номер"
                        aria-label="Трек-номер"
                        style={{ ...input, flex: 1, minWidth: 0 }}
                      />
                      <button
                        type="button"
                        onClick={() => void saveTrackNumber()}
                        disabled={!order || trackNumberInput === order.trackNumber}
                        style={secondary}
                      >
                        Сохранить
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            </div>
          </div>

          {/* Модалка редактирования записи журнала платежей (макет формы) */}
          {editingPayment ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Изменить платёж"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && !paymentBusy) setEditingPayment(null);
              }}
              style={{
                position: "fixed",
                inset: 0,
                zIndex: 50,
                background: "rgba(0, 0, 0, 0.55)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 16,
              }}
            >
              <div
                style={{
                  background: p.card,
                  color: p.text,
                  border: `1px solid ${p.border}`,
                  borderRadius: 16,
                  padding: 24,
                  width: "min(560px, 100%)",
                  maxHeight: "92vh",
                  overflowY: "auto",
                  display: "grid",
                  gap: 16,
                  boxSizing: "border-box",
                  boxShadow: "0 20px 50px rgba(0, 0, 0, 0.35)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Изменить платёж</h2>
                    <div style={{ marginTop: 4, color: p.muted, fontSize: 13 }}>
                      Инвойс {order.number}/
                      {payments.find((item) => item.id === editingPayment.id)?.sequence ?? ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingPayment(null)}
                    disabled={paymentBusy}
                    aria-label="Закрыть"
                    style={{
                      border: "none",
                      background: "transparent",
                      color: p.muted,
                      fontSize: 24,
                      lineHeight: 1,
                      cursor: paymentBusy ? "not-allowed" : "pointer",
                      padding: 0,
                      flexShrink: 0,
                    }}
                  >
                    ×
                  </button>
                </div>

                {/* Сумма: крупное поле + остаток по инвойсу */}
                <div
                  style={{
                    border: `1px solid ${p.border}`,
                    borderRadius: 12,
                    background: p.inputBg,
                    overflow: "hidden",
                  }}
                >
                  <div style={{ padding: "14px 16px 12px" }}>
                    <label htmlFor="payment-edit-amount" style={{ display: "block", fontSize: 13, color: p.muted }}>
                      Сумма, ₽
                    </label>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                      <input
                        id="payment-edit-amount"
                        type="number"
                        value={editingPayment.amount}
                        autoFocus
                        onChange={(event) =>
                          setEditingPayment({ ...editingPayment, amount: event.target.value })
                        }
                        style={{
                          flex: 1,
                          minWidth: 0,
                          border: "none",
                          outline: "none",
                          background: "transparent",
                          color: p.text,
                          fontSize: 34,
                          fontWeight: 800,
                          fontVariantNumeric: "tabular-nums",
                          padding: 0,
                        }}
                      />
                      <span style={{ fontSize: 28, fontWeight: 700, color: p.text }}>₽</span>
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      flexWrap: "wrap",
                      padding: "10px 16px",
                      borderTop: `1px solid ${p.border}`,
                    }}
                  >
                    <span style={{ color: p.muted, fontSize: 13 }}>
                      Остаток по инвойсу:{" "}
                      <strong style={{ color: p.text, fontSize: 15 }}>{formatRub(editingRemaining)}</strong>
                    </span>
                    {editingRemaining > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPayment({ ...editingPayment, amount: String(editingRemaining) })
                        }
                        style={{
                          border: "none",
                          background: "transparent",
                          padding: 0,
                          color: p.accent,
                          fontWeight: 700,
                          fontSize: 13,
                          cursor: "pointer",
                        }}
                      >
                        Внести весь остаток
                      </button>
                    ) : null}
                  </div>
                </div>

                <label style={{ display: "grid", gap: 6, fontSize: 13, color: p.muted }}>
                  Тип
                  <select
                    value={editingPayment.kind}
                    onChange={(event) =>
                      setEditingPayment({ ...editingPayment, kind: event.target.value })
                    }
                    style={{ ...input, width: "100%", height: 46, boxSizing: "border-box" }}
                  >
                    {(["prepayment", "final", "manual"] as const).map((kind) => (
                      <option key={kind} value={kind}>
                        {PAYMENT_KIND_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                </label>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
                    gap: 14,
                  }}
                >
                  <label style={{ display: "grid", gap: 6, fontSize: 13, color: p.muted }}>
                    Дата платежа
                    <input
                      type="datetime-local"
                      value={editingPayment.date}
                      onChange={(event) =>
                        setEditingPayment({ ...editingPayment, date: event.target.value })
                      }
                      style={{ ...input, width: "100%", height: 46, boxSizing: "border-box" }}
                    />
                  </label>
                  <label style={{ display: "grid", gap: 6, fontSize: 13, color: p.muted }}>
                    Банк
                    <select
                      value={editingPayment.bank}
                      onChange={(event) =>
                        setEditingPayment({ ...editingPayment, bank: event.target.value })
                      }
                      style={{ ...input, width: "100%", height: 46, boxSizing: "border-box" }}
                    >
                      <option value="">Банк не указан</option>
                      {editingPayment.bank && !banks.includes(editingPayment.bank) ? (
                        <option value={editingPayment.bank}>
                          {editingPayment.bank} (нет в списке)
                        </option>
                      ) : null}
                      {banks.map((bank) => (
                        <option key={bank} value={bank}>
                          {bank}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label style={{ display: "grid", gap: 6, fontSize: 13, color: p.muted }}>
                  Комментарий
                  <textarea
                    value={editingPayment.comment}
                    maxLength={200}
                    rows={3}
                    placeholder="Например, номер платёжки"
                    onChange={(event) =>
                      setEditingPayment({ ...editingPayment, comment: event.target.value })
                    }
                    style={{
                      ...input,
                      height: "auto",
                      minHeight: 78,
                      padding: "10px 12px",
                      width: "100%",
                      boxSizing: "border-box",
                      fontFamily: "inherit",
                      lineHeight: 1.4,
                      resize: "vertical",
                    }}
                  />
                </label>

                {paymentError ? (
                  <p style={{ margin: 0, color: "#A80000", fontSize: 13 }}>{paymentError}</p>
                ) : null}

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: 10,
                    flexWrap: "wrap",
                    borderTop: `1px solid ${p.border}`,
                    paddingTop: 16,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setEditingPayment(null)}
                    disabled={paymentBusy}
                    style={{ ...secondary, height: 44, padding: "0 20px" }}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={() => void savePayment()}
                    disabled={paymentBusy}
                    style={{
                      ...button,
                      height: 44,
                      padding: "0 22px",
                      opacity: paymentBusy ? 0.6 : 1,
                    }}
                  >
                    Сохранить изменения
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}
