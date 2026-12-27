// GET /api/account/address-suggest: сессия и Origin, прокси к Геосаджесту.

import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { GET } from "@/app/api/account/address-suggest/route";

const ORIGIN = "http://localhost:3000";
const createdEmails: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function sessionCookie(): Promise<string> {
  const email = `suggest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  createdEmails.push(email);
  await auth.api.signUpEmail({
    body: { email, password: "Suggest-Doll-2026", name: "Саджест" },
  });
  await db.user.update({ where: { email }, data: { emailVerified: true } });
  const result = await auth.api.signInEmail({
    body: { email, password: "Suggest-Doll-2026" },
    returnHeaders: true,
  });
  const cookie = result.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(cookie).toContain("session_token");
  return cookie;
}

function request(query: string, cookie = "", sameOrigin = true, kind?: string) {
  const kindParam = kind ? `&kind=${encodeURIComponent(kind)}` : "";
  return new NextRequest(
    `${ORIGIN}/api/account/address-suggest?query=${encodeURIComponent(query)}${kindParam}`,
    {
      headers: {
        ...(cookie ? { cookie } : {}),
        origin: sameOrigin ? ORIGIN : "http://evil.example",
        host: "localhost:3000",
      },
    },
  );
}

const yandexSuggestResponse = () => ({
  results: [
    {
      title: { text: "Москва" },
      address: { formatted_address: "Москва, Россия" },
    },
    {
      title: { text: "Тверская" },
      address: { formatted_address: "Москва, Тверская улица" },
    },
    { title: { text: "Московская область" } }, // без formatted_address: фолбэк на title
  ],
});

describe("GET /api/account/address-suggest", () => {
  it("без сессии → 401", async () => {
    const response = await GET(request("Москва"));
    expect(response.status).toBe(401);
  });

  it("чужой Origin не блокирует GET без побочных эффектов", async () => {
    const cookie = await sessionCookie();
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", ""); // локальный .env может задавать ключ
    vi.stubGlobal("fetch", vi.fn());
    const response = await GET(request("Москва", cookie, false));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestions: [] });
  });

  it("короткий запрос → пустой список без вызова саджеста", async () => {
    const cookie = await sessionCookie();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(request("М", cookie));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestions: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("возвращает строки адресов из ответа саджеста", async () => {
    const cookie = await sessionCookie();
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(yandexSuggestResponse()), { status: 200 })),
    );

    const response = await GET(request("Моск", cookie));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      suggestions: ["Москва, Россия", "Москва, Тверская улица", "Московская область"],
    });
  });

  it("город: types=locality и только населённые пункты без республик", async () => {
    const cookie = await sessionCookie();
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", "test-key");
    const fetchMock = vi.fn(async (_input?: unknown) =>
      new Response(
        JSON.stringify({
          results: [
            {
              title: { text: "Республика Татарстан (Татарстан)" },
              tags: ["province"],
              address: {
                formatted_address: "Республика Татарстан (Татарстан)",
                component: [
                  { name: "Россия", kind: ["COUNTRY"] },
                  { name: "Республика Татарстан (Татарстан)", kind: ["PROVINCE"] },
                ],
              },
            },
            {
              title: { text: "Казань" },
              tags: ["locality"],
              address: {
                formatted_address: "Республика Татарстан (Татарстан), Казань",
                component: [
                  { name: "Россия", kind: ["COUNTRY"] },
                  { name: "Республика Татарстан (Татарстан)", kind: ["PROVINCE"] },
                  { name: "Казань", kind: ["LOCALITY"] },
                ],
              },
            },
            { title: { text: "поселок Казань" }, tags: ["locality"] },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(request("Каз", cookie, true, "city"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      suggestions: ["Казань", "поселок Казань"],
    });
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.searchParams.get("types")).toBe("locality");
  });

  it("улица: регион без улицы/города в подсказки не попадает", async () => {
    const cookie = await sessionCookie();
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            results: [
              {
                title: { text: "Республика Татарстан (Татарстан)" },
                tags: ["province"],
                address: { formatted_address: "Республика Татарстан (Татарстан)" },
              },
              {
                title: { text: "улица Баумана" },
                tags: ["street"],
                address: {
                  formatted_address: "Республика Татарстан (Татарстан), Казань, улица Баумана",
                },
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const response = await GET(request("Баумана", cookie, true, "street"));
    expect(await response.json()).toEqual({
      suggestions: ["Республика Татарстан (Татарстан), Казань, улица Баумана"],
    });
  });

  it("ключ не настроен → пустой список без внешних запросов", async () => {
    const cookie = await sessionCookie();
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", ""); // в локальном .env ключ может быть задан
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(request("Москва", cookie));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestions: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ошибка саджеста → пустой список, 200", async () => {
    const cookie = await sessionCookie();
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("error", { status: 500 })));

    const response = await GET(request("Москва", cookie));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestions: [] });
  });
});

afterAll(async () => {
  await db.user.deleteMany({ where: { email: { in: createdEmails } } });
});
