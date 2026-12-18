import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/internal/order-notify/route";

const SECRET = process.env.INTERNAL_API_SECRET as string;
const PATH = "/api/internal/order-notify";

function signed(body: string): NextRequest {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const hash = createHash("sha256").update(body).digest("hex");
  const signature = createHmac("sha256", SECRET)
    .update(`${timestamp}.POST.${PATH}.${hash}`)
    .digest("hex");
  return new NextRequest(`http://localhost:3000${PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-timestamp": timestamp,
      "x-internal-signature": signature,
    },
    body,
  });
}

function payload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    userId: "user-1",
    number: "КМ-000001",
    total: 1000,
    status: "shipped",
    items: [{ name: "Кукла", quantity: 1, image: "" }],
    ...overrides,
  });
}

describe("/api/internal/order-notify", () => {
  it("без подписи → 401", async () => {
    const request = new NextRequest(`http://localhost:3000${PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload(),
    });
    expect((await POST(request)).status).toBe(401);
  });

  it("с подписью → 200, уведомления мягкие", async () => {
    const response = await POST(signed(payload({ email: "buyer@example.com" })));
    expect(response.status).toBe(200);
    // Пользователя нет / бот и почта не настроены - это не ошибка запроса
    expect(await response.json()).toEqual({ ok: true, notified: false, emailed: false });
  });

  it("неизвестный (легаси) статус → 200, уведомления не шлются", async () => {
    const response = await POST(signed(payload({ status: "legacy" })));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, notified: false, emailed: false });
  });

  it("неверное тело → 400", async () => {
    expect((await POST(signed(JSON.stringify({ number: 1 })))).status).toBe(400);
  });
});
