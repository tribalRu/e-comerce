import { beforeEach, describe, expect, it, vi } from "vitest";
import { signedRequest } from "./helpers/signed-request";

/**
 * POST /api/toybytoy — текст статьи toybytoy по ссылке.
 *
 * Сеть не используется: разбор статьи подменён заглушкой. Проверяется
 * контракт маршрута: подпись запроса, тело и ответ { title, description }.
 */

const fetchArticle = vi.hoisted(() => vi.fn());

vi.mock("../../src/lib/scrapers/toybytoy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/scrapers/toybytoy")>();
  return { ...actual, fetchToybytoyArticle: fetchArticle };
});

import { InvalidScrapedDataError } from "../../src/lib/scrapers/base";

const { POST } = await import("../../src/app/api/toybytoy/route");

const ARTICLE_URL = "https://www.toybytoy.com/doll/Barbie-Atelier-2";

beforeEach(() => {
  fetchArticle.mockReset();
  fetchArticle.mockResolvedValue({
    title: "Barbie Atelier #2",
    description: "Кукла в розовом пальто.",
  });
});

describe("POST /api/toybytoy", () => {
  it("возвращает заголовок и текст статьи", async () => {
    const response = await POST(
      signedRequest("POST", "/api/toybytoy", { url: ARTICLE_URL }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      title: "Barbie Atelier #2",
      description: "Кукла в розовом пальто.",
    });
    expect(fetchArticle).toHaveBeenCalledWith(ARTICLE_URL);
  });

  it("без подписи — 401", async () => {
    const response = await POST(
      new Request("http://localhost/api/toybytoy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: ARTICLE_URL }),
      }),
    );

    expect(response.status).toBe(401);
    expect(fetchArticle).not.toHaveBeenCalled();
  });

  it("некорректное тело — 400", async () => {
    const response = await POST(
      signedRequest("POST", "/api/toybytoy", { url: 42 }),
    );

    expect(response.status).toBe(400);
    expect(fetchArticle).not.toHaveBeenCalled();
  });

  it("статья не найдена — 400 с понятным сообщением", async () => {
    fetchArticle.mockRejectedValue(
      new InvalidScrapedDataError("Статья toybytoy не найдена"),
    );

    const response = await POST(
      signedRequest("POST", "/api/toybytoy", { url: ARTICLE_URL }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { message: "Статья toybytoy не найдена" },
    });
  });
});
