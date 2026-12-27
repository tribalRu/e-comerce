// Внутренний API закупок (HMAC, тот же контракт, что site↔importer).
//
// POST /api/purchasing/internal/suppliers         - создать поставщика
// GET  /api/purchasing/internal/suppliers          - список поставщиков
// PUT  /api/purchasing/internal/suppliers/[id]    - редактировать поставщика
// DELETE /api/purchasing/internal/suppliers/[id]  - удалить поставщика
// POST /api/purchasing/internal/warehouses        - создать склад
// GET  /api/purchasing/internal/warehouses         - список складов
// POST /api/purchasing/internal/stock             - настроить остаток
// GET  /api/purchasing/internal/stock?productId=X&warehouseId=Y - получить остаток
// POST /api/purchasing/internal/orders             - создать заказ поставщику
// GET  /api/purchasing/internal/orders?userId=X    - история заказов
// GET  /api/purchasing/internal/orders/[id]        - детали заказа
// POST /api/purchasing/internal/orders/[id]/status - обновить статус
// POST /api/purchasing/internal/orders/[id]/track  - обновить отслеживание
//
import { createHash, createHmac } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

const TIMEOUT_MS = 5000;

interface InternalResult {
  ok: boolean;
  status: number;
  body: unknown;
}

function readInternalBody(request: Request): { ok: boolean; body: string } {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || secret.length < 32) {
    return { ok: false, body: "" };
  }

  const timestampHeader = request.headers.get("x-internal-timestamp");
  const signatureHeader = request.headers.get("x-internal-signature");

  if (!timestampHeader || !signatureHeader) {
    return { ok: false, body: "" };
  }

  if (!/^\d{1,12}$/.test(timestampHeader)) {
    return { ok: false, body: "" };
  }

  const timestamp = Number(timestampHeader);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > 60) {
    return { ok: false, body: "" };
  }

  if (!/^[a-f0-9]{64}$/i.test(signatureHeader)) {
    return { ok: false, body: "" };
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(request.arrayBuffer());
  } catch {
    return { ok: false, body: "" };
  }

  if (bytes.byteLength > 1024 * 1024) {
    return { ok: false, body: "" };
  }

  const url = new URL(request.url);
  const bodyHash = createHash("sha256").update(bytes).digest("hex");
  const payload = `${timestampHeader}.POST.${url.pathname}${url.search}.${bodyHash}`;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const provided = Buffer.from(signatureHeader, "hex");

  if (provided.length !== expected.length || !createdEqual(provided, expected)) {
    return { ok: false, body: "" };
  }

  return { ok: true, body: bytes.toString("utf8") };
}

function createdEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a[i] ^ b[i];
  }
  return result === 0;
}

export { createdEqual };

export async function internalPOST(
  path: string,
  payload: unknown,
  timeoutMs = TIMEOUT_MS,
): Promise<InternalResult> {
  const secret = process.env.INTERNAL_API_SECRET;
  const base = process.env.SITE_INTERNAL_URL ?? "http://127.0.0.1:3003";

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
    console.error("Internal request:", error);
    return { ok: false, status: 0, body: null };
  }
}

// Подписанный POST для admin routes
export async function adminPOST(
  path: string,
  payload: unknown,
): Promise<{ ok: boolean; status: number }> {
  const result = await internalPOST(path, payload);
  return { ok: result.ok, status: result.status };
}

// Проверка подписи: true — подпись верна, false — ошибка.
export function verifyInternalSig(body: string, timestamp: string, signature: string): boolean {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret) return false;
  const hash = createHash("sha256").update(body).digest("hex");
  const payload = `${timestamp}.POST.${body}${hash}`;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const provided = Buffer.from(signature, "hex");
  if (provided.length !== expected.length) return false;
  return createdEqual(provided, expected);
}