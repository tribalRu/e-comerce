import { beforeEach, describe, expect, it, vi } from "vitest";
import { signedRequest } from "./helpers/signed-request";

/**
 * POST /api/sources/collect — сбор одного источника по ссылке.
 *
 * Сеть не используется: сбор подменён заглушкой. Проверяется контракт
 * маршрута: подпись запроса, тело и ответ { source }.
 */

const collectSource = vi.hoisted(() => vi.fn());

vi.mock("../../src/lib/sources/collect", () => ({ collectSource }));

const { POST } = await import("../../src/app/api/sources/collect/route");

const SOURCE_URL = "https://www.toybytoy.com/doll/Barbie-Atelier-2";

beforeEach(() => {
  collectSource.mockReset();
  collectSource.mockResolvedValue({
    source: "toybytoy",
    url: SOURCE_URL,
    status: "ok",
    name: "T",
    description: "D",
    photos: [],
  });
});

describe("POST /api/sources/collect", () => {
  it("возвращает собранный источник", async () => {
    const response = await POST(
      signedRequest("POST", "/api/sources/collect", {
        url: SOURCE_URL,
        productId: 7,
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      source: {
        source: "toybytoy",
        url: SOURCE_URL,
        status: "ok",
        name: "T",
        description: "D",
        photos: [],
      },
    });
    expect(collectSource).toHaveBeenCalledWith(SOURCE_URL, 7);
  });

  it("без подписи — 401", async () => {
    const response = await POST(
      new Request("http://localhost/api/sources/collect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: SOURCE_URL, productId: 7 }),
      }),
    );

    expect(response.status).toBe(401);
    expect(collectSource).not.toHaveBeenCalled();
  });

  it.each([
    [{ url: 42, productId: 7 }],
    [{ url: SOURCE_URL }],
    [{ url: SOURCE_URL, productId: 0 }],
  ])("некорректное тело %j — 400", async (body) => {
    const response = await POST(
      signedRequest("POST", "/api/sources/collect", body),
    );

    expect(response.status).toBe(400);
    expect(collectSource).not.toHaveBeenCalled();
  });

  it("ошибка не ImporterError → 500 с обобщённым сообщением", async () => {
    collectSource.mockRejectedValue(new Error("boom"));

    const response = await POST(
      signedRequest("POST", "/api/sources/collect", {
        url: SOURCE_URL,
        productId: 7,
      }),
    );

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Внутренняя ошибка сервера" },
    });
    expect(JSON.stringify(body)).not.toContain("boom");
  });
});
