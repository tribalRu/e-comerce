// Клиент внутреннего API сайта: подписывает запросы тем же HMAC-контрактом,
// что importer↔сайт (см. src/lib/internal-auth.ts сайта).

import { createHash, createHmac } from "node:crypto";

const TIMEOUT_MS = 5000;

interface SiteApiResult {
  ok: boolean;
  status: number;
  body: unknown;
}

/** Подписанный POST на сайт: разбирает JSON только у успешного ответа. */
async function signedPost(
  path: string,
  payload: unknown,
  timeoutMs = TIMEOUT_MS,
): Promise<SiteApiResult> {
  const secret = process.env.INTERNAL_API_SECRET;
  const base = process.env.SITE_INTERNAL_URL ?? "http://127.0.0.1:3000";
  if (!secret) return { ok: false, status: 0, body: null };

  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const hash = createHash("sha256").update(body).digest("hex");
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.POST.${path}.${hash}`)
    .digest("hex");

  try {
    const response = await fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-timestamp": timestamp,
        "x-internal-signature": signature,
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = response.ok ? await response.json().catch(() => null) : null;
    return { ok: response.ok, status: response.status, body: json };
  } catch (error) {
    console.error("Site request:", error);
    return { ok: false, status: 0, body: null };
  }
}

/** Отправить подписанный POST на сайт. Никогда не бросает: уведомление мягкое. */
export async function callSiteApi(
  path: string,
  payload: unknown,
): Promise<{ ok: boolean; status: number }> {
  const result = await signedPost(path, payload);
  return { ok: result.ok, status: result.status };
}

/**
 * Координаты адреса через геокодер сайта (ключ Яндекса живёт на сайте).
 * null - адрес не найден или сайт недоступен: точка просто не рисуется.
 */
export async function geocodeViaSite(
  query: string,
  cityHint: string,
): Promise<{ lat: number; lon: number } | null> {
  // Геокодирование медленнее уведомлений - даём сайту больше времени
  const result = await signedPost("/api/internal/geocode", { query, cityHint }, 10_000);
  if (!result.ok) return null;
  const body = result.body as { found?: boolean; lat?: unknown; lon?: unknown } | null;
  if (!body?.found || typeof body.lat !== "number" || typeof body.lon !== "number") return null;
  return { lat: body.lat, lon: body.lon };
}

/** Уведомить сайт о смене статуса заказа (Telegram и почту отправляет сайт). */
export async function notifySiteOrderStatus(order: {
  userId: string | null;
  orderId: string;
  number: string;
  total: number;
  status: string;
  email: string | null;
  items: { name: string; quantity: number; image: string; price?: number }[];
}): Promise<boolean> {
  // Гостевому заказу уведомлять некого: нет ни Telegram-привязки, ни владельца
  if (!order.userId) return false;
  const result = await callSiteApi("/api/internal/order-notify", order);
  return result.ok;
}

/** Уведомить сайт об учтённой оплате (Telegram и почту отправляет сайт). */
export async function notifySitePayment(payment: {
  userId: string | null;
  email: string | null;
  orderNumber: string;
  amount: number;
  paid: number;
  total: number;
}): Promise<boolean> {
  if (!payment.userId && !payment.email) return false;
  const result = await callSiteApi("/api/internal/payment-notify", payment);
  return result.ok;
}
