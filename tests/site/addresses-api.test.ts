// Адреса в аккаунте: владение записью, обязательные поля по перевозчику,
// правка и назначение основного.

import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  DELETE,
  GET,
  PATCH,
  POST,
} from "@/app/api/account/addresses/route";

const ORIGIN = "http://localhost:3000";
const createdEmails: string[] = [];

async function sessionCookie(): Promise<string> {
  const email = `addresses-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  createdEmails.push(email);
  await auth.api.signUpEmail({
    body: { email, password: "Address-Doll-2026", name: "Адреса" },
  });
  // requireEmailVerification: в тестах подтверждаем почту напрямую в БД
  await db.user.update({ where: { email }, data: { emailVerified: true } });
  const result = await auth.api.signInEmail({
    body: { email, password: "Address-Doll-2026" },
    returnHeaders: true,
  });
  const cookie = result.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(cookie).toContain("session_token");
  return cookie;
}

function jsonRequest(path: string, method: string, cookie: string, body?: unknown) {
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers: {
      cookie,
      origin: ORIGIN,
      host: "localhost:3000",
      "content-type": "application/json",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

interface AddressBody {
  address: {
    id: number;
    label: string;
    text: string;
    recipient: string;
    phone: string;
    postalCode: string;
    isDefault: boolean;
  };
}

afterAll(async () => {
  await db.user.deleteMany({ where: { email: { in: createdEmails } } });
});

describe("/api/account/addresses", () => {
  it("без сессии → 401", async () => {
    const response = await GET(new NextRequest(`${ORIGIN}/api/account/addresses`));
    expect(response.status).toBe(401);
  });

  it("добавление, правка, назначение основным и удаление", async () => {
    const cookie = await sessionCookie();

    const created = await POST(
      jsonRequest("/api/account/addresses", "POST", cookie, {
        label: "Дом",
        text: "Москва, ул. Тверская, 1",
        method: "pickup",
        phone: "+7 (999) 123-45-67",
      }),
    );
    expect(created.status).toBe(201);
    const { address } = (await created.json()) as AddressBody;

    const edited = await PATCH(
      jsonRequest("/api/account/addresses", "PATCH", cookie, {
        id: address.id,
        label: "Работа",
        text: "Москва, ул. Арбат, 10",
        method: "pickup",
      }),
    );
    expect(edited.status).toBe(200);
    const editedBody = (await edited.json()) as AddressBody;
    expect(editedBody.address).toMatchObject({
      id: address.id,
      label: "Работа",
      text: "Москва, ул. Арбат, 10",
    });

    // Только id - сделать основным (ряд «Сделать основным»)
    expect(
      (await PATCH(jsonRequest("/api/account/addresses", "PATCH", cookie, { id: address.id })))
        .status,
    ).toBe(200);
    const list = (await (
      await GET(jsonRequest("/api/account/addresses", "GET", cookie))
    ).json()) as { addresses: AddressBody["address"][] };
    expect(list.addresses).toEqual([
      expect.objectContaining({ id: address.id, isDefault: true }),
    ]);

    const removed = await DELETE(
      jsonRequest("/api/account/addresses", "DELETE", cookie, { id: address.id }),
    );
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as { deleted: number }).deleted).toBe(1);
  });

  it("Самовывоз без телефона → 400, с телефоном → 201", async () => {
    const cookie = await sessionCookie();
    const payload = {
      text: "Москва, Станция метро Фили",
      method: "pickup",
    };
    expect(
      (await POST(jsonRequest("/api/account/addresses", "POST", cookie, payload))).status,
    ).toBe(400);

    const created = await POST(
      jsonRequest("/api/account/addresses", "POST", cookie, {
        ...payload,
        phone: "+7 (999) 123-45-67",
      }),
    );
    expect(created.status).toBe(201);
    const { address } = (await created.json()) as AddressBody;
    expect(address.phone).toBe("+7 (999) 123-45-67");
  });

  it("Почта без ФИО и индекса → 400", async () => {
    const cookie = await sessionCookie();
    const response = await POST(
      jsonRequest("/api/account/addresses", "POST", cookie, {
        text: "Санкт-Петербург, Невский пр., 5",
        method: "carrier",
        carrier: "post",
      }),
    );
    expect(response.status).toBe(400);
  });

  it("Яндекс без телефона → 400, с телефоном → 201", async () => {
    const cookie = await sessionCookie();
    const payload = {
      text: "Москва, ПВЗ на Ленина, 1",
      method: "carrier",
      carrier: "yandex",
    };
    expect(
      (await POST(jsonRequest("/api/account/addresses", "POST", cookie, payload))).status,
    ).toBe(400);

    const created = await POST(
      jsonRequest("/api/account/addresses", "POST", cookie, {
        ...payload,
        phone: "+7 (999) 123-45-67",
      }),
    );
    expect(created.status).toBe(201);
    const { address } = (await created.json()) as AddressBody;
    expect(address.phone).toBe("+7 (999) 123-45-67");
  });

  it("ФИО с цифрами или символами → 400", async () => {
    const cookie = await sessionCookie();
    const response = await POST(
      jsonRequest("/api/account/addresses", "POST", cookie, {
        text: "Москва, ул. Мира, 1",
        method: "carrier",
        carrier: "post",
        recipient: "Иванов123",
        postalCode: "101000",
      }),
    );
    expect(response.status).toBe(400);
  });

  it("Почта России с неполным телефоном → 400, без телефона и с полным → 201", async () => {
    const cookie = await sessionCookie();
    const payload = {
      text: "Москва, ул. Мира, 1",
      method: "carrier",
      carrier: "post",
      recipient: "Иванов Иван",
      postalCode: "101000",
    };
    const incomplete = await POST(
      jsonRequest("/api/account/addresses", "POST", cookie, {
        ...payload,
        phone: "+7 (999) 123-45",
      }),
    );
    expect(incomplete.status).toBe(400);
    expect((await incomplete.json()) as { error: string }).toMatchObject({
      error: expect.stringContaining("10 цифр"),
    });

    expect(
      (await POST(jsonRequest("/api/account/addresses", "POST", cookie, payload))).status,
    ).toBe(201);
    expect(
      (
        await POST(
          jsonRequest("/api/account/addresses", "POST", cookie, {
            ...payload,
            phone: "8 (999) 123-45-67",
          }),
        )
      ).status,
    ).toBe(201);
  });

  it("чужой адрес нельзя изменить", async () => {
    const owner = await sessionCookie();
    const stranger = await sessionCookie();
    const created = await POST(
      jsonRequest("/api/account/addresses", "POST", owner, {
        text: "Москва, ул. Мира, 1",
        method: "pickup",
        phone: "+7 (999) 123-45-67",
      }),
    );
    const { address } = (await created.json()) as AddressBody;

    const patch = await PATCH(
      jsonRequest("/api/account/addresses", "PATCH", stranger, {
        id: address.id,
        label: "Чужой",
      }),
    );
    expect(patch.status).toBe(404);

    const removed = await DELETE(
      jsonRequest("/api/account/addresses", "DELETE", stranger, { id: address.id }),
    );
    expect(((await removed.json()) as { deleted: number }).deleted).toBe(0);
  });

  it("мутация с чужим Origin → 403", async () => {
    const cookie = await sessionCookie();
    const request = new NextRequest(`${ORIGIN}/api/account/addresses`, {
      method: "POST",
      headers: {
        cookie,
        origin: "http://evil.example",
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ text: "Москва, ул. Мира, 1", method: "pickup" }),
    });
    expect((await POST(request)).status).toBe(403);
  });
});
