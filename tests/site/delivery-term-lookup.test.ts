// Гостевой срок доставки: lookup по городу/индексу через справочник orders
// и готовый deliveryInfo для адресов/заказов.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/delivery-term/route";
import { lookupDeliveryTerm, lookupDeliveryInfo } from "@/lib/delivery-lookup";
import { startFakeOrders, type FakeOrders } from "./helpers/fake-orders";

vi.mock("@/lib/yandex-geocoder", () => ({
  geocodeYandexAddress: vi.fn(async (query: string) =>
    query === "644123"
      ? { region: "Омская область", city: "Омск", postalCode: "644123" }
      : null,
  ),
}));

let fake: FakeOrders;
let previousOrdersUrl: string | undefined;

beforeAll(async () => {
  fake = await startFakeOrders((request) => {
    if (request.method === "GET" && request.path.startsWith("/api/internal/delivery-terms")) {
      const params = new URL(request.path, "http://127.0.0.1").searchParams;
      const city = params.get("city") ?? "";
      const carrier = params.get("carrier");
      if (city !== "Омск") return { body: { terms: [] } };
      const terms = [
        { carrier: "yandex", region: "Омская область", city: "Омск", days: 6 },
        { carrier: "post", region: "Омская область", city: "Омск", days: 4 },
      ];
      return {
        body: { terms: carrier ? terms.filter((row) => row.carrier === carrier) : terms },
      };
    }
    return { status: 404, body: { error: { code: "NOT_FOUND" } } };
  });
  previousOrdersUrl = process.env.ORDERS_URL;
  process.env.ORDERS_URL = fake.url;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  fake.close();
  if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousOrdersUrl;
});

function get(query: string) {
  return GET(new NextRequest(`http://localhost:3000/api/delivery-term?${query}`));
}

describe("GET /api/delivery-term", () => {
  it("по городу без ТК возвращает сроки по каждой ТК и минимальный days", async () => {
    const response = await get(`q=${encodeURIComponent("Омск")}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      found: true,
      days: 4,
      city: "Омск",
      terms: [
        { carrier: "post", days: 4 },
        { carrier: "yandex", days: 6 },
      ],
    });
  });

  it("с ТК фильтрует по перевозчику и оставляет только его срок", async () => {
    const response = await get(`q=${encodeURIComponent("Омск")}&carrier=yandex`);
    expect(await response.json()).toMatchObject({
      found: true,
      days: 6,
      terms: [{ carrier: "yandex", days: 6 }],
    });
  });

  it("по индексу находит город через Геокодер", async () => {
    vi.stubEnv("YANDEX_GEOCODER_API_KEY", "test-key");
    const response = await get("q=644123");
    expect(await response.json()).toMatchObject({
      found: true,
      days: 4,
      region: "Омская область",
      city: "Омск",
    });
  });

  it("без ключа Геокодера индекс не ищется - found false", async () => {
    vi.stubEnv("YANDEX_GEOCODER_API_KEY", "");
    expect(await (await get("q=644123")).json()).toEqual({ found: false });
  });

  it("неизвестный город - found false", async () => {
    expect(await (await get(`q=${encodeURIComponent("Урюпинск")}`)).json()).toEqual({
      found: false,
    });
  });

  it("без q или слишком короткий q - 400", async () => {
    expect((await get("q=")).status).toBe(400);
    expect((await get("q=%D0%9E")).status).toBe(400);
  });
});

describe("lookupDeliveryTerm / lookupDeliveryInfo", () => {
  it("неизвестный carrier игнорируется — возвращаются все ТК", async () => {
    expect(await lookupDeliveryTerm({ q: "Омск", carrier: "cdek" })).toMatchObject({
      found: true,
      days: 4,
      terms: [
        { carrier: "post", days: 4 },
        { carrier: "yandex", days: 6 },
      ],
    });
  });

  it("deliveryInfo форматируется в дни для выбранной ТК", async () => {
    expect(await lookupDeliveryInfo({ carrier: "post", city: "Омск" })).toBe("4 дня");
    expect(await lookupDeliveryInfo({ carrier: "yandex", city: "Омск" })).toBe("6 дней");
    expect(await lookupDeliveryInfo({ carrier: "post", city: "Урюпинск" })).toBe("");
    expect(await lookupDeliveryInfo({ carrier: "", city: "Омск" })).toBe("");
  });
});
