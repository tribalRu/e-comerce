// Отправка писем через Resend (HTTP API, без новой зависимости).
//
// Переменные окружения:
//   RESEND_API_KEY - ключ Resend (Sending access);
//   EMAIL_FROM     - адрес отправителя с подтверждённого домена
//                    (mail@notification.zetashop.top).
//
// Недоступная почта не ломает действия сайта: отправка best-effort,
// ошибка только в лог (пароль по-прежнему нельзя сбросить без письма - это
// увидит пользователь по отсутствию ссылки).

import { orderStatusLabel } from "./order-status";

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
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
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

/**
 * Письмо о заказе в стиле магазина: приветствие, позиции с миниатюрами и
 * ценами, сводка, адрес и кнопка в ЛК. Последнее письмо о статусе то же самое,
 * меняется заголовок и тема.
 */
export function orderEmail(data: OrderEmailData): { subject: string; html: string } {
  const { order, items } = data;
  const label = orderStatusLabel(order.status);
  const isNew = order.status === "new";
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + (item.price ?? 0) * item.quantity, 0);
  // Доставка отдельным полем не хранится: total включает её, восстанавливаем
  const delivery = Math.max(0, order.total - subtotal);
  const accountUrl = order.id
    ? `${(process.env.BETTER_AUTH_URL ?? "https://zetashop.top").replace(/\/+$/, "")}/?account=order&order=${encodeURIComponent(order.id)}`
    : `${(process.env.BETTER_AUTH_URL ?? "https://zetashop.top").replace(/\/+$/, "")}/?account=1`;

  const itemRows = items
    .map((item) =>
      [
        '<table role="presentation" width="100%" style="border-top:1px solid #e5e7eb"><tr>',
        item.image
          ? `<td width="64" valign="top" style="padding:12px 12px 12px 0"><img src="${escapeHtml(item.image)}" width="64" height="64" alt="" style="display:block;border-radius:8px;object-fit:cover"></td>`
          : "",
        '<td valign="top" style="padding:12px 0">',
        `<div style="font-size:14px;font-weight:bold">${escapeHtml(item.name)}</div>`,
        item.nameOriginal
          ? `<div style="font-size:12px;color:#9ca3af">${escapeHtml(item.nameOriginal)}</div>`
          : "",
        `<div style="font-size:13px;color:#6b7280;margin-top:4px">${item.quantity} шт.${
          item.price !== undefined ? ` · ${money(item.price)}` : ""
        }</div>`,
        "</td>",
        item.price !== undefined
          ? `<td valign="top" style="padding:12px 0;text-align:right;font-weight:bold;white-space:nowrap">${money(item.price * item.quantity)}</td>`
          : "",
        "</tr></table>",
      ].join(""),
    )
    .join("");

  const summaryRow = (name: string, value: string, strong = false): string =>
    `<tr${strong ? ' style="font-weight:bold;font-size:16px"' : ""}><td style="padding:4px 0">${name}</td><td style="padding:4px 0;text-align:right;white-space:nowrap">${value}</td></tr>`;

  const deliveryBlock = order.address
    ? `<p style="font-size:14px;line-height:1.5;margin:0"><b>Доставка</b><br>${escapeHtml(order.address)}</p>`
    : order.delivery === "pickup"
      ? '<p style="font-size:14px;margin:0"><b>Получение</b><br>Самовывоз из магазина</p>'
      : "";

  const prepayment = order.prepaymentExpected ?? 0;
  const prepaymentBlock =
    prepayment > 0
      ? [
          '<div style="margin-top:20px;border-top:1px solid #e5e7eb;padding-top:16px;font-size:14px">',
          `<p style="margin:0;font-weight:bold">К оплате: ${money(prepayment)}</p>`,
          '<p style="margin:4px 0 0;color:#6b7280">Остальную часть необходимо будет оплатить по факту поступления в продажу. Мы отправим оповещение, когда товар станет доступен.</p>',
          "</div>",
        ].join("")
      : "";

  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1f2937">',
    `<h1 style="font-size:22px;margin:0 0 4px">${isNew ? `Спасибо за заказ${data.name ? `, ${escapeHtml(data.name)}` : ""}!` : `Заказ ${escapeHtml(order.number)}`}</h1>`,
    `<p style="font-size:13px;color:#6b7280;margin:0 0 16px">${
      order.createdAt
        ? `Оформлен ${new Date(order.createdAt).toLocaleDateString("ru-RU")} · `
        : ""
    }${escapeHtml(label)}</p>`,
    itemRows,
    '<table role="presentation" width="100%" style="margin-top:8px;font-size:14px">',
    summaryRow(`Товары (${count})`, money(subtotal)),
    summaryRow("Доставка", delivery === 0 ? "Бесплатно" : money(delivery)),
    summaryRow("Итого", money(order.total), true),
    "</table>",
    prepaymentBlock,
    deliveryBlock
      ? `<div style="margin-top:20px;border-top:1px solid #e5e7eb;padding-top:16px">${deliveryBlock}</div>`
      : "",
    `<p style="margin:24px 0"><a href="${accountUrl}" style="display:inline-block;border:1px solid #CC0000;color:#CC0000;text-decoration:none;font-weight:bold;padding:10px 20px;border-radius:8px">Посмотреть заказ</a></p>`,
    '<p style="font-size:12px;color:#6b7280;margin:0">Мы пришлём ещё одно письмо, когда статус заказа изменится.</p>',
    '<p style="font-size:12px;color:#9ca3af;margin:16px 0 0">Zetashop · zetashop.top</p>',
    "</div>",
  ].join("");

  return {
    subject: isNew ? `Спасибо за заказ ${order.number}` : `Заказ ${order.number}: ${label}`,
    html,
  };
}
