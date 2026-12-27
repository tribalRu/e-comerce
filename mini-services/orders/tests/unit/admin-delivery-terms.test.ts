import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { GET as GET_INTERNAL } from "@/app/api/internal/delivery-terms/route";
import { GET, POST } from "@/app/api/admin/delivery-terms/route";
import { DELETE, PATCH } from "@/app/api/admin/delivery-terms/[id]/route";
import { POST as CREATE_ORDER } from "@/app/api/internal/orders/route";
import { PATCH as PATCH_ORDER } from "@/app/api/admin/orders/[id]/route";

const SECRET = process.env.INTERNAL_API_SECRET as string;
const ORIGIN = "http://127.0.0.1:3002";
const COOKIE_HEADERS = { cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}` };
const MUTATION_HEADERS = {
  origin: ORIGIN,
  host: "127.0.0.1:3002",
  "content-type": "application/json",
  ...COOKIE_HEADERS,
};

function signed(url: string, method = "GET", body = ""): NextRequest {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const { pathname, search } = new URL(url);
  const hash = createHash("sha256").update(body).digest("hex");
  const signature = createHmac("sha256", SECRET)
    .update(`${timestamp}.${method}.${pathname}${search}.${hash}`)
    .digest("hex");
  return new NextRequest(url, {
    method,
    headers: {
      "x-internal-timestamp": timestamp,
      "x-internal-signature": signature,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body || undefined,
  });
}

function mutation(path: string, method: "POST" | "PATCH", body: unknown) {
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers: MUTATION_HEADERS,
    body: JSON.stringify(body),
  });
}

let sequence = 0;
async function createOrder(overrides: Record<string, unknown> = {}) {
  sequence += 1;
  return db.order.create({
    data: {
      number: `КМ-9${String(sequence).padStart(5, "0")}`,
      cartId: "terms-test",
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      total: 100,
      ...overrides,
    },
  });
}

beforeEach(async () => {
  await db.deliveryTerm.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("справочник сроков доставки (админка + внутренний lookup)", () => {
  it("без cookie → 401; CRUD и ручная правка", async () => {
    expect((await GET(new NextRequest(`${ORIGIN}/api/admin/delivery-terms`))).status).toBe(401);

    const created = await POST(
      mutation("/api/admin/delivery-terms", "POST", {
        carrier: "yandex",
        region: "Омская область",
        city: "Омск",
        days: 4,
      }),
    );
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as {
      terms: { id: string; days: number; source: string }[];
    };
    expect(createdBody.terms).toHaveLength(1);
    expect(createdBody.terms[0]).toMatchObject({ days: 4, source: "manual" });
    const id = createdBody.terms[0].id;

    // Повторное добавление города в той же ТК и регионе отклоняется
    const duplicate = await POST(
      mutation("/api/admin/delivery-terms", "POST", {
        carrier: "yandex",
        region: "Омская обл.",
        city: "г. Омск",
        days: 5,
      }),
    );
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as { error: string }).error).toContain("уже есть");
    expect(await db.deliveryTerm.count()).toBe(1);
    expect((await db.deliveryTerm.findUnique({ where: { id } }))?.days).toBe(4);

    const edited = await PATCH(
      mutation(`/api/admin/delivery-terms/${id}`, "PATCH", { days: 6 }),
      { params: Promise.resolve({ id }) },
    );
    expect(edited.status).toBe(200);
    expect(await db.deliveryTerm.findUnique({ where: { id } })).toMatchObject({
      days: 6,
      source: "manual",
    });

    // Конфликт при переименовании в существующую строку
    await POST(
      mutation("/api/admin/delivery-terms", "POST", {
        carrier: "yandex",
        region: "Омская область",
        city: "Тара",
        days: 9,
      }),
    );
    const conflict = await PATCH(
      mutation(`/api/admin/delivery-terms/${id}`, "PATCH", { city: "Тара" }),
      { params: Promise.resolve({ id }) },
    );
    expect(conflict.status).toBe(409);

    const invalid = await POST(
      mutation("/api/admin/delivery-terms", "POST", {
        carrier: "cdek",
        region: "Омская область",
        city: "Омск",
        days: 4,
      }),
    );
    expect(invalid.status).toBe(400);

    const removed = await DELETE(
      new NextRequest(`${ORIGIN}/api/admin/delivery-terms/${id}`, {
        method: "DELETE",
        headers: MUTATION_HEADERS,
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(removed.status).toBe(200);
    expect(await db.deliveryTerm.count()).toBe(1);

    // Тот же город для другой ТК допустим
    const otherCarrier = await POST(
      mutation("/api/admin/delivery-terms", "POST", {
        carrier: "post",
        region: "Омская область",
        city: "Омск",
        days: 6,
      }),
    );
    expect(otherCarrier.status).toBe(200);
    expect(await db.deliveryTerm.count()).toBe(2);
  });

  it("подсказки области и города из справочника и адресов доставленных заказов", async () => {
    await db.deliveryTerm.create({
      data: { carrier: "post", region: "Омская область", city: "Омск", days: 6 },
    });
    await createOrder({
      delivery: "courier",
      addressRegion: "Новосибирская область",
      addressCity: "Новосибирск",
    });
    await createOrder({
      delivery: "pickup",
      addressRegion: "Москва",
      addressCity: "Москва",
    });

    const res = await GET(
      new NextRequest(`${ORIGIN}/api/admin/delivery-terms`, { headers: COOKIE_HEADERS }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { regions: string[]; cities: string[] };
    expect(body.regions).toEqual(["Новосибирская область", "Омская область"]);
    expect(body.cities).toEqual(["Новосибирск", "Омск"]);
  });

  it("подсказки области и города: только админ, запрос через сайт", async () => {
    const { GET: SUGGEST } = await import("@/app/api/admin/delivery-terms/suggest/route");
    const url = (query: string) =>
      `${ORIGIN}/api/admin/delivery-terms/suggest?${query}`;

    expect(
      (await SUGGEST(new NextRequest(url("kind=city&query=%D0%9E%D0%BC")))).status,
    ).toBe(401);

    const adminGet = (path: string) => new NextRequest(path, { headers: COOKIE_HEADERS });
    expect((await SUGGEST(adminGet(url("kind=street&query=%D0%9E%D0%BC")))).status).toBe(400);
    expect(
      await (await SUGGEST(adminGet(url("kind=city&query=%D0%9E")))).json(),
    ).toEqual({ suggestions: [] });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({ query: "Ом", kind: "city" });
      return new Response(JSON.stringify({ suggestions: ["Омск"] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await SUGGEST(adminGet(url("kind=city&query=%D0%9E%D0%BC")));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestions: ["Омск"] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("область по городу: только админ, запрос в геокодер сайта", async () => {
    const { GET: LOOKUP } = await import("@/app/api/admin/delivery-terms/lookup/route");
    const url = (city: string) =>
      `${ORIGIN}/api/admin/delivery-terms/lookup?city=${encodeURIComponent(city)}`;

    expect((await LOOKUP(new NextRequest(url("Омск")))).status).toBe(401);

    const adminGet = (path: string) => new NextRequest(path, { headers: COOKIE_HEADERS });
    expect(await (await LOOKUP(adminGet(url("О")))).json()).toEqual({
      found: false,
      region: "",
      regionOptions: [],
    });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({ query: "Омск", cityHint: "Омск" });
      return new Response(
        JSON.stringify({
          found: true,
          lat: 54.99,
          lon: 73.37,
          city: "Омск",
          region: "",
          regionOptions: ["Омская область"],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await LOOKUP(adminGet(url("Омск")));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      found: true,
      region: "",
      regionOptions: ["Омская область"],
    });
  });

  it("внутренний lookup: подпись обязательна, фильтр по городу и ТК", async () => {
    await db.deliveryTerm.createMany({
      data: [
        { carrier: "yandex", region: "Омская область", city: "Омск", days: 4 },
        { carrier: "post", region: "Омская область", city: "Омск", days: 6 },
      ],
    });

    const url = `${ORIGIN}/api/internal/delivery-terms?city=${encodeURIComponent("г. Омск")}`;
    expect((await GET_INTERNAL(new NextRequest(url))).status).toBe(401);

    const all = await GET_INTERNAL(signed(url));
    expect(all.status).toBe(200);
    const allBody = (await all.json()) as { terms: { carrier: string; days: number }[] };
    expect(allBody.terms.map((row) => [row.carrier, row.days])).toEqual([
      ["post", 6],
      ["yandex", 4],
    ]);

    const yandex = await GET_INTERNAL(
      signed(`${url}&carrier=yandex`),
    );
    const yandexBody = (await yandex.json()) as { terms: { carrier: string; days: number }[] };
    expect(yandexBody.terms).toMatchObject([{ carrier: "yandex", days: 4 }]);

    expect((await GET_INTERNAL(signed(`${ORIGIN}/api/internal/delivery-terms`))).status).toBe(400);
  });

  it("внутренний POST/PATCH заказа сохраняют снимок deliveryInfo", async () => {
    const body = JSON.stringify({
      idempotencyKey: `terms-order-${Date.now()}`,
      userId: "user-1",
      cartId: "cart-1",
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      delivery: "courier",
      payment: "card",
      deliveryInfo: "4 дня",
      carrier: "yandex",
      total: 100,
      items: [
        { productId: 1, name: "Кукла", price: 100, image: "", quantity: 1, withShipper: false, shipperFee: 0 },
      ],
    });
    const created = await CREATE_ORDER(
      signed(`${ORIGIN}/api/internal/orders`, "POST", body),
    );
    expect(created.status).toBe(201);
    const order = await db.order.findFirst();
    expect(order?.deliveryInfo).toBe("4 дня");

    const patchBody = JSON.stringify({ userId: "user-1", deliveryInfo: "6 дней" });
    const patched = await import("@/app/api/internal/orders/[id]/route").then((module) =>
      module.PATCH(
        signed(`${ORIGIN}/api/internal/orders/${order?.id}`, "PATCH", patchBody),
        { params: Promise.resolve({ id: order?.id ?? "" }) },
      ),
    );
    expect(patched.status).toBe(200);
    expect((await db.order.findUnique({ where: { id: order?.id } }))?.deliveryInfo).toBe("6 дней");
  });

  it("PATCH заказа: delivered ставит deliveredAt и уточняет срок, выход из статуса сбрасывает дату", async () => {
    const order = await createOrder({
      carrier: "yandex",
      delivery: "courier",
      addressRegion: "Омская область",
      addressCity: "Омск",
      createdAt: new Date("2026-12-01T10:00:00"),
    });
    const patch = (body: unknown) =>
      PATCH_ORDER(mutation(`/api/admin/orders/${order.id}`, "PATCH", body), {
        params: Promise.resolve({ id: order.id }),
      });

    const delivered = await patch({ status: "delivered" });
    expect(delivered.status).toBe(200);
    const first = await db.order.findUnique({ where: { id: order.id } });
    expect(first?.deliveredAt).toBeInstanceOf(Date);
    const term = await db.deliveryTerm.findFirst();
    expect(term).toMatchObject({
      carrier: "yandex",
      city: "Омск",
      source: "auto",
      samples: 1,
    });

    // Повторный PATCH в delivered не перезаписывает дату
    const deliveredAt = first?.deliveredAt?.toISOString();
    await patch({ status: "delivered" });
    expect((await db.order.findUnique({ where: { id: order.id } }))?.deliveredAt?.toISOString()).toBe(
      deliveredAt,
    );

    const cancelled = await patch({ status: "cancelled" });
    expect(cancelled.status).toBe(200);
    expect((await db.order.findUnique({ where: { id: order.id } }))?.deliveredAt).toBeNull();
  });

  it("PATCH заказа: дату получения можно поправить вручную у доставленного заказа", async () => {
    // Заказ создан 4 дня назад, доставлен сейчас → auto-строка с 4 днями
    const createdAt = new Date(Date.now() - 4 * 86_400_000);
    const order = await createOrder({
      carrier: "yandex",
      delivery: "courier",
      addressRegion: "Омская область",
      addressCity: "Омск",
      createdAt,
    });
    const patch = (body: unknown) =>
      PATCH_ORDER(mutation(`/api/admin/orders/${order.id}`, "PATCH", body), {
        params: Promise.resolve({ id: order.id }),
      });
    expect((await patch({ status: "delivered" })).status).toBe(200);
    expect((await db.deliveryTerm.findFirst())?.days).toBe(4);

    // Правка даты: значение из input[type=date] (YYYY-MM-DD), 2 дня назад
    const corrected = new Date(Date.now() - 2 * 86_400_000);
    const pad = (value: number) => String(value).padStart(2, "0");
    const dateOnly = `${corrected.getFullYear()}-${pad(corrected.getMonth() + 1)}-${pad(
      corrected.getDate(),
    )}`;
    const edited = await patch({ deliveredAt: dateOnly, notifyTelegram: false });
    expect(edited.status).toBe(200);
    const updated = await db.order.findUnique({ where: { id: order.id } });
    expect(new Date(updated?.deliveredAt as unknown as string).getDate()).toBe(corrected.getDate());

    // Справочник уточняется по исправленной дате: (4*1 + 2) / 2 = 3
    const term = await db.deliveryTerm.findFirst();
    expect(term).toMatchObject({ days: 3, samples: 2, source: "auto" });

    // Некорректные значения отклоняются
    expect(
      (await patch({ deliveredAt: "не дата" })).status,
    ).toBe(400);
    expect(
      (await patch({ deliveredAt: "2020-01-01" })).status,
    ).toBe(400);
    expect(
      (await patch({ deliveredAt: "2099-01-01" })).status,
    ).toBe(400);

    // Недоставленному заказу дату задать нельзя
    await patch({ status: "shipped" });
    expect(
      (await patch({ deliveredAt: dateOnly })).status,
    ).toBe(400);
  });
});
