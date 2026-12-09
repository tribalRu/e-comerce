import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { env } from "../env";
import { logger } from "../logger";
import { resolveFromRepoRoot } from "../paths";
import {
  InvalidScrapedDataError,
  ProviderNotConfiguredError,
  RateLimitError,
  ScraperError,
  normalizedItemSchema,
  type NormalizedItem,
  type ScraperAdapter,
} from "./base";
import { bounded, cleanDescription, normalizeImages } from "./normalize";
import { saveRawResponse } from "./raw-response";

/**
 * Адаптер YouLoveIt через Python-сайдкар.
 *
 * youloveit.com проверяет TLS-отпечаток, поэтому страницу загружает
 * `youloveit_scraper.py` (curl_cffi). Node запускает его дочерним процессом
 * без shell и читает один JSON из stdout. Разбор и маппинг — наши.
 */

export const YOULOVEIT_SOURCE = "youloveit";

const SCRIPT_RELATIVE = "services/youloveit-scraper/youloveit_scraper.py";
const VENV_RELATIVE = "services/youloveit-scraper/.venv";
const STDOUT_LIMIT_BYTES = 2 * 1024 * 1024;
const STDERR_LIMIT_BYTES = 64 * 1024;
const MAX_NAME_LENGTH = 200;

export interface YouLoveItAdapterOptions {
  pythonPath?: string;
  scriptPath?: string;
  timeoutMs?: number;
  includeCreditedPhotos?: boolean;
  includeDescription?: boolean;
}

export interface YouLoveItRuntime {
  available: boolean;
  pythonPath: string;
  scriptPath: string;
  reason?: string;
}

export interface ScriptRunInput {
  pythonPath: string;
  scriptPath: string;
  url: string;
  timeoutMs: number;
}

interface ScriptRunArgsInput {
  pythonPath: string;
  scriptPath: string;
  args: string[];
  timeoutMs: number;
}

interface YouLoveItItem {
  title: string;
  image_urls: string[];
  credited_image_urls: string[];
}

interface YouLoveItPayload {
  title: string;
  description?: unknown;
  price?: unknown;
  items: YouLoveItItem[];
}

export class YouLoveItScraperAdapter implements ScraperAdapter {
  private readonly options: YouLoveItAdapterOptions;

  constructor(options: YouLoveItAdapterOptions = {}) {
    this.options = options;
  }

  async fetch(url: string): Promise<NormalizedItem> {
    const { payload, sourceUrl } = await this.run(url);
    return mapPayload(
      payload,
      sourceUrl,
      this.options.includeCreditedPhotos ?? env.YOULOVEIT_INCLUDE_CREDITED_PHOTOS,
      this.options.includeDescription ?? env.YOULOVEIT_INCLUDE_DESCRIPTION,
    );
  }

  /** Все товары страницы (линейка/набор): по элементу на куклу. */
  async fetchMany(url: string): Promise<NormalizedItem[]> {
    const { payload, sourceUrl } = await this.run(url);
    return mapPayloadItems(
      payload,
      sourceUrl,
      this.options.includeCreditedPhotos ?? env.YOULOVEIT_INCLUDE_CREDITED_PHOTOS,
      this.options.includeDescription ?? env.YOULOVEIT_INCLUDE_DESCRIPTION,
    );
  }

  /** Запуск сайдкара и сохранение сырого ответа — общее для fetch и fetchMany. */
  private async run(
    url: string,
  ): Promise<{ payload: YouLoveItPayload; sourceUrl: string }> {
    const sourceUrl = normalizeSourceUrl(url);
    const pythonPath = this.options.pythonPath ?? defaultYouLoveItPythonPath();
    const scriptPath = this.options.scriptPath ?? defaultYouLoveItScriptPath();

    assertRuntimeFile(pythonPath, "интерпретатор Python");
    assertRuntimeFile(scriptPath, "скрипт YouLoveIt");

    const payload = await runScript({
      pythonPath,
      scriptPath,
      url: sourceUrl,
      timeoutMs: this.options.timeoutMs ?? env.YOULOVEIT_TIMEOUT_MS,
    });

    if (!isRecord(payload) || typeof payload.ok !== "boolean") {
      throw new InvalidScrapedDataError(
        "YouLoveIt: скрипт вернул JSON без поля ok",
      );
    }

    if (payload.ok === false) {
      throw mapScriptError(payload.error);
    }

    // Сырой ответ сохраняем и для страницы линейки: разбор ниже упадёт,
    // но данные останутся в logs/youloveit для будущего раскрытия.
    await saveRawResponse({
      source: YOULOVEIT_SOURCE,
      url: sourceUrl,
      data: payload,
      provider: { name: "YouLoveIt Python sidecar", endpoint: scriptPath },
    });

    return { payload: payload as unknown as YouLoveItPayload, sourceUrl };
  }
}

