import { describe, expect, it } from "vitest";
import { signedRequest } from "./helpers/signed-request";

/**
 * POST /api/translate — мягкая стадия перевода (этап 9).
 *
 * Проверяется контракт: если ни один провайдер перевода не настроен, эндпоинт
 * отвечает 200 с { translated: false, reason } — импорт и карточка товара не
 * ломаются. Раньше цепочка доходила до «ни один провайдер не сработал» и
 * отвечала 500, а прокси сайта превращал это в 502.
 *
 * SCRAPER_MODE=real выставляется ДО импорта модулей: в режиме stub перевод
 * пропускается до проверки провайдеров и контракт не проверяется.
 *
 * Цепочка провайдеров тоже задаётся ДО импорта: тест проверяет случай «ни один
 * провайдер не настроен», а локальный .env разработчика с настроенным
 * OpenRouter иначе увёл бы запрос в сеть (тестовый guard её блокирует).
 */
process.env.SCRAPER_MODE = "real";
process.env.TRANSLATE_PROVIDER_CHAIN = "none";

const { POST } = await import("../../src/app/api/translate/route");

describe("POST /api/translate — провайдеры не настроены", () => {
  it("возвращает 200 { translated: false } без ошибки 500", async () => {
    const response = await POST(
      signedRequest("POST", "/api/translate", {
        name: "Barbie Dreamtop Doll",
        description: "Dreamtop doll with playset",
        brand: "Barbie",
        specs: { dollType: "Fashion Doll" },
      }),
    );

    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ translated: false });
    expect((body as { reason?: string }).reason).toBeTruthy();
  });
});
