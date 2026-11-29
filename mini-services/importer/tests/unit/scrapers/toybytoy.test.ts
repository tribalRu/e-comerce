import { describe, expect, it, vi } from "vitest";
import {
  fetchToybytoyArticle,
  isToybytoyArticleUrl,
  parseToybytoyPage,
} from "../../../src/lib/scrapers/toybytoy";
import { InvalidScrapedDataError, ScraperError } from "../../../src/lib/scrapers/base";
import {
  loadToybytoyFixture,
  TOYBYTOY_BARBIE_FIXTURE,
} from "../../helpers/fixtures";

/**
 * Разбор статьи toybytoy.com — литературное русское описание куклы.
 *
 * Проверяется на реальном фрагменте страницы: в текст попадает только тело
 * статьи — без фотографий, цены, комментариев и блока «читайте также».
 */

const ARTICLE_URL =
  "https://www.toybytoy.com/doll/High-Fashion-collector-Barbie-Atelier-1";

function articleFixture(): string {
  return loadToybytoyFixture(TOYBYTOY_BARBIE_FIXTURE);
}

describe("parseToybytoyPage", () => {
  it("берёт заголовок и текст статьи", () => {
    const article = parseToybytoyPage(articleFixture());

    expect(article.title).toBe("High Fashion, коллекционная кукла Barbie Atelier #1");
    expect(article.description).toContain(
      "Компания Mattel выходит на рынок коллекционных кукол высокой моды",
    );
    expect(article.description).toContain("Ростом 14,5 дюймов");
    expect(article.description).toContain("Doll Designer: Suim Noh");
    // Строки списка разделены <br> — после него должен быть пробел.
    expect(article.description).toContain("Suim Noh Packaging Designer");
  });

  it("не тащит в описание картинки, цену, комментарии и «читайте также»", () => {
    const article = parseToybytoyPage(articleFixture());

    expect(article.description).not.toContain("/file/");
    expect(article.description).not.toContain("Цена:");
    expect(article.description).not.toContain("Красотка !");
    expect(article.description).not.toContain("Читайте также");
  });

  it("выбрасывает цену из статьи: отдельным абзацем и в конце абзаца", () => {
    const html =
      "<main><h1>Заголовок</h1>" +
      "<p>Цена: 300$.</p>" +
      "<p>Дата выхода: 23 ноября 2026 года на Mattel Creations Цена: 300$</p>" +
      "<p>Обычный абзац</p>" +
      "</main>";

    const article = parseToybytoyPage(html);

    expect(article.description).not.toContain("Цена");
    expect(article.description).toContain("Дата выхода: 23 ноября 2026 года на Mattel Creations");
    expect(article.description).toContain("Обычный абзац");
  });

  it("выбрасывает абзац, начинающийся с «Цена:», целиком", () => {
    const html =
      "<main><h1>Заголовок</h1>" +
      "<p>Цена: 300$. Текст после цены</p>" +
      "<p>Обычный абзац</p>" +
      "</main>";

    const article = parseToybytoyPage(html);

    expect(article.description).not.toContain("Цена");
    expect(article.description).not.toContain("Текст после цены");
    expect(article.description).toContain("Обычный абзац");
  });

  it("обрывает статью по первому служебному блоку", () => {
    const html =
      "<main><h1>Заголовок</h1>" +
      "<p>Текст статьи</p>" +
      '<div class="article-comments__container"><p>Комментарий</p></div>' +
      "<p>Текст после комментариев</p>" +
      "</main>";

    const article = parseToybytoyPage(html);

    expect(article.description).toContain("Текст статьи");
    expect(article.description).not.toContain("Комментарий");
    expect(article.description).not.toContain("Текст после комментариев");
  });

  it("маркер внутри обёртки: текст до маркера остаётся", () => {
    const html =
      '<main><div class="article">' +
      "<h1>Заголовок</h1>" +
      "<p>Текст статьи</p>" +
      '<div class="article-comments__container"><p>Комментарий</p></div>' +
      "</div></main>";

    const article = parseToybytoyPage(html);

    expect(article.title).toBe("Заголовок");
    expect(article.description).toContain("Текст статьи");
    expect(article.description).not.toContain("Комментарий");
  });

  it("не тащит подпись к картинке", () => {
    const html =
      "<main><h1>Заголовок</h1>" +
      '<p class="center"><span class="image-block__container">' +
      '<picture><img src="/file/0053/x.jpg"></picture>' +
      '<span class="image-block__text">Вторая кукла: <a href="/doll/x">статья</a></span>' +
      "</span></p>" +
      "<p>Обычный абзац</p>" +
      "</main>";

    const article = parseToybytoyPage(html);

    expect(article.description).not.toContain("Вторая кукла:");
    expect(article.description).toContain("Обычный абзац");
  });

  it("берёт подзаголовки <h2> в текст", () => {
    const html = "<main><h1>Заголовок</h1><h2>Подзаголовок</h2><p>Абзац</p></main>";

    const article = parseToybytoyPage(html);

    expect(article.description).toContain("Подзаголовок");
    expect(article.description).toContain("Абзац");
  });

  it("длинный текст режется по границе абзаца до 2000 символов", () => {
    const paragraphs = Array.from(
      { length: 40 },
      (_, index) => `<p>Абзац номер ${index} ${"текст ".repeat(40)}</p>`,
    ).join("");

    const article = parseToybytoyPage(`<main><h1>Заголовок</h1>${paragraphs}</main>`);

    expect(article.description.length).toBeLessThanOrEqual(2000);
    // Последний абзац целиком: обрыв по границе абзаца, а не по символам.
    expect(article.description.endsWith("текст")).toBe(true);
  });

  it("пустая страница — ошибка разбора", () => {
    expect(() => parseToybytoyPage("")).toThrow(InvalidScrapedDataError);
  });
});

