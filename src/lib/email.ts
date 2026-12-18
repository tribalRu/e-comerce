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
export function orderStatusEmail(
  order: { number: string; total: number; status: string },
  items: { name: string; quantity: number }[],
): { subject: string; html: string } {
  const label = orderStatusLabel(order.status);
  const itemLines = items
    .map((item) => `${item.name} ×${item.quantity}`)
    .join("<br>");
  return {
    subject: `Заказ ${order.number}: ${label}`,
    html: layout(
      `Заказ ${order.number}`,
      [
        `Статус: <b>${label}</b>`,
        `Сумма: ${new Intl.NumberFormat("ru-RU").format(order.total)} ₽`,
        itemLines ? `<br><br>${itemLines}` : "",
      ].join("<br>"),
    ),
  };
}
