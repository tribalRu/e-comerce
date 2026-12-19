import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/internal/payment-notify/route";

const SECRET = process.env.INTERNAL_API_SECRET as string;
const PATH = "/api/internal/payment-notify";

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

const payload = JSON.stringify({
  userId: "user-1",
  email: "buyer@example.com",
  orderNumber: "КМ-000001",
  amount: 1000,
  paid: 1000,
  total: 5000,
});

describe("/api/internal/payment-notify", () => {
  it("без подписи → 401", async () => {
    const request = new NextRequest(`http://localhost:3000${PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
    });
    expect((await POST(request)).status).toBe(401);
  });

  it("с подписью → 200, уведомления мягкие", async () => {
    const response = await POST(signed(payload));
    expect(response.status).toBe(200);
    // Пользователя нет / Telegram и почта не настроены - не ошибка запроса
    expect(await response.json()).toEqual({ ok: true, notified: false, emailed: false });
  });

  it("неверное тело → 400", async () => {
    expect((await POST(signed(JSON.stringify({ orderNumber: 1 })))).status).toBe(400);
  });
});
