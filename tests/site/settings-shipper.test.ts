// Надбавка за шиппер в настройках сайта: контракт GET/PUT /api/settings.

import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET, PUT } from "@/app/api/settings/route";

const ADMIN_HEADERS: Record<string, string> = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
  "content-type": "application/json",
};

async function putSettings(body: Record<string, unknown>) {
  const request = new NextRequest("http://localhost:3000/api/settings", {
    method: "PUT",
    headers: ADMIN_HEADERS,
    body: JSON.stringify(body),
  });
  const response = await PUT(request);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe("shipperSurcharge", () => {
  it("PUT 1500 → ответ и GET возвращают 1500", async () => {
    const put = await putSettings({ shipperSurcharge: 1500 });
    expect(put.status).toBe(200);
    expect(put.body.shipperSurcharge).toBe(1500);

    const get = await GET();
    const body = (await get.json()) as { shipperSurcharge: number };
    expect(body.shipperSurcharge).toBe(1500);
  });

  it("дробное значение → 400", async () => {
    expect((await putSettings({ shipperSurcharge: 1.5 })).status).toBe(400);
  });

  it("отрицательное значение → 400", async () => {
    expect((await putSettings({ shipperSurcharge: -1 })).status).toBe(400);
  });
});
