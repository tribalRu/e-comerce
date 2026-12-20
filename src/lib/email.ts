// Отправка писем через Resend (HTTP API, без новой зависимости).
//
// Переменные окружения:
//   RESEND_API_KEY   - ключ Resend (Sending access);
//   EMAIL_FROM       - адрес отправителя с подтверждённого домена
//                      (mail@notification.zetashop.top); имя магазина
//                      «Zetashop» добавляется к нему как display name;
//   EMAIL_REPLY_TO   - адрес, на который покупатель может ответить
//                      (по умолчанию mail@zetashop.top);
//   PUBLIC_SITE_URL  - публичный адрес сайта для ссылок и картинок в письме
//                      (иначе BETTER_AUTH_URL, иначе https://zetashop.top).
//
// Недоступная почта не ломает действия сайта: отправка best-effort,
// ошибка только в лог (пароль по-прежнему нельзя сбросить без письма - это
// увидит пользователь по отсутствию ссылки).

import { orderStatusLabel } from "./order-status";
import {
  ORDER_CANCELLED_PAID,
  ORDER_CANCELLED_UNPAID,
  ORDER_CONFIRMED,
  ORDER_DELIVERED,
  ORDER_SHIPPED,
  PAYMENT_AWAITING,
  PAYMENT_PAID,
  PAYMENT_PREPAID,
} from "./email-templates";

interface EmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendEmail(input: EmailInput): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    console.warn("Почта не настроена: нет RESEND_API_KEY или EMAIL_FROM");
    return false;
  }

  try {
    // Название магазина в поле «От кого»: почтовик покажет его вместо адреса
    const fromWithName = from.includes("<") ? from : `"Zetashop" <${from}>`;
    const replyTo = process.env.EMAIL_REPLY_TO;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromWithName,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      console.error("Resend отклонил письмо:", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Resend недоступен:", error instanceof Error ? error.name : "unknown");
    return false;
  }
}

/** Общий каркас письма в стиле магазина. */
function layout(title: string, body: string, action?: { url: string; label: string }): string {
  return [
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1f2937">',
    `<h1 style="font-size:20px;margin:0 0 12px">${title}</h1>`,
    `<p style="font-size:15px;line-height:1.6;margin:0 0 20px">${body}</p>`,
    action
      ? `<p style="margin:0 0 24px"><a href="${action.url}" style="display:inline-block;background:#CC0000;color:#fff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:999px">${action.label}</a></p>`
      : "",
    '<p style="font-size:12px;color:#6b7280;margin:0">Если вы не запрашивали это письмо, просто проигнорируйте его.</p>',
    '<p style="font-size:12px;color:#9ca3af;margin:16px 0 0">Zetashop · zetashop.top</p>',
    "</div>",
  ].join("");
}

/** Письмо сброса пароля. */
export function resetPasswordEmail(name: string, url: string): { subject: string; html: string } {
  return {
    subject: "Сброс пароля в Zetashop",
    html: layout(
      "Сброс пароля",
      `${name ? `${name}, ` : ""}мы получили запрос на сброс пароля. Ссылка действует один час.`,
      { url, label: "Задать новый пароль" },
    ),
  };
}

/** Письмо подтверждения email. */
export function verifyEmail(name: string, url: string): { subject: string; html: string } {
  return {
    subject: "Подтверждение email в Zetashop",
    html: layout(
      "Подтверждение email",
      `${name ? `${name}, ` : ""}подтвердите адрес, чтобы получать статусы заказов.`,
      { url, label: "Подтвердить email" },
    ),
  };
}

/** Письмо о смене email: подтверждение уходит на текущий (старый) адрес. */
export function changeEmailEmail(
  name: string,
  newEmail: string,
  url: string,
): { subject: string; html: string } {
  return {
    subject: "Подтверждение смены email в Zetashop",
    html: layout(
      "Смена email",
      `${name ? `${name}, ` : ""}запрошена смена адреса на ${newEmail}. Если это вы, подтвердите смену — на новый адрес придёт ещё одно письмо.`,
      { url, label: "Подтвердить смену" },
    ),
  };
}

/** Уведомление о смене пароля (после успешной смены, без кнопки). */
export function passwordChangedEmail(name: string): { subject: string; html: string } {
  return {
    subject: "Пароль в Zetashop изменён",
    html: layout(
      "Пароль изменён",
      `${name ? `${name}, ` : ""}пароль от вашего аккаунта был изменён. Если это сделали не вы, сбросьте пароль и свяжитесь с магазином.`,
    ),
  };
}

