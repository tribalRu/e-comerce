// Клиент каталога сайта: подписанный GET списка позиций для выпадающего
// выбора товара в новом заказе поставщику.

import { createHash, createHmac } from "node:crypto";
import { z } from "zod";
import type { CatalogProduct } from "@/lib/catalog-types";

export type { CatalogProduct };

export class CatalogServiceUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogServiceUnavailableError";
  }
}

const catalogProductsSchema = z.object({
  products: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string(),
      sourceName: z.string().nullable().optional(),
      sourceCodes: z.string().nullable().optional(),
      status: z.string().optional().default("published"),
    }),
  ),
});

const INTERNAL_TIMEOUT_MS = 10_000;
const PATH = "/api/internal/catalog/products";

export async function fetchCatalogProducts(): Promise<CatalogProduct[]> {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || secret.length < 32) {
    throw new CatalogServiceUnavailableError("Сервис каталога не настроен");
  }
  const base = (process.env.SITE_INTERNAL_URL ?? "http://127.0.0.1:3000").replace(
    /\/+$/,
    "",
  );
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
    console.error("Catalog service:", error);
    throw new CatalogServiceUnavailableError("Сервис каталога недоступен");
  }

  if (!response.ok) {
    console.error(`Catalog GET ${PATH}: HTTP ${response.status}`);
    throw new CatalogServiceUnavailableError(`Сервис каталога ответил ${response.status}`);
  }

  const parsed = catalogProductsSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new CatalogServiceUnavailableError("Некорректный ответ сервиса каталога");
  }

  return parsed.data.products
    .map((product) => ({
      id: product.id,
      name: product.name,
      sourceName: product.sourceName ?? "",
      sourceCodes: product.sourceCodes ?? "",
      status: product.status,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru") || a.id - b.id);
}