export interface YouLoveItSearchCandidate {
  /** URL статьи-кандидата на youloveit.com */
  url: string;
  /** Заголовок статьи (для матчинга и показа в админке) */
  title: string;
  /** Превью-картинка кандидата (может отсутствовать) */
  image?: string | null;
}

export interface YouLoveItSearchOptions {
  pythonPath?: string;
  scriptPath?: string;
  timeoutMs?: number;
  /** Максимум кандидатов (1–25, дефолт 10) */
  limit?: number;
}

/**
 * Поиск статей-кандидатов на youloveit.com (этап 9).
 *
 * Сайдкар вызывается с `--search <query>` и возвращает тот же JSON-конверт,
 * что и разбор страницы: { ok: true, results: [{ url, title, image }] }.
 * Ошибки источника маппятся тем же mapScriptError.
 */
export async function searchYouLoveIt(
  query: string,
  options: YouLoveItSearchOptions = {},
): Promise<YouLoveItSearchCandidate[]> {
  const trimmed = query.trim();
  if (trimmed === "") return [];

  const pythonPath = options.pythonPath ?? defaultYouLoveItPythonPath();
  const scriptPath = options.scriptPath ?? defaultYouLoveItScriptPath();
  assertRuntimeFile(pythonPath, "интерпретатор Python");
  assertRuntimeFile(scriptPath, "скрипт YouLoveIt");

  const payload = await runScriptArgs({
    pythonPath,
    scriptPath,
    args: ["--search", trimmed, "--search-limit", String(options.limit ?? 10)],
    timeoutMs: options.timeoutMs ?? env.YOULOVEIT_TIMEOUT_MS,
  });

  if (!isRecord(payload) || typeof payload.ok !== "boolean") {
    throw new InvalidScrapedDataError("YouLoveIt: скрипт вернул JSON без поля ok");
  }
  if (payload.ok === false) {
    throw mapScriptError(payload.error);
  }
  if (!Array.isArray(payload.results)) {
    throw new InvalidScrapedDataError("YouLoveIt: поиск вернул ответ без списка результатов");
  }

  const results: YouLoveItSearchCandidate[] = [];
  for (const item of payload.results) {
    if (!isRecord(item)) continue;
    const url = typeof item.url === "string" ? item.url.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (url === "" || title === "") continue;
    const image =
      typeof item.image === "string" && item.image.trim() !== "" ? item.image.trim() : null;
    results.push({ url, title: title.slice(0, 300), image });
  }

  return results;
}

/** Проверка наличия интерпретатора и скрипта для предупреждения воркера. */
export function checkYouLoveItRuntime(
  options: Pick<YouLoveItAdapterOptions, "pythonPath" | "scriptPath"> = {},
): YouLoveItRuntime {
  const pythonPath = options.pythonPath ?? defaultYouLoveItPythonPath();
  const scriptPath = options.scriptPath ?? defaultYouLoveItScriptPath();

  if (!isFile(pythonPath)) {
    return {
      available: false,
      pythonPath,
      scriptPath,
      reason: `не найден интерпретатор ${pythonPath}`,
    };
  }

  if (!isFile(scriptPath)) {
    return {
      available: false,
      pythonPath,
      scriptPath,
      reason: `не найден скрипт ${scriptPath}`,
    };
  }

  return { available: true, pythonPath, scriptPath };
}

export function defaultYouLoveItPythonPath(): string {
  const configured = env.YOULOVEIT_PYTHON?.trim();
  if (configured) return resolveFromRepoRoot(configured);

  const executable =
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python";

  return resolveFromRepoRoot(path.join(VENV_RELATIVE, executable));
}

export function defaultYouLoveItScriptPath(): string {
  return resolveFromRepoRoot(SCRIPT_RELATIVE);
}

function normalizeSourceUrl(url: string): string {
  try {
    return new URL(url).toString();
  } catch {
    throw new InvalidScrapedDataError("YouLoveIt: некорректный URL страницы");
  }
}