/** Письмо о статусе заказа: оформлен, оплачен, отправлен и т.д. */
export interface OrderEmailData {
  name?: string;
  order: {
    // id заказа в orders: по нему письмо ведёт на страницу конкретного заказа
    id?: string;
    number: string;
    total: number;
    status: string;
    delivery?: string;
    address?: string | null;
    payment?: string;
    createdAt?: string;
    // Предоплата по заказу: строка «К оплате» и приписка про остаток
    prepaymentExpected?: number;
  };
  items: {
    name: string;
    nameOriginal?: string;
    quantity: number;
    price?: number;
    image?: string;
  }[];
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) =>
    char === "&" ? "&amp;" : char === "<" ? "&lt;" : char === ">" ? "&gt;" : "&quot;",
  );
}

function money(value: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(value)} ₽`;
}

// ---------------------------------------------------------------------------
// Письма о заказе: HTML-шаблоны дизайна zetashop-emails

/** Публичный адрес сайта: в письме не должно быть localhost или локальных IP. */
function shopUrl(): string {
  const raw = process.env.PUBLIC_SITE_URL ?? process.env.BETTER_AUTH_URL ?? "https://zetashop.top";
  return raw.replace(/\/+$/, "");
}

/** Адрес поддержки: на него отвечают покупатели. */
function supportEmail(): string {
  return process.env.EMAIL_REPLY_TO ?? "mail@zetashop.top";
}

const ORDER_TEMPLATES = {
  "order-confirmed": ORDER_CONFIRMED,
  "order-shipped": ORDER_SHIPPED,
  "order-delivered": ORDER_DELIVERED,
  "order-cancelled-unpaid": ORDER_CANCELLED_UNPAID,
  "order-cancelled-paid": ORDER_CANCELLED_PAID,
  "payment-awaiting": PAYMENT_AWAITING,
  "payment-paid": PAYMENT_PAID,
  "payment-prepaid": PAYMENT_PREPAID,
} as const;

type OrderTemplateName = keyof typeof ORDER_TEMPLATES;

/** Шаблон по статусу заказа; отменённый с предоплатой - письмо об отмене оплаченного. */
function orderTemplateName(status: string, prepaymentExpected: number): OrderTemplateName {
  switch (status) {
    case "paid":
      return "payment-paid";
    case "shipped":
      return "order-shipped";
    case "ready":
      return "order-delivered";
    case "cancelled":
      return prepaymentExpected > 0 ? "order-cancelled-paid" : "order-cancelled-unpaid";
    default:
      return "order-confirmed";
  }
}

/** Подставить значения в {{placeholders}}; неизвестные ключи становятся пустыми. */
function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(
    /\{\{\s*([a-z0-9_]+)\s*\}\}/g,
    (_match, key: string) => values[key] ?? "",
  );
}

/** Повторить блок позиций между ITEMS_START и ITEMS_END для каждого товара. */
function renderItems(template: string, items: Record<string, string>[]): string {
  const start = template.indexOf("<!-- ITEMS_START");
  const end = template.indexOf("<!-- ITEMS_END");
  if (start < 0 || end < 0) return template;
  const block = template.slice(template.indexOf("-->", start) + 3, end);
  const rendered = items.map((item) => fillTemplate(block, item)).join("");
  return template.slice(0, start) + rendered + template.slice(template.indexOf("-->", end) + 3);
}

/** Абсолютный адрес картинки: относительные пути каталога в письме не откроются. */
function absoluteImageUrl(image: string | undefined): string {
  const value = (image ?? "").trim();
  if (!value) return `${shopUrl()}/images/email/logo.png`;
  if (/^https?:\/\//i.test(value)) return value;
  return `${shopUrl()}${value.startsWith("/") ? "" : "/"}${value}`;
}

/**
 * Письмо о заказе по HTML-шаблону дизайна: трекер статуса, номер и срок,
 * кнопка, позиции с миниатюрами, итоги, адрес и подвал поддержки.
 * Тема и текстовая версия собираются из тех же данных.
 */
export function orderEmail(data: OrderEmailData): { subject: string; html: string; text: string } {
  const { order, items } = data;
  const label = orderStatusLabel(order.status);
  const isNew = order.status === "new";
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + (item.price ?? 0) * item.quantity, 0);
  // Доставка отдельным полем не хранится: total включает её, восстанавливаем
  const delivery = Math.max(0, order.total - subtotal);
  const base = shopUrl();
  // Ссылка на конкретный заказ в ЛК; id уже закодирован, разметка шаблона
  // подставляет адрес как есть (как и в старом письме)
  const accountUrl = order.id
    ? `${base}/?account=order&order=${encodeURIComponent(order.id)}`
    : `${base}/?account=1`;
  const orderDate = order.createdAt
    ? new Date(order.createdAt).toLocaleDateString("ru-RU")
    : "";
  const firstName = (data.name ?? "").trim().split(/\s+/)[0] ?? "";
  const prepayment = order.prepaymentExpected ?? 0;
  const addressText =
    order.address ??
    (order.delivery === "pickup" ? "Самовывоз: Москва, ул. Кукольная, 7" : "");

  const itemValues = items.map((item) => ({
    item_image: escapeHtml(absoluteImageUrl(item.image)),
    item_name_ru: escapeHtml(item.name),
    item_name_en: escapeHtml(item.nameOriginal ?? ""),
    item_qty: String(item.quantity),
    item_price: item.price !== undefined ? money(item.price) : "",
    item_total: item.price !== undefined ? money(item.price * item.quantity) : "",
  }));

  const values: Record<string, string> = {
    shop_url: `${base}/`,
    logo_url: `${base}/images/email/logo.png`,
    support_email: escapeHtml(supportEmail()),
    order_number: escapeHtml(order.number),
    order_date: escapeHtml(orderDate),
    order_url: accountUrl,
    first_name: escapeHtml(firstName),
    customer_name: escapeHtml(data.name ?? ""),
    delivery_address: escapeHtml(addressText),
    items_count: String(count),
    subtotal: money(subtotal),
    shipping: delivery === 0 ? "Бесплатно" : money(delivery),
    total: money(order.total),
    eta:
      order.status === "ready"
        ? "готов к выдаче"
        : order.status === "shipped"
          ? "в пути"
          : "уточним после отправки",
    payment_method: order.payment === "cash" ? "При получении" : "Картой онлайн",
    // Причину и дату отмены сервис заказов пока не хранит
    cancel_date: escapeHtml(new Date().toLocaleDateString("ru-RU")),
    cancel_reason: "не указана",
    pay_until: "",
    payment_date: escapeHtml(orderDate),
    paid_amount: prepayment > 0 ? money(prepayment) : "",
    remaining_amount: prepayment > 0 ? money(Math.max(0, order.total - prepayment)) : "",
    refund_amount: prepayment > 0 ? money(prepayment) : "",
    refund_note:
      prepayment > 0
        ? "Возврат выполним на исходный способ оплаты в течение нескольких дней."
        : "",
  };

  const template = ORDER_TEMPLATES[orderTemplateName(order.status, prepayment)];
  const html = fillTemplate(renderItems(template, itemValues), values);

  // Текстовая версия для клиентов без HTML
  const text = [
    isNew
      ? `Спасибо за заказ${firstName ? `, ${firstName}` : ""}!`
      : `Заказ ${order.number}: ${label}`,
    `Заказ № ${order.number}${orderDate ? ` от ${orderDate}` : ""}`,
    "",
    ...items.map(
      (item) =>
        `- ${item.name} ×${item.quantity}${
          item.price !== undefined ? ` - ${money(item.price * item.quantity)}` : ""
        }`,
    ),
    "",
    `Товары (${count}): ${money(subtotal)}`,
    `Доставка: ${delivery === 0 ? "Бесплатно" : money(delivery)}`,
    `Итого: ${money(order.total)}`,
    ...(prepayment > 0 ? [`К оплате: ${money(prepayment)}`] : []),
    ...(addressText ? ["", `Доставка: ${addressText}`] : []),
    "",
    `Статус: ${label}`,
    `Посмотреть заказ: ${accountUrl}`,
    "",
    `Zetashop · ${base}`,
  ].join("\n");

  return {
    subject: isNew ? `Спасибо за заказ ${order.number}` : `Заказ ${order.number}: ${label}`,
    html,
    text,
  };
}
