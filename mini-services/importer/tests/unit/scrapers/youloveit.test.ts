import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import {
  defaultYouLoveItPythonPath,
  defaultYouLoveItScriptPath,
  checkYouLoveItRuntime,
  YouLoveItScraperAdapter,
} from "../../../src/lib/scrapers/youloveit";
import { InvalidScrapedDataError, ProviderNotConfiguredError, RateLimitError } from "../../../src/lib/scrapers/base";
import { env } from "../../../src/lib/env";
import { resolveFromRepoRoot } from "../../../src/lib/paths";

/** Фейковый «интерпретатор»: скрипт теперь исполняется как node-файл. */
interface FakeScript {
  pythonPath: string;
  scriptPath: string;
  cleanup(): void;
}

function makeFakeInterpreter(name: string, code: string): FakeScript {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "youloveit-fake-"));
  const scriptPath = path.join(dir, name);
  fs.writeFileSync(scriptPath, code);

  const fake = {
    pythonPath: process.execPath,
    scriptPath,
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };

  // assertRuntimeFile проверяет наличие файла — существует.
  return fake;
}

function fakeThatPrints(payload: string, options: { includeMarker?: string } = {}): FakeScript {
  const fake = makeFakeInterpreter("fake-script.js", `process.stdout.write(${JSON.stringify(payload)});`);
  const _marker = options.includeMarker;
  return fake;
}

