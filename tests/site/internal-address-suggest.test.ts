// Внутренние подсказки области/города (orders → сайт): подпись, типы и мягкие ошибки.

import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { signInternal } from "./helpers/sign-internal";
import { POST } from "@/app/api/internal/address-suggest/route";

const PATH = "/api/internal/address-suggest";

function request(body: unknown, signed = true): NextRequest {
  return new NextRequest(new URL(PATH, "http://127.0.0.1:3000"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(signed ? signInternal("POST", PATH, body) : {}),
    },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/internal/address-suggest", () => {
  it("без подписи → 401", async () => {
    const response = await POST(request({ query: "Омск", kind: "city" }, false));
    expect(response.status).toBe(401);
  });

  it("неверный kind → 400", async () => {
    const response = await POST(request({ query: "Омск", kind: "street" }));
    expect(response.status).toBe(400);
  });

  it("короткий запрос → пустой список без вызова саджеста", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(request({ query: "О", kind: "city" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestions: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("город: types=locality и названия из title", async () => {
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", "test-key");
    const fetchMock = vi.fn(async (_input?: unknown) => {
      return new Response(
        JSON.stringify({
          results: [
            { title: { text: "Омск" }, address: { formatted_address: "Омск, Россия" } },
            { title: { text: "Омск" } },
            { title: { text: "Омская область" } },
          ],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request({ query: "Омс", kind: "city" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ suggestions: ["Омск", "Омская область"] });
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.searchParams.get("types")).toBe("locality");
  });

  it("область: types=province, федеральные округа отбрасываются", async () => {
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              results: [
                { title: { text: "Сибирский федеральный округ" } },
                { title: { text: "Омская область" } },
              ],
            }),
            { status: 200 },
          ),
      ),
    );

    const response = await POST(request({ query: "Омск", kind: "region" }));
    expect(await response.json()).toEqual({ suggestions: ["Омская область"] });
  });

  it("ключ не настроен → пустой список без внешних запросов", async () => {
    vi.stubEnv("YANDEX_SUGGEST_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(request({ query: "Омск", kind: "city" }));
    expect(await response.json()).toEqual({ suggestions: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