describe("isToybytoyArticleUrl", () => {
  it("принимает ссылку на статью о кукле", () => {
    expect(isToybytoyArticleUrl("https://www.toybytoy.com/doll/Barbie-Atelier-2")).toBe(
      true,
    );
  });

  it("отклоняет чужой хост, http, не-/doll/ и пустой slug", () => {
    expect(isToybytoyArticleUrl("https://evil.example/doll/x")).toBe(false);
    expect(isToybytoyArticleUrl("http://www.toybytoy.com/doll/x")).toBe(false);
    expect(isToybytoyArticleUrl("https://www.toybytoy.com/babydoll/x")).toBe(false);
    expect(isToybytoyArticleUrl("https://www.toybytoy.com/doll/")).toBe(false);
    expect(isToybytoyArticleUrl("не ссылка")).toBe(false);
  });

  it("отклоняет нестандартный порт", () => {
    expect(isToybytoyArticleUrl("https://www.toybytoy.com:8443/doll/x")).toBe(false);
  });
});

describe("fetchToybytoyArticle", () => {
  it("отклоняет ссылку не на статью toybytoy", async () => {
    await expect(fetchToybytoyArticle("https://evil.example/doll/x")).rejects.toBeInstanceOf(
      InvalidScrapedDataError,
    );
  });

  it("загружает статью и разбирает её", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(articleFixture(), {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );
    try {
      const article = await fetchToybytoyArticle(ARTICLE_URL);

      expect(article.title).toContain("Barbie Atelier");
      expect(article.description).toContain("Ростом 14,5 дюймов");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("404 и 422 — статья не найдена", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("нет", { status: 422 }));
    try {
      await expect(fetchToybytoyArticle(ARTICLE_URL)).rejects.toThrow(/не найдена/);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("5xx — ошибка после одной повторной попытки", async () => {
    // Каждая попытка получает свой Response: тело первого уже прочитано.
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("boom", { status: 500 }));
    try {
      await expect(fetchToybytoyArticle(ARTICLE_URL)).rejects.toBeInstanceOf(ScraperError);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("сетевая ошибка — одна повторная попытка", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new TypeError("network down"));
    try {
      await expect(fetchToybytoyArticle(ARTICLE_URL)).rejects.toBeInstanceOf(ScraperError);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("редирект на чужой адрес — отказ, запрос за чужой адрес не уходит", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", { status: 302, headers: { location: "https://evil.example/doll/x" } }),
    );
    try {
      await expect(fetchToybytoyArticle(ARTICLE_URL)).rejects.toThrow(/перенаправ/i);
      // Чужой адрес не запрашивали: переход запрещён до запроса.
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(ARTICLE_URL);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("редирект внутри toybytoy — переходим и разбираем статью", async () => {
    const canonical = "https://www.toybytoy.com/doll/Barbie-Atelier-1";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("", { status: 301, headers: { location: canonical } }),
      )
      .mockResolvedValueOnce(
        new Response(articleFixture(), { status: 200, headers: { "content-type": "text/html" } }),
      );
    try {
      const article = await fetchToybytoyArticle(ARTICLE_URL);

      expect(article.description).toContain("Ростом 14,5 дюймов");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy.mock.calls[1]?.[0]).toBe(canonical);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