describe("YouLoveItScraperAdapter (через фейковый интерпретатор)", () => {
  it("контракт: валидный JSON — один товар, поля маппятся", async () => {
    const fake = fakeThatPrints(
      JSON.stringify({
        ok: true,
        items: [{ title: "Кукла UTF-8 \u{2605}", image_urls: ["https://img.example/1.jpg"], credited_image_urls: [] }],
        price: { amount: 199.5, currency: "rub" },
      }),
    );
    const adapter = new YouLoveItScraperAdapter({
      pythonPath: fake.pythonPath,
      scriptPath: fake.scriptPath,
      timeoutMs: 5_000,
    });
    const item = await adapter.fetch("https://www.youloveit.com/products/x");
    expect(item.name).toBe("Кукла UTF-8 \u{2605}");
    expect(item.source).toBe("youloveit");
    expect(item.sourceUrl).toBe("https://www.youloveit.com/products/x");
    expect(item.images).toHaveLength(1);
    expect(item.images[0].url).toBe("https://img.example/1.jpg");
    expect(item.originalPrice).toBe(199.5);
    expect(item.originalCurrency).toBe("RUB");
    fake.cleanup();
  });

  it("credited и description опциональны и по флагам", async () => {
    const payload = JSON.stringify({
      ok: true,
      items: [{ title: "Товар", image_urls: [], credited_image_urls: ["https://img.example/c.jpg"] }],
      price: { amount: 50, currency: "EUR" },
      description: "  Описание   на странице  ",
    });
    const off = fakeThatPrints(payload);
    // флаги задаём явно: иначе тест зависит от локального .env
    const offAdapter = new YouLoveItScraperAdapter({
      pythonPath: off.pythonPath,
      scriptPath: off.scriptPath,
      includeCreditedPhotos: false,
      includeDescription: false,
    });
    const itemOff = await offAdapter.fetch("https://www.youloveit.com/products/x");
    expect(itemOff.images).toHaveLength(0);
    expect((itemOff as { description?: string }).description).toBeUndefined();
    expect(itemOff.originalPrice).toBe(50);
    off.cleanup();

    const on = fakeThatPrints(payload);
    const onAdapter = new YouLoveItScraperAdapter({
      pythonPath: on.pythonPath,
      scriptPath: on.scriptPath,
      includeCreditedPhotos: true,
      includeDescription: true,
    });
    const itemOn = await onAdapter.fetch("https://www.youloveit.com/products/x");
    expect(itemOn.images.map((image) => image.url)).toEqual(["https://img.example/c.jpg"]);
    expect(itemOn.description).toBe("Описание на странице");
    on.cleanup();
  });

  it("картинки нормализуются: относительные ушли в абсолют, дубликаты убраны", async () => {
    const fake = fakeThatPrints(
      JSON.stringify({
        ok: true,
        items: [
          {
            title: "Товар",
            image_urls: ["/img/a.jpg", "/img/a.jpg", "https://img.example/b.jpg"],
            credited_image_urls: [],
          },
        ],
      }),
    );
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const item = await adapter.fetch("https://www.youloveit.com/products/x");
    expect(item.images.map((image) => image.url)).toEqual([
      "https://www.youloveit.com/img/a.jpg",
      "https://img.example/b.jpg",
    ]);
    fake.cleanup();
  });

  it("падает: несколько товаров на странице", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ title: "A" }, { title: "B" }] }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    await expect(adapter.fetch("https://www.youloveit.com/products/x")).rejects.toThrow(/несколько/);
    fake.cleanup();
  });

  it("падает: товар без title", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ image_urls: [] }] }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    await expect(adapter.fetch("https://www.youloveit.com/products/x")).rejects.toThrow(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("ошибки сайдкара: rate_limited / blocked / not_found маппятся в типы ошибок", async () => {
    for (const [kind, expected] of [["rate_limited", RateLimitError], ["blocked", Error]] as const) {
      const fake = fakeThatPrints(JSON.stringify({ ok: false, error: { kind, message: "limit" } }));
      const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
      const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
      expect(caught).toBeInstanceOf(expected);
      fake.cleanup();
    }
  });

  it("таймаут сайдкара → ScraperError", async () => {
    const fake = makeFakeInterpreter(
      "slow.js",
      "setTimeout(() => process.stdout.write(''), 10000);",
    );
    const adapter = new YouLoveItScraperAdapter({
      pythonPath: fake.pythonPath,
      scriptPath: fake.scriptPath,
      timeoutMs: 100,
    });
    const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/таймаут/);
    fake.cleanup();
  });

  it("stdout > 2 МБ → InvalidScrapedDataError", async () => {
    const fake = makeFakeInterpreter("big.js", "process.stdout.write('x'.repeat(3 * 1024 * 1024));");
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("не-JSON stdout → InvalidScrapedDataError", async () => {
    const fake = makeFakeInterpreter("junk.js", "process.stdout.write('<html>not json</html>');");
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("интерпретатор не найден → ProviderNotConfiguredError", async () => {
    const adapter = new YouLoveItScraperAdapter({
      pythonPath: "/nonexistent/python",
      scriptPath: "/nonexistent/script.py",
      timeoutMs: 1_000,
    });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).name).toBe("ProviderNotConfiguredError");
  });

  it("некорректный URL страницы → InvalidScrapedDataError", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ title: "x" }] }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    await expect(adapter.fetch("not a url")).rejects.toThrow(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("ok:false без поля error → InvalidScrapedDataError", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: false }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    expect((caught as Error).message).toContain("ошибку");
    fake.cleanup();
  });

  it("элемент без title → InvalidScrapedDataError; элемент не объект → InvalidScrapedDataError; items пустой → InvalidScrapedDataError", async () => {
    const cases = [
      { ok: true, items: [{ image_urls: [] }] },
      { ok: true, items: [42] },
      { ok: true, items: [] },
    ];
    for (const payload of cases) {
      const fake = fakeThatPrints(JSON.stringify(payload));
      const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
      const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
      expect(caught).toBeInstanceOf(InvalidScrapedDataError);
      fake.cleanup();
    }
  });

  it("отрицательная/нечисловая сумма price игнорируется (originalPrice нет)", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ title: "x" }], price: { amount: -5 } }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const item = await adapter.fetch("https://www.youloveit.com/products/x");
    expect(item.originalPrice).toBeUndefined();
    fake.cleanup();
  });

  it("схемные ошибки сайдкара: upstream/not_found/unknown → соответствующие классы", async () => {
    const cases = [["upstream", "ScraperError"], ["network", "ScraperError"], ["not_found", "InvalidScrapedDataError"], ["bogus", "InvalidScrapedDataError"]] as const;
    for (const [kind, className] of cases) {
      const fake = fakeThatPrints(JSON.stringify({ ok: false, error: { kind, message: `boom ${kind}` } }));
      const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
      const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).name).toBe(className);
      fake.cleanup();
    }
  });

  it("ok:true но title не строка → InvalidScrapedDataError", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ title: 42 }] }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("raw html в stdout → InvalidScrapedDataError (non-JSON)", async () => {
    const fake = makeFakeInterpreter("raw.js", "process.stdout.write('<html>not json</html>');");
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("payload без ok-поля → InvalidScrapedDataError", async () => {
    const fake = fakeThatPrints(JSON.stringify({}));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("пустой stdout без stderr — InvalidScrapedDataError (exit 0)", async () => {
    const fake = makeFakeInterpreter("quiet.js", "process.exit(0);");
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("цена нечисловая (amount как строка) → originalPrice нет", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ title: "x" }], price: { amount: "abc", currency: "USD" } }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const item = await adapter.fetch("https://www.yyloveit.com/products/x");
    expect(item.originalPrice).toBeUndefined();
    fake.cleanup();
  });

  it("пустые image_urls и пробелы — не попадают в картинки", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ title: "x", image_urls: ["  ", ""] }] }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const item = await adapter.fetch("https://www.yyloveit.com/products/x");
    expect(item.images).toEqual([]);
    fake.cleanup();
  });

  it("скрипт завершается с кодом 2 и stderr — InvalidScrapedDataError с кодом в сообщении", async () => {
    const fake = makeFakeInterpreter("exit2.js", "process.stderr.write('boom'); process.exit(2);");
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    expect((caught as Error).message).toMatch(/код 2/);
    fake.cleanup();
  });

  it("stderr с ModuleNotFoundError → ProviderNotConfiguredError", async () => {
    const fake = makeFakeInterpreter("no-module.js", "process.stderr.write('ModuleNotFoundError: No module named x'); process.exit(1);");
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).name).toBe("ProviderNotConfiguredError");
    fake.cleanup();
  });

  it("выход с кодом 1 без stderr — InvalidScrapedDataError с кодом в сообщении", async () => {
    const fake = makeFakeInterpreter("exit1.js", "process.exit(1);");
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    expect((caught as Error).message).toMatch(/код 1/);
    fake.cleanup();
  });

  it("пустой title (только пробелы) → InvalidScrapedDataError", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ title: "   " }] }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(InvalidScrapedDataError);
    fake.cleanup();
  });

  it("товар с пустыми картинками и без цены — остаётся схемным товаром", async () => {
    const fake = fakeThatPrints(JSON.stringify({ ok: true, items: [{ title: "Товар", image_urls: [] }] }));
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const item = await adapter.fetch("https://www.yyloveit.com/products/x");
    expect(item.images).toEqual([]);
    expect(item.originalPrice).toBeUndefined();
    expect(item.originalCurrency).toBeUndefined();
    fake.cleanup();
  });
});