function assertRuntimeFile(filePath: string, label: string): void {
  if (!isFile(filePath)) {
    throw new ProviderNotConfiguredError(
      `YouLoveIt: окружение Python не настроено (не найден ${label}: ${filePath})`,
    );
  }
}

function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath, { throwIfNoEntry: false })?.isFile() ?? false;
  } catch {
    return false;
  }
}

// --- Запуск сайдкара --------------------------------------------------------

export function runScript(input: ScriptRunInput): Promise<unknown> {
  return runScriptArgs({
    pythonPath: input.pythonPath,
    scriptPath: input.scriptPath,
    args: ["--stdout-json", "--", input.url],
    timeoutMs: input.timeoutMs,
  });
}

function runScriptArgs(input: ScriptRunArgsInput): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      input.pythonPath,
      [input.scriptPath, ...input.args],
      {
        shell: false,
        windowsHide: true,
        // На Linux отдельная группа процессов нужна для kill(-pid).
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        env: childEnvironment(),
      },
    );

    let stdout = Buffer.alloc(0);
    let stderr = Buffer.alloc(0);
    let settled = false;

    const finish = (callback: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };

    const timer = setTimeout(() => {
      finish(() => {
        killProcessTree(child.pid);
        reject(
          new ScraperError(
            `YouLoveIt: превышен таймаут ${input.timeoutMs} мс`,
          ),
        );
      });
    }, input.timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      if (settled) return;

      const next = Buffer.concat([stdout, chunk]);

      if (next.length > STDOUT_LIMIT_BYTES) {
        finish(() => {
          killProcessTree(child.pid);
          reject(
            new InvalidScrapedDataError(
              "YouLoveIt: stdout скрипта превысил 2 МБ",
            ),
          );
        });
        return;
      }

      stdout = next;
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      if (settled) return;

      const next = Buffer.concat([stderr, chunk]);
      stderr =
        next.length > STDERR_LIMIT_BYTES
          ? next.subarray(next.length - STDERR_LIMIT_BYTES)
          : next;
    });

    child.on("error", (error: NodeJS.ErrnoException) => {
      finish(() => {
        if (error.code === "ENOENT" || error.code === "EACCES") {
          reject(
            new ProviderNotConfiguredError(
              `YouLoveIt: окружение Python не настроено (${error.message})`,
            ),
          );
          return;
        }

        reject(new ScraperError(`YouLoveIt: не удалось запустить скрипт (${error.code ?? "ошибка"})`));
      });
    });

    child.on("close", (code) => {
      if (settled) return;

      finish(() => {
        const stderrText = decode(stderr);
        if (stderrText) {
          logger.debug(
            { source: YOULOVEIT_SOURCE, exitCode: code, stderr: stderrText },
            "YouLoveIt stderr",
          );
        }

        const stdoutText = decode(stdout).trim();
        if (!stdoutText) {
          reject(describeEmptyOutput(stderrText, code));
          return;
        }

        try {
          resolve(JSON.parse(stdoutText));
        } catch {
          reject(
            new InvalidScrapedDataError(
              "YouLoveIt: скрипт вернул некорректный JSON",
            ),
          );
        }
      });
    });
  });
}

function describeEmptyOutput(stderrText: string, code: number | null): Error {
  const lower = stderrText.toLowerCase();
  const missingModule =
    lower.includes("modulenotfounderror") ||
    lower.includes("no module named") ||
    lower.includes("importerror") ||
    lower.includes("could not import");

  if (missingModule) {
    return new ProviderNotConfiguredError(
      "YouLoveIt: окружение Python не настроено (не установлены зависимости из requirements.txt)",
    );
  }

  return new InvalidScrapedDataError(
    `YouLoveIt: скрипт не вернул JSON${code === null ? "" : ` (код ${code})`}`,
  );
}

function decode(buffer: Buffer): string {
  return buffer.toString("utf8").trim();
}

/** Минимальное окружение: без ключей importer'а и прочих секретов. */
function childEnvironment(): NodeJS.ProcessEnv {
  const result: Record<string, string> = {
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
  };

  const keys =
    process.platform === "win32"
      ? ["PATH", "SYSTEMROOT", "TEMP", "LANG"]
      : ["PATH", "LANG"];

  for (const key of keys) {
    const value = process.env[key];
    if (value !== undefined) result[key] = value;
  }

  // Next.js расширяет NodeJS.ProcessEnv обязательным NODE_ENV, но дочернему
  // процессу он не нужен: передаём только перечисленные выше переменные.
  return result as NodeJS.ProcessEnv;
}

