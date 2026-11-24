import * as draftsRoute from "../../../src/app/api/internal/catalog/drafts/route";
import * as lookupRoute from "../../../src/app/api/internal/catalog/lookup/route";
import * as imagesRoute from "../../../src/app/api/internal/catalog/products/[id]/images/route";
import * as scrapeDataRoute from "../../../src/app/api/internal/catalog/products/[id]/scrape-data/route";
import { signInternal } from "./sign-internal";

const BASE = "http://127.0.0.1:3000";

export type Json = { status: number; body: unknown };

/** Обработчик внутреннего маршрута каталога по пути (например, /api/internal/catalog/drafts). */
export function handlerFor(path: string, method: "POST" | "PATCH"): (
  request: Request,
  context: { params: Promise<{ id: string }> },
) => Promise<Response> {
  const segments = path.split("/");
  const tail = segments.slice(4).join("/");
  const productId = path.match(/\/products\/(\d+)\//)?.[1] ?? "1";

  if (tail === "drafts") return (request) => draftsRoute.POST(request);
  if (tail === "lookup") return (request) => lookupRoute.POST(request);
  if (tail.endsWith("/images") && method === "POST") {
    return (request) => imagesRoute.POST(request, { params: Promise.resolve({ id: productId }) });
  }
  if (tail.endsWith("/scrape-data") && method === "PATCH") {
    return (request) => scrapeDataRoute.PATCH(request, { params: Promise.resolve({ id: productId }) });
  }
  throw new Error(`Нереализовано: ${method} /${tail}`);
}

async function readJson(response: Response): Promise<Json> {
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/**
 * Калл обработчика внутреннего каталога: Request с подписью (по умолчанию)
 * или без неё (`signed: false`).
 */
export async function callInternalRoute(
  path: string,
  method: "POST" | "PATCH",
  body?: unknown,
  options: { signed?: boolean } = {},
): Promise<Json> {
  const signed = options.signed !== false;
  const headers = new Headers({
    "content-type": "application/json",
    ...(signed ? signInternal(method, path, body) : {}),
  });
  const request = new Request(new URL(path, BASE), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await handlerFor(path, method)(request, { params: Promise.resolve({ id: "1" }) });
  return readJson(response);
}
