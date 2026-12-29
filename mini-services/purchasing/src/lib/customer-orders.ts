// Клиент сервиса заказов (orders): подписанный GET сводки позиций из заказов
// покупателей для подраздела «Заказы покупателей» в управлении закупками.

import { createHash, createHmac } from "node:crypto";
import { z } from "zod";

export interface CustomerOrderCode {
  key: string;
  label: string;
  values: string[];
}

export interface CustomerOrderPosition {
  productId: number;
  name: string;
  codes: CustomerOrderCode[];
  quantity: number;
}

export class OrdersServiceUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrdersServiceUnavailableError";
  }
}

const customerOrdersResponseSchema = z.object({
  items: z.array(
    z.object({
      productId: z.number().int(),
      name: z.string(),
      codes: z.array(
        z.object({
          key: z.string(),
          label: z.string(),
          values: z.array(z.string()),
        }),
      ),
      quantity: z.number().int(),
    }),
  ),
});

const INTERNAL_TIMEOUT_MS = 10_000;
const PATH = "/api/internal/orders/customer-positions";

export async function fetchCustomerOrderPositions(): Promise<CustomerOrderPosition[]> {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || secret.length < 32) {
    throw new OrdersServiceUnavailableError("Сервис заказов не настроен");
  }
  const base = (process.env.ORDERS_URL ?? "http://127.0.0.1:3002").replace(/\/+$/, "");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const bodyHash = createHash("sha256").update("").digest("hex");
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.GET.${PATH}.${bodyHash}`)
    .digest("hex");

  let response: Response;
  try {
    response = await fetch(`${base}${PATH}`, {
      method: "GET",
      headers: {
        "x-internal-timestamp": timestamp,
        "x-internal-signature": signature,
      },
      signal: AbortSignal.timeout(INTERNAL_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    console.error("Orders service:", error);
    throw new OrdersServiceUnavailableError("Сервис заказов недоступен");
  }

  if (!response.ok) {
    console.error(`Orders GET ${PATH}: HTTP ${response.status}`);
    throw new OrdersServiceUnavailableError(`Сервис заказов ответил ${response.status}`);
  }

  const parsed = customerOrdersResponseSchema.safeParse(
    await response.json().catch(() => null),
  );
  if (!parsed.success) {
    throw new OrdersServiceUnavailableError("Некорректный ответ сервиса заказов");
  }
  return parsed.data.items;
}
