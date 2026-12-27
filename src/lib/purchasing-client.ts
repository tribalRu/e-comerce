// Клиент сервиса закупок (mini-services/purchasing): подписанные HMAC-запросы,
// тот же контракт, что importer/orders↔сайт (см. src/lib/internal-auth.ts).
//
// Проверка остатков мягкая: если сервис не настроен или недоступен, сайт
// возвращает null и работает по локальному Product.stock.

import { createHash, createHmac } from "node:crypto";

const TIMEOUT_MS = 5_000;

export interface StockAvailability {
  productId: number;
  tracked: boolean;
  available: number;
  stocks: Array<{
    warehouseId: string;
    warehouseName: string;
    warehouseKind: string;
    quantity: number;
    reserved: number;
    available: number;
  }>;
}

function purchasingUrl(): string {
  return (process.env.PURCHASING_URL ?? "http://127.0.0.1:3003").replace(/\/+$/, "");
}

async function signedGet<T>(path: string, timeoutMs: number): Promise<T | null> {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret) return null;

  const timestamp = String(Math.floor(Date.now() / 1000));
  const hash = createHash("sha256").update("").digest("hex");
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.GET.${path}.${hash}`)
    .digest("hex");

  try {
    const response = await fetch(`${purchasingUrl()}${path}`, {
      method: "GET",
      headers: {
        "x-internal-timestamp": timestamp,
        "x-internal-signature": signature,
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** Наличие товара на складах сервиса закупок; null — сервис недоступен. */
export async function fetchStockAvailability(
  productId: number,
): Promise<StockAvailability | null> {
  const data = await signedGet<StockAvailability>(
    `/api/purchasing/stock?productId=${productId}`,
    TIMEOUT_MS,
  );
  if (
    !data ||
    typeof data.available !== "number" ||
    typeof data.tracked !== "boolean" ||
    !Array.isArray(data.stocks)
  ) {
    return null;
  }
  return data;
}