function killProcessTree(pid: number | undefined): void {
  if (!pid) return;

  if (process.platform === "win32") {
    // venv-python запускает базовый интерпретатор дочерним процессом,
    // поэтому убиваем всё дерево, а не только обёртку.
    const killer: ChildProcess = spawn(
      "taskkill",
      ["/PID", String(pid), "/T", "/F"],
      { windowsHide: true, stdio: "ignore" },
    );
    killer.on("error", () => {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Процесс уже завершился.
      }
    });
    return;
  }

  try {
    // detached=true создал отдельную группу процессов.
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Процесс уже завершился.
    }
  }
}

// --- Маппинг JSON в NormalizedItem -----------------------------------------

function mapScriptError(value: unknown): Error {
  const error = isRecord(value) ? value : {};
  const kind = typeof error.kind === "string" ? error.kind : "invalid";
  const message =
    typeof error.message === "string" && error.message.trim().length > 0
      ? `YouLoveIt: ${error.message.trim()}`
      : "YouLoveIt: скрипт вернул ошибку";

  switch (kind) {
    case "rate_limited":
      return new RateLimitError(message);
    case "blocked":
    case "upstream":
    case "network":
      return new ScraperError(message);
    case "not_found":
    case "invalid":
    default:
      return new InvalidScrapedDataError(message);
  }
}

/**
 * Все товары страницы (линейка/набор): один NormalizedItem на куклу, каждый
 * со своими именем и фото; описание страницы общее. Для одиночной страницы
 * это массив из одного элемента.
 */
export function mapPayloadItems(
  payload: YouLoveItPayload,
  url: string,
  includeCreditedPhotos: boolean,
  includeDescription: boolean,
): NormalizedItem[] {
  const items = Array.isArray(payload.items) ? payload.items : [];

  if (items.length === 0) {
    throw new InvalidScrapedDataError(
      "YouLoveIt: страница не содержит ни одного товара",
    );
  }

  return items.map((item, index) =>
    mapItem(payload, item, index, url, includeCreditedPhotos, includeDescription),
  );
}

/** Один товар страницы (первый) — контракт обычного импорта. */
function mapPayload(
  payload: YouLoveItPayload,
  url: string,
  includeCreditedPhotos: boolean,
  includeDescription: boolean,
): NormalizedItem {
  const items = Array.isArray(payload.items) ? payload.items : [];

  if (items.length === 0) {
    throw new InvalidScrapedDataError(
      "YouLoveIt: страница не содержит ни одного товара",
    );
  }

  if (items.length > 1) {
    throw new InvalidScrapedDataError(
      `Страница описывает несколько товаров (${items.length}): импорт линеек пока не поддерживается`,
    );
  }

  return mapItem(payload, items[0], 0, url, includeCreditedPhotos, includeDescription);
}

function mapItem(
  payload: YouLoveItPayload,
  item: YouLoveItItem,
  index: number,
  url: string,
  includeCreditedPhotos: boolean,
  includeDescription: boolean,
): NormalizedItem {
  if (!isRecord(item) || typeof item.title !== "string" || !item.title.trim()) {
    throw new InvalidScrapedDataError(
      index === 0
        ? "YouLoveIt: у товара отсутствует название"
        : `YouLoveIt: у товара №${index + 1} отсутствует название`,
    );
  }

  const imageCandidates = stringArray(item.image_urls);
  if (includeCreditedPhotos) {
    imageCandidates.push(...stringArray(item.credited_image_urls));
  }

  const result: Record<string, unknown> = {
    name: bounded(item.title.trim(), MAX_NAME_LENGTH),
    images: normalizeImages(imageCandidates, url),
    sourceUrl: url,
    source: YOULOVEIT_SOURCE,
  };

  const price = isRecord(payload.price) ? payload.price : null;
  if (
    price &&
    typeof price.amount === "number" &&
    Number.isFinite(price.amount) &&
    price.amount >= 0
  ) {
    result.originalPrice = price.amount;

    if (typeof price.currency === "string" && price.currency.trim()) {
      result.originalCurrency = price.currency.trim().toUpperCase();
    }
  }

  if (includeDescription) {
    const description = cleanDescription(payload.description);
    if (description) result.description = description;
  }

  const parsed = normalizedItemSchema.safeParse(result);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "item"}: ${issue.message}`)
      .join("; ");

    throw new InvalidScrapedDataError(
      `YouLoveIt: данные не прошли проверку схемы (${details})`,
    );
  }

  return parsed.data;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
