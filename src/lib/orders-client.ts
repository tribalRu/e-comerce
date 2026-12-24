// Клиент сервиса заказов (mini-services/orders): подписанные HMAC-запросы,
// тот же контракт, что importer↔сайт (см. src/lib/internal-auth.ts).
//
// Сервис заказов может быть недоступен: вызывающий код получает
// OrdersUnavailableError и решает, что показать пользователю.

import { createHash, createHmac } from "node:crypto";

const TIMEOUT_MS = 10_000;

export class OrdersUnavailableError extends Error {
  /** HTTP-код ответа orders, если сервис ответил (409/404 бывают осмысленными) */
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export interface OrdersOrderItem {  productId: number;
  name: string;
  price: number;
  image: string;
  quantity: number;
  withShipper: boolean;
  shipperFee: number;
  /** Предоплата за единицу, ₽ (0 - не требуется) */
  prepaymentAmount: number;
}

export interface CreatedOrder {
  id: string;
  number: string;
  total: number;
  prepaymentExpected: number;
  createdAt: string;
}

export interface ServiceOrder extends CreatedOrder {
  userId: string | null;
  status: string;
  delivery: string;
  payment: string;
  customerName: string;
  phone: string;
  email: string | null;
  address: string | null;
  comment: string | null;
  items: (Omit<OrdersOrderItem, "productId"> & { id: string; productId: number })[];
}

function ordersUrl(): string {
  return (process.env.ORDERS_URL ?? "http://127.0.0.1:3002").replace(/\/+$/, "");
}

async function callOrders<T>(method: string, path: string, payload?: unknown): Promise<T> {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret) throw new OrdersUnavailableError("INTERNAL_API_SECRET не задан");

  const body = payload === undefined ? "" : JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const hash = createHash("sha256").update(body).digest("hex");
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.${method}.${path}.${hash}`)
    .digest("hex");

  let response: Response;
  try {
    response = await fetch(`${ordersUrl()}${path}`, {
      method,
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        "x-internal-timestamp": timestamp,
        "x-internal-signature": signature,
      },
      body: body || undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    console.error("Orders service:", error);
    throw new OrdersUnavailableError("Сервис заказов недоступен");
  }
  if (!response.ok) {
    console.error(`Orders ${method} ${path}: HTTP ${response.status}`);
    throw new OrdersUnavailableError(`Сервис заказов ответил ${response.status}`, response.status);
  }
  return (await response.json()) as T;
}

/** Создать заказ. Повтор с тем же idempotencyKey вернёт тот же заказ. */
export async function createOrderInOrders(input: {
  idempotencyKey: string;
  userId: string | null;
  cartId: string;
  customerName: string;
  phone: string;
  email: string | null;
  address: string | null;
  /** Части адреса: формы и админка показывают их вместо разбора строки */
  addressParts: {
    region: string;
    city: string;
    street: string;
    line2: string;
    postalCode: string;
  };
  pointId: string | null;
  /** Транспортная компания: post | yandex | ozon (пусто - не выбрана) */
  carrier: string;
  /** Ожидаемый срок доставки на момент оформления (снимок для уточнения) */
  deliveryInfo?: string;
  delivery: string;
  payment: string;
  comment: string | null;
  total: number;
  items: OrdersOrderItem[];
}): Promise<CreatedOrder> {
  const data = await callOrders<{ order: CreatedOrder }>("POST", "/api/internal/orders", input);
  return data.order;
}

/** История заказов покупателя для ЛК. */
export async function fetchAccountOrders(userId: string): Promise<{ orders: ServiceOrder[] }> {
  return callOrders<{ orders: ServiceOrder[] }>(
    "GET",
    `/api/internal/orders?userId=${encodeURIComponent(userId)}`,
  );
}

/** Изменить доставку заказа из ЛК (только свой и до отгрузки - проверяет orders). */
export async function updateOrderInOrders(input: {
  orderId: string;
  userId: string;
  address?: string | null;
  addressParts?: {
    region: string;
    city: string;
    street: string;
    line2: string;
    postalCode: string;
  };
  delivery: "courier" | "pickup";
  carrier?: string;
  deliveryInfo?: string;
  pointId?: string | null;
}): Promise<void> {
  await callOrders("PATCH", `/api/internal/orders/${encodeURIComponent(input.orderId)}`, input);
}

export interface DeliveryTerm {
  carrier: string;
  region: string;
  city: string;
  days: number;
}

/** Сроки из справочника orders по городу (и опционально региону/ТК). */
export async function lookupDeliveryTerms(input: {
  city: string;
  region?: string;
  carrier?: string;
}): Promise<DeliveryTerm[]> {
  const params = new URLSearchParams({ city: input.city });
  if (input.region) params.set("region", input.region);
  if (input.carrier) params.set("carrier", input.carrier);
  const data = await callOrders<{ terms?: DeliveryTerm[] }>(
    "GET",
    `/api/internal/delivery-terms?${params.toString()}`,
  );
  return Array.isArray(data.terms) ? data.terms : [];
}

/** Уникальные товары из заказов покупателя (для отзывов). */
export async function fetchPurchasedProductIds(userId: string): Promise<number[]> {
  const data = await callOrders<{ productIds: number[] }>(
    "GET",
    `/api/internal/orders/purchased?userId=${encodeURIComponent(userId)}`,
  );
  return data.productIds;
}
