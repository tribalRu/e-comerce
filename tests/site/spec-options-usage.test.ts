// Контрактные тесты GET /api/spec-options/usage — сколько товаров используют
// значение поля характеристики. Значения-«маяки» уникальны, чтобы тест не
// зависел от данных других кейсов.

import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET } from "@/app/api/spec-options/usage/route";
import { createDraftProduct } from "./helpers/db-helpers";

const ADMIN = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;
// requireAdmin проверяет Origin == Host (защита от CSRF) и только потом cookie
const ORIGIN_HEADERS = { origin: "http://localhost:3000", host: "localhost:3000" };

function request(field: string, withAdmin = true): NextRequest {
  return new NextRequest(
    `http://localhost:3000/api/spec-options/usage?field=${encodeURIComponent(field)}`,
    { headers: withAdmin ? { ...ORIGIN_HEADERS, cookie: ADMIN } : { ...ORIGIN_HEADERS } },
  );
}

describe("GET /api/spec-options/usage", () => {
  it("без админской cookie → 401", async () => {
    const response = await GET(request("material", false));
    expect(response.status).toBe(401);
  });

  it("с cookie, но без Origin (как шлёт браузер для GET) → 200", async () => {
    const response = await GET(
      new NextRequest("http://localhost:3000/api/spec-options/usage?field=dollType", {
        headers: { cookie: ADMIN },
      }),
    );
    expect(response.status).toBe(200);
  });

  it("неизвестное поле → 400", async () => {
    const response = await GET(request("nosuchfield"));
    expect(response.status).toBe(400);
  });

  it("значение поля считается по товарам", async () => {
    await createDraftProduct({ specs: JSON.stringify({ material: "МаякМатериал" }) });
    await createDraftProduct({ specs: JSON.stringify({ material: "МаякМатериал" }) });
    // Значение другого поля не должно попасть в счётчик material
    await createDraftProduct({ specs: JSON.stringify({ theme: ["МаякЧужое"] }) });

    const response = await GET(request("material"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.field).toBe("material");
    expect(body.counts["МаякМатериал"]).toBe(2);
    expect(body.counts["МаякЧужое"]).toBeUndefined();
  });

  it("мультизначение в массиве считается", async () => {
    await createDraftProduct({ specs: JSON.stringify({ theme: ["МаякТема1", "МаякТема2"] }) });

    const response = await GET(request("theme"));
    const body = await response.json();
    expect(body.counts["МаякТема1"]).toBe(1);
    expect(body.counts["МаякТема2"]).toBe(1);
    expect(body.counts["МаякМатериал"]).toBeUndefined();
  });

  it("поле, которого нет ни в одном товаре → пустой счётчик", async () => {
    const response = await GET(request("packaging"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.field).toBe("packaging");
    expect(body.counts["МаякМатериал"]).toBeUndefined();
  });
});