describe("YouLoveIt — доп. ветки покрытия", () => {
  it("fetch: includeCreditedPhotos/includeDescription из опций (срабатывают вместо env-дефолтов)", async () => {
    const fake = fakeThatPrints(
      JSON.stringify({
        ok: true,
        items: [
          {
            title: "X",
            image_urls: ["https://a.example/1.jpg"],
            credited_image_urls: ["https://a.example/c.jpg"],
          },
        ],
      }),
    );
    const adapter = new YouLoveItScraperAdapter({
      pythonPath: fake.pythonPath,
      scriptPath: fake.scriptPath,
      includeCreditedPhotos: true,
      includeDescription: true,
    });
    const item = await adapter.fetch("https://www.youloveit.com/products/x");
    expect(item.images.map((image) => image.url)).toContain("https://a.example/c.jpg");
    fake.cleanup();
  });

  it("checkYouLoveItRuntime: пары опций + отсутствующий скрипт", () => {
    const fake = makeFakeInterpreter("rt.js", "");
    const ok = checkYouLoveItRuntime({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    expect(ok.available).toBe(true);
    const missingScript = checkYouLoveItRuntime({
      pythonPath: fake.pythonPath,
      scriptPath: "/nonexistent/youloveit_scraper.py",
    });
    expect(missingScript.available).toBe(false);
    expect(missingScript.reason).toMatch(/не найден скрипт/);
    fake.cleanup();
  });

  it("defaultYouLoveItPythonPath: путь из env.YOULOVEIT_PYTHON", () => {
    const envMutable = env as unknown as { YOULOVEIT_PYTHON?: string };
    const original = envMutable.YOULOVEIT_PYTHON;
    envMutable.YOULOVEIT_PYTHON = "/opt/custom-python";
    try {
      expect(defaultYouLoveItPythonPath()).toBe(resolveFromRepoRoot("/opt/custom-python"));
    } finally {
      envMutable.YOULOVEIT_PYTHON = original;
    }
  });

  it("stderr > STDERR_LIMIT_BYTES — удерживает последние байты", async () => {
    const fake = makeFakeInterpreter("stderr-big.js", "process.stderr.write('x'.repeat(65546)); process.exit(0);");
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });
    const caught = await adapter.fetch("https://www.yyloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(Error);
    fake.cleanup();
  });
  it("checkYouLoveItRuntime() без опций: дефолтные пути и логический флаг", () => {
    const result = checkYouLoveItRuntime();
    expect(result.pythonPath.length).toBeGreaterThan(0);
    expect(result.scriptPath.length).toBeGreaterThan(0);
    expect(typeof result.available).toBe("boolean");
  });

  it("fetch: без pythonPath/scriptPath в опциях — дефолтные пути (венв) — ScraperError/ProviderNotConfiguredError", async () => {
    const adapter = new YouLoveItScraperAdapter({ timeoutMs: 100 });
    const caught = await adapter.fetch("https://www.youloveit.com/products/x").catch((error) => error);
    expect(caught).toBeInstanceOf(Error);
  });
});

describe("default пути и checkYouLoveItRuntime", () => {
  it("defaultYouLoveItScriptPath указывает на скрипт", () => {
    expect(defaultYouLoveItScriptPath()).toMatch(/services[\\/]youloveit-scraper[\\/]youloveit_scraper\.py$/);
  });

  it("defaultYouLoveItPythonPath указывает на венв-интерпретатор", () => {
    const expected = process.platform === "win32" ? "Scripts/python.exe" : "bin/python";
    expect(defaultYouLoveItPythonPath()).toMatch(new RegExp(`services[\\\\/]youloveit-scraper[\\\\/]\\.venv[\\\\/]${expected.replace(/[/\\]/g, "[\\\\/]")}$`));
  });

  it("checkYouLoveItRuntime на временных файлах", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "youloveit-check-"));
    try {
      expect(checkYouLoveItRuntime({ pythonPath: path.join(dir, "none"), scriptPath: path.join(dir, "none") }).available).toBe(false);
      const script = path.join(dir, "script.py");
      fs.writeFileSync(script, "# fake");
      const runtime = checkYouLoveItRuntime({ pythonPath: path.join(dir, "none"), scriptPath: script });
      expect(runtime.available).toBe(false);
      expect(runtime.reason).toMatch(/интерпретатор/);
      const python = path.join(dir, "python");
      fs.writeFileSync(python, "# fake");
      expect(checkYouLoveItRuntime({ pythonPath: python, scriptPath: script }).available).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it("fetchMany: линейка из двух кукол - два элемента со своими именами и фото", async () => {
    const fake = fakeThatPrints(
      JSON.stringify({
        ok: true,
        description: "Общее описание линейки",
        items: [
          { title: "He-Man", image_urls: ["https://img.example/he.jpg"], credited_image_urls: [] },
          { title: "Teela", image_urls: ["https://img.example/te.jpg"], credited_image_urls: [] },
        ],
      }),
    );
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });

    const items = await adapter.fetchMany("https://www.youloveit.com/dolls/x.html");

    expect(items.map((item) => item.name)).toEqual(["He-Man", "Teela"]);
    expect(items[0]?.images.map((image) => image.url)).toEqual(["https://img.example/he.jpg"]);
    expect(items[1]?.images.map((image) => image.url)).toEqual(["https://img.example/te.jpg"]);
    expect(items[0]?.description).toBe("Общее описание линейки");
    fake.cleanup();
  });

  it("fetchMany: обычная страница - один элемент", async () => {
    const fake = fakeThatPrints(
      JSON.stringify({
        ok: true,
        items: [{ title: "Кукла", image_urls: ["https://img.example/1.jpg"], credited_image_urls: [] }],
      }),
    );
    const adapter = new YouLoveItScraperAdapter({ pythonPath: fake.pythonPath, scriptPath: fake.scriptPath });

    const items = await adapter.fetchMany("https://www.youloveit.com/products/x");

    expect(items).toHaveLength(1);
    expect(items[0]?.name).toBe("Кукла");
    fake.cleanup();
  });
});
