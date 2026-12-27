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

/**
 * Регион по городу через геокодер сайта (как в форме адреса ЛК):
 * при неоднозначности region пуст, а кандидаты - в regionOptions.
 */
export async function lookupRegionViaSite(
  city: string,
): Promise<{ region: string; regionOptions: string[] } | null> {
  const result = await signedPost(
    "/api/internal/geocode",
    { query: city, cityHint: city },
    10_000,
  );
  if (!result.ok) return null;
  const body = result.body as
    | { found?: boolean; region?: unknown; regionOptions?: unknown }
    | null;
  if (!body?.found) return null;
  const region = typeof body.region === "string" ? body.region : "";
  const regionOptions = Array.isArray(body.regionOptions)
    ? body.regionOptions.filter((value): value is string => typeof value === "string")
    : [];
  return { region, regionOptions };
}

/** Подсказки области/города из Геосаджеста сайта (ключ живёт на сайте). */
export async function suggestPlacesViaSite(
  query: string,
  kind: "region" | "city",
): Promise<string[]> {
  const result = await signedPost("/api/internal/address-suggest", { query, kind });
  if (!result.ok) return [];
  const body = result.body as { suggestions?: unknown } | null;
  if (!Array.isArray(body?.suggestions)) return [];
  return body.suggestions.filter((value): value is string => typeof value === "string");
}

/** Общий контекст заказа для писем и Telegram: статус, оплата, адрес, позиции. */
export interface OrderNotifyContext {
  userId: string | null;
  email: string | null;
  orderId: string;
  number: string;
  total: number;
  status: string;
  customerName: string;
  address: string | null;
  delivery: string;
  payment: string;
  prepaymentExpected: number;
  paidAmount: number;
  createdAt: string;
  // Дата отмены (null - заказ не отменён)
  cancelledAt: string | null;
  items: { name: string; nameOriginal?: string; quantity: number; image: string; price?: number }[];
}

/** Контекст уведомления из заказа orders (с позициями). */
export function orderNotifyContext(order: {
  id: string;
  userId: string | null;
  email: string | null;
  number: string;
  total: number;
  status: string;
  customerName: string;
  address: string | null;
  delivery: string;
  payment: string;
  prepaymentExpected: number;
  paidAmount: number;
  createdAt: Date;
  cancelledAt: Date | null;
  items: { name: string; nameOriginal: string; quantity: number; image: string; price: number }[];
}): OrderNotifyContext {
  return {
    userId: order.userId,
    email: order.email,
    orderId: order.id,
    number: order.number,
    total: order.total,
    status: order.status,
    customerName: order.customerName,
    address: order.address,
    delivery: order.delivery,
    payment: order.payment,
    prepaymentExpected: order.prepaymentExpected,
    paidAmount: order.paidAmount,
    createdAt: order.createdAt.toISOString(),
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    items: order.items.map((item) => ({
      name: item.name,
      nameOriginal: item.nameOriginal,
      quantity: item.quantity,
      image: item.image,
      price: item.price,
    })),
  };
}

/** Уведомить сайт о смене статуса заказа (Telegram и почту отправляет сайт). */
export async function notifySiteOrderStatus(order: OrderNotifyContext): Promise<boolean> {
  // Гостевому заказу без почты уведомлять некого
  if (!order.userId && !order.email) return false;
  const result = await callSiteApi("/api/internal/order-notify", order);
  return result.ok;
}

/** Уведомить сайт об учтённой оплате (Telegram и почту отправляет сайт). */
export async function notifySitePayment(
  payment: OrderNotifyContext & { amount: number; kind: string; paymentDate?: string },
): Promise<boolean> {
  if (!payment.userId && !payment.email) return false;
  const result = await callSiteApi("/api/internal/payment-notify", payment);
  return result.ok;
}
